package workflowsessionruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/attachmentruntime"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

const (
	defaultImageMIMEType       = "image/png"
	defaultFileMIMEType        = "application/octet-stream"
	defaultToolCompletedText   = "Tool completed."
	approvedAppContextSource   = "approved MCP App context"
	approvedAppContextPreamble = "The following context was explicitly approved from a Session-scoped MCP App.\n\n"
	runtimeContextIDFormat     = "runtime-context:%s:%d"
	unavailableOutputIDFormat  = "runtime-unavailable-output:%d"
	unavailableOutputTextFmt   = "[Provider output kind %q is not available in replay.]"
)

func (b *Binder) buildInputs(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
	defaults workflowsessionRuntime.SessionDefaults,
	injectedContext []string,
	preparedActivities []workflowsessionRuntime.Activity,
) ([]inferenceSpec.InputUnion, error) {
	payload := req.WorkItem.Input.LLM
	if payload == nil {
		return nil, errors.New("llm payload is missing")
	}

	execution := req.Execution
	activities := preparedActivities
	if len(activities) == 0 {
		var err error
		activities, err = llmInputActivitySequence(
			req.Session,
			req.Execution,
			req.WorkItem,
			payload,
			defaults.History,
		)
		if err != nil {
			return nil, err
		}
	}
	if len(activities) == 0 {
		return nil, errors.New("llm has no semantic activities")
	}

	inputs := make([]inferenceSpec.InputUnion, 0, len(activities))
	emittedToolResults := make(map[workflowsessionRuntime.WorkItemID]struct{})
	appendActivity := func(activity workflowsessionRuntime.Activity) error {
		value, inputErr := b.durableActivityInputs(
			ctx,
			req.Session,
			execution,
			activity,
		)
		if inputErr != nil {
			return inputErr
		}

		inputs = append(inputs, value...)
		for _, item := range completedToolResultItemsForAssistant(
			req.Session,
			execution,
			activity,
		) {
			if _, found := emittedToolResults[item.ID]; found {
				continue
			}
			inputs = append(inputs, toolResultToInput(item))
			emittedToolResults[item.ID] = struct{}{}
		}
		return nil
	}

	contextInserted := false
	for _, activity := range activities {
		if activity.ID == payload.InputActivityID {
			for index, value := range injectedContext {
				value = strings.TrimSpace(value)
				if value == "" {
					continue
				}
				inputs = append(inputs, injectedContextInput(
					payload.InputActivityID,
					index,
					value,
				))
			}
			contextInserted = true
		}
		if activity.ID != payload.InputActivityID {
			contextValues, contextErr := durableActivityContext(
				req.Session,
				activity,
			)
			if contextErr != nil {
				return nil, contextErr
			}
			for index, value := range contextValues {
				inputs = append(inputs, injectedContextInput(
					activity.ID,
					index,
					value,
				))
			}
		}
		if err := appendActivity(activity); err != nil {
			return nil, err
		}
	}
	if !contextInserted {
		return nil, errors.New("llm input activity is absent from its semantic sequence")
	}

	for _, id := range payload.ContinuationWorkItemIDs {
		if _, found := emittedToolResults[id]; found {
			continue
		}
		item := findSessionWorkItem(req.Session, execution, id)
		if item == nil || !completedSemanticToolOutput(*item) {
			continue
		}
		inputs = append(inputs, toolResultToInput(*item))
		emittedToolResults[id] = struct{}{}
	}
	if len(inputs) == 0 {
		return nil, errors.New("llm has no inputs")
	}
	return inputs, nil
}

func llmInputActivitySequence(
	session workflowsessionRuntime.Session,
	execution workflowsessionRuntime.Execution,
	workItem workflowsessionRuntime.WorkItem,
	payload *workflowsessionRuntime.LLMWork,
	historySelection workflowsessionRuntime.HistorySelection,
) ([]workflowsessionRuntime.Activity, error) {
	currentIndex := -1
	for index := range session.Timeline {
		if session.Timeline[index].ID == payload.InputActivityID {
			currentIndex = index
			break
		}
	}
	if currentIndex < 0 {
		return nil, fmt.Errorf(
			"llm input activity %q not found",
			payload.InputActivityID,
		)
	}
	current := session.Timeline[currentIndex]
	if payload.IsolatedInput {
		allowedIDs := make(map[workflowsessionRuntime.ActivityID]struct{}, len(payload.HistoryActivityIDs)+1)
		allowedIDs[payload.InputActivityID] = struct{}{}
		for _, activityID := range payload.HistoryActivityIDs {
			activity := findActivity(session, activityID)
			if activity == nil {
				return nil, fmt.Errorf(
					"isolated llm history activity %q not found",
					activityID,
				)
			}
			allowedIDs[activityID] = struct{}{}
		}
		if frame := findProgramFrame(execution, workItem.FrameID); frame != nil {
			for _, activityID := range workflowsessionRuntime.AgentLoopCompletedInputActivityIDs(*frame) {
				if findActivity(session, activityID) != nil {
					allowedIDs[activityID] = struct{}{}
				}
			}
		}
		output := make([]workflowsessionRuntime.Activity, 0, len(allowedIDs)+2)
		for _, activity := range session.Timeline {
			if _, allowed := allowedIDs[activity.ID]; allowed {
				output = append(output, activity)
				continue
			}
			if activity.Kind == workflowsessionRuntime.ActivityKindMessage &&
				activity.Message != nil &&
				activity.Message.Role == workflowsessionRuntime.MessageRoleAssistant &&
				activity.ExecutionID == execution.ID &&
				activity.FrameID == workItem.FrameID {
				output = append(output, activity)
			}
		}
		return output, nil
	}

	history := selectHistory(
		session,
		currentIndex,
		historySelection,
	)
	history = append(history, current)
	for _, activity := range session.Timeline[currentIndex+1:] {
		if activity.Kind != workflowsessionRuntime.ActivityKindMessage ||
			activity.Message == nil ||
			activity.Message.Role != workflowsessionRuntime.MessageRoleAssistant ||
			activity.ExecutionID != execution.ID ||
			activity.FrameID != workItem.FrameID {
			continue
		}
		history = append(history, activity)
	}
	return history, nil
}

func selectHistory(
	session workflowsessionRuntime.Session,
	currentIndex int,
	selection workflowsessionRuntime.HistorySelection,
) []workflowsessionRuntime.Activity {
	if currentIndex <= 0 {
		return nil
	}
	prefix := session.Timeline[:currentIndex]
	if selection.All {
		output := make([]workflowsessionRuntime.Activity, 0, len(prefix))
		for _, activity := range prefix {
			if activity.Kind != workflowsessionRuntime.ActivityKindMessage ||
				activity.Message == nil ||
				activity.Visibility == workflowsessionRuntime.ActivityVisibilityAudit {
				continue
			}
			output = append(output, activity)
		}
		return output
	}

	requestedTurns := max(selection.IncludePreviousUserTurns, 0)
	if requestedTurns == 0 {
		return durableSystemHistory(prefix)
	}

	reversed := make([]workflowsessionRuntime.Activity, 0)
	selectedStart := len(prefix)
	userTurns := 0
	for index, activity := range slices.Backward(prefix) {
		if activity.Kind != workflowsessionRuntime.ActivityKindMessage ||
			activity.Message == nil ||
			activity.Visibility == workflowsessionRuntime.ActivityVisibilityAudit {
			continue
		}
		reversed = append(reversed, activity)
		selectedStart = index
		if activity.Message.Role != workflowsessionRuntime.MessageRoleUser {
			continue
		}
		userTurns++
		if userTurns >= requestedTurns {
			break
		}
	}

	output := durableSystemHistory(prefix[:selectedStart])
	for _, r := range slices.Backward(reversed) {
		output = append(output, r)
	}
	return output
}

func durableSystemHistory(
	activities []workflowsessionRuntime.Activity,
) []workflowsessionRuntime.Activity {
	output := make([]workflowsessionRuntime.Activity, 0)
	for _, activity := range activities {
		if activity.Kind != workflowsessionRuntime.ActivityKindMessage ||
			activity.Message == nil ||
			activity.Visibility == workflowsessionRuntime.ActivityVisibilityAudit {
			continue
		}
		switch activity.Message.Role {
		case workflowsessionRuntime.MessageRoleSystem,
			workflowsessionRuntime.MessageRoleDeveloper:
			output = append(output, activity)
		default:
		}
	}
	return output
}

func completedToolResultItemsForAssistant(
	session workflowsessionRuntime.Session,
	execution workflowsessionRuntime.Execution,
	activity workflowsessionRuntime.Activity,
) []workflowsessionRuntime.WorkItem {
	if activity.Kind != workflowsessionRuntime.ActivityKindMessage ||
		activity.Message == nil ||
		activity.Message.Role != workflowsessionRuntime.MessageRoleAssistant ||
		activity.WorkItemID == "" {
		return nil
	}
	owner := execution
	for _, candidate := range session.Executions {
		if candidate.ID == activity.ExecutionID {
			owner = candidate
			break
		}
	}
	return completedToolResultItemsForOrigin(owner, activity.WorkItemID)
}

func completedToolResultItemsForOrigin(
	execution workflowsessionRuntime.Execution,
	originID workflowsessionRuntime.WorkItemID,
) []workflowsessionRuntime.WorkItem {
	candidates := make([]workflowsessionRuntime.WorkItem, 0)
	for _, item := range execution.WorkItems {
		if item.Type != workflowsessionRuntime.WorkItemTypeTool ||
			item.OriginWorkItemID != originID ||
			!completedSemanticToolOutput(item) {
			continue
		}
		candidates = append(candidates, item)
	}
	if len(candidates) == 0 {
		return nil
	}

	ordered := make([]workflowsessionRuntime.WorkItem, 0, len(candidates))
	used := make(map[workflowsessionRuntime.WorkItemID]struct{}, len(candidates))
	origin := findWorkItem(execution, originID)
	if origin != nil &&
		origin.Output != nil &&
		origin.Output.LLM != nil {
		for _, call := range origin.Output.LLM.ToolCalls {
			for _, item := range candidates {
				if _, found := used[item.ID]; found ||
					item.Input.Tool == nil ||
					!sameToolCallIdentity(item.Input.Tool.Call, call) {
					continue
				}
				ordered = append(ordered, item)
				used[item.ID] = struct{}{}
				break
			}
		}
	}
	for _, item := range candidates {
		if _, found := used[item.ID]; found {
			continue
		}
		ordered = append(ordered, item)
	}
	return ordered
}

func completedSemanticToolOutput(item workflowsessionRuntime.WorkItem) bool {
	switch item.State {
	case workflowsessionRuntime.WorkItemStateCompleted,
		workflowsessionRuntime.WorkItemStateFailed:
	default:
		return false
	}
	return item.Output != nil &&
		item.Output.Tool != nil
}

func sameToolCallIdentity(
	left workflowsessionRuntime.ToolCall,
	right workflowsessionRuntime.ToolCall,
) bool {
	if left.ID != "" && left.ID == right.ID {
		return true
	}
	return left.ProviderCallID != "" &&
		left.ProviderCallID == right.ProviderCallID
}

func findActivity(
	session workflowsessionRuntime.Session,
	id workflowsessionRuntime.ActivityID,
) *workflowsessionRuntime.Activity {
	for i := range session.Timeline {
		if session.Timeline[i].ID == id {
			v := session.Timeline[i]
			return &v
		}
	}
	return nil
}

func findProgramFrame(
	execution workflowsessionRuntime.Execution,
	id workflowsessionRuntime.ProgramFrameID,
) *workflowsessionRuntime.ProgramFrame {
	for index := range execution.ProgramFrames {
		if execution.ProgramFrames[index].ID == id {
			value := execution.ProgramFrames[index]
			return &value
		}
	}
	return nil
}

func findWorkItem(
	execution workflowsessionRuntime.Execution,
	id workflowsessionRuntime.WorkItemID,
) *workflowsessionRuntime.WorkItem {
	for i := range execution.WorkItems {
		if execution.WorkItems[i].ID == id {
			v := execution.WorkItems[i]
			return &v
		}
	}
	return nil
}

func findSessionWorkItem(
	session workflowsessionRuntime.Session,
	execution workflowsessionRuntime.Execution,
	id workflowsessionRuntime.WorkItemID,
) *workflowsessionRuntime.WorkItem {
	if item := findWorkItem(execution, id); item != nil {
		return item
	}
	for _, candidate := range session.Executions {
		if candidate.ID == execution.ID {
			continue
		}
		if item := findWorkItem(candidate, id); item != nil {
			return item
		}
	}
	return nil
}

func durableActivityContext(
	session workflowsessionRuntime.Session,
	activity workflowsessionRuntime.Activity,
) ([]string, error) {
	if activity.Kind != workflowsessionRuntime.ActivityKindMessage ||
		activity.Message == nil ||
		activity.Message.Role != workflowsessionRuntime.MessageRoleUser {
		return nil, nil
	}

	for _, execution := range session.Executions {
		for _, item := range execution.WorkItems {
			if item.Type != workflowsessionRuntime.WorkItemTypeLLM ||
				item.Input.LLM == nil ||
				item.Input.LLM.InputActivityID != activity.ID ||
				item.Binding == nil ||
				item.Binding.Plan == nil {
				continue
			}
			values := make([]string, 0, len(item.Binding.Plan.Context))
			for _, value := range item.Binding.Plan.Context {
				text, err := jsonutil.DecodeCanonicalValue[string](value.Value)
				if err != nil {
					text = string(value.Value)
				}
				text = strings.TrimSpace(text)
				if text != "" {
					values = append(values, text)
				}
			}
			return values, nil
		}
	}
	return nil, nil
}

func (b *Binder) durableActivityInputs(
	ctx context.Context,
	session workflowsessionRuntime.Session,
	execution workflowsessionRuntime.Execution,
	activity workflowsessionRuntime.Activity,
) ([]inferenceSpec.InputUnion, error) {
	if activity.Message != nil &&
		activity.Message.Role == workflowsessionRuntime.MessageRoleAssistant &&
		activity.WorkItemID != "" {
		item := findSessionWorkItem(session, execution, activity.WorkItemID)
		if item != nil &&
			item.Type == workflowsessionRuntime.WorkItemTypeLLM &&
			item.Output != nil &&
			item.Output.LLM != nil &&
			len(item.Output.LLM.ProtocolOutputs) != 0 {
			return providerOutputsAsInputs(item.Output.LLM.ProtocolOutputs)
		}
	}

	output := make([]inferenceSpec.InputUnion, 0, 1)
	input, err := b.activityToInput(ctx, activity)
	if err != nil {
		return nil, err
	}
	output = append(output, input)
	output = append(output, activityToolResultInputs(activity)...)
	return output, nil
}

func providerOutputsAsInputs(
	values []jsonutil.CanonicalValue,
) ([]inferenceSpec.InputUnion, error) {
	output := make([]inferenceSpec.InputUnion, 0, len(values))
	for index := range values {
		value, err := jsonutil.DecodeCanonicalValue[inferenceSpec.OutputUnion](
			values[index],
		)
		if err != nil {
			return nil, fmt.Errorf(
				"decode durable provider output %d: %w",
				index,
				err,
			)
		}
		if input := providerOutputAsInput(value, index); input != nil {
			output = append(output, *input)
		}
	}
	return output, nil
}

func providerOutputAsInput(
	value inferenceSpec.OutputUnion,
	fallbackIndex int,
) *inferenceSpec.InputUnion {
	switch value.Kind {
	case inferenceSpec.OutputKindOutputMessage:
		return &inferenceSpec.InputUnion{
			Kind:          inferenceSpec.InputKindOutputMessage,
			OutputMessage: value.OutputMessage,
		}
	case inferenceSpec.OutputKindReasoningMessage:
		return &inferenceSpec.InputUnion{
			Kind:             inferenceSpec.InputKindReasoningMessage,
			ReasoningMessage: value.ReasoningMessage,
		}
	case inferenceSpec.OutputKindFunctionToolCall:
		return &inferenceSpec.InputUnion{
			Kind:             inferenceSpec.InputKindFunctionToolCall,
			FunctionToolCall: value.FunctionToolCall,
		}
	case inferenceSpec.OutputKindCustomToolCall:
		return &inferenceSpec.InputUnion{
			Kind:           inferenceSpec.InputKindCustomToolCall,
			CustomToolCall: value.CustomToolCall,
		}
	case inferenceSpec.OutputKindWebSearchToolCall:
		return &inferenceSpec.InputUnion{
			Kind:              inferenceSpec.InputKindWebSearchToolCall,
			WebSearchToolCall: value.WebSearchToolCall,
		}
	case inferenceSpec.OutputKindWebSearchToolOutput:
		return &inferenceSpec.InputUnion{
			Kind:                inferenceSpec.InputKindWebSearchToolOutput,
			WebSearchToolOutput: value.WebSearchToolOutput,
		}
	default:
		return &inferenceSpec.InputUnion{
			Kind: inferenceSpec.InputKindOutputMessage,
			OutputMessage: &inferenceSpec.InputOutputContent{
				ID:     fmt.Sprintf(unavailableOutputIDFormat, fallbackIndex),
				Role:   inferenceSpec.RoleAssistant,
				Status: inferenceSpec.StatusCompleted,
				Contents: []inferenceSpec.InputOutputContentItemUnion{{
					Kind: inferenceSpec.ContentItemKindText,
					TextItem: &inferenceSpec.ContentItemText{
						Text: fmt.Sprintf(unavailableOutputTextFmt, value.Kind),
					},
				}},
			},
		}
	}
}

func (b *Binder) activityToInput(
	ctx context.Context,
	a workflowsessionRuntime.Activity,
) (inferenceSpec.InputUnion, error) {
	text := ""
	if a.Message != nil {
		text = a.Message.Text
	}
	contents := []inferenceSpec.InputOutputContentItemUnion{}
	if strings.TrimSpace(text) != "" {
		contents = append(
			contents,
			inferenceSpec.InputOutputContentItemUnion{
				Kind:     inferenceSpec.ContentItemKindText,
				TextItem: &inferenceSpec.ContentItemText{Text: text},
			},
		)
	}
	if a.Message != nil {
		if len(a.Message.Attachments) != 0 {
			if b == nil || b.attachmentService == nil {
				return inferenceSpec.InputUnion{}, errors.New(
					"attachment snapshot runtime is unavailable",
				)
			}
			blocks, err := b.attachmentService.MaterializeBlocks(
				ctx,
				a.Message.Attachments,
				attachmentRuntime.MaterializeOptions{},
			)
			if err != nil {
				return inferenceSpec.InputUnion{}, fmt.Errorf(
					"materialize message attachments: %w",
					err,
				)
			}
			for _, block := range blocks {
				if item, ok := attachmentruntime.ProviderContentItem(block); ok {
					contents = append(contents, item)
				}
			}
		}
		for _, update := range a.Message.AppContext {
			contents = append(
				contents,
				inferenceSpec.InputOutputContentItemUnion{
					Kind: inferenceSpec.ContentItemKindText,
					TextItem: &inferenceSpec.ContentItemText{
						Text: appContextInputText(update),
					},
				},
			)
		}
	}

	role := inferenceSpec.RoleUser
	if a.Message != nil && a.Message.Role != "" {
		role = inferenceSpec.RoleEnum(a.Message.Role)
	}
	message := &inferenceSpec.InputOutputContent{
		ID:       string(a.ID),
		Role:     role,
		Status:   inferenceSpec.StatusNone,
		Contents: contents,
	}

	if role == inferenceSpec.RoleAssistant {
		message.Status = inferenceSpec.StatusCompleted
		return inferenceSpec.InputUnion{
			Kind:          inferenceSpec.InputKindOutputMessage,
			OutputMessage: message,
		}, nil
	}

	return inferenceSpec.InputUnion{
		Kind:         inferenceSpec.InputKindInputMessage,
		InputMessage: message,
	}, nil
}

func activityToolResultInputs(
	activity workflowsessionRuntime.Activity,
) []inferenceSpec.InputUnion {
	if activity.Message == nil ||
		len(activity.Message.ToolResults) == 0 {
		return nil
	}
	output := make(
		[]inferenceSpec.InputUnion,
		0,
		len(activity.Message.ToolResults),
	)
	for _, result := range activity.Message.ToolResults {
		output = append(output, toolOutputInput(
			result.WorkItemID,
			workflowsessionRuntime.ToolCall{
				ID:             result.CallID,
				ProviderCallID: result.ProviderCallID,
				ChoiceID:       result.ChoiceID,
				Name:           result.Name,
				Type:           result.Type,
			},
			workflowsessionRuntime.ToolOutput{
				Kind:       result.Kind,
				Text:       result.Text,
				Contents:   cloneToolOutputContents(result.Contents),
				Structured: result.Structured.Clone(),
				Error:      result.Error,
			},
		))
	}
	return output
}

func appContextInputText(
	update workflowsessionRuntime.AppContextUpdate,
) string {
	value := jsonutil.MustCanonicalValue(struct {
		Source            string                                     `json:"source"`
		ResourceURI       string                                     `json:"resourceURI,omitempty"`
		Content           []workflowsessionRuntime.AppContextContent `json:"content,omitempty"`
		StructuredContent jsonutil.CanonicalValue                    `json:"structuredContent,omitempty"`
	}{
		Source:            approvedAppContextSource,
		ResourceURI:       update.ResourceURI,
		Content:           update.Content,
		StructuredContent: update.StructuredContent.Clone(),
	})
	return approvedAppContextPreamble +
		string(value)
}

func injectedContextInput(
	activityID workflowsessionRuntime.ActivityID,
	index int,
	text string,
) inferenceSpec.InputUnion {
	return inferenceSpec.InputUnion{
		Kind: inferenceSpec.InputKindInputMessage,
		InputMessage: &inferenceSpec.InputOutputContent{
			ID: fmt.Sprintf(
				runtimeContextIDFormat,
				activityID,
				index,
			),
			Role:   inferenceSpec.RoleUser,
			Status: inferenceSpec.StatusNone,
			Contents: []inferenceSpec.InputOutputContentItemUnion{{
				Kind: inferenceSpec.ContentItemKindText,
				TextItem: &inferenceSpec.ContentItemText{
					Text: text,
				},
			}},
		},
	}
}

func toolResultToInput(item workflowsessionRuntime.WorkItem) inferenceSpec.InputUnion {
	return toolOutputInput(
		item.ID,
		item.Input.Tool.Call,
		*item.Output.Tool,
	)
}

func toolOutputInput(
	resultID workflowsessionRuntime.WorkItemID,
	call workflowsessionRuntime.ToolCall,
	result workflowsessionRuntime.ToolOutput,
) inferenceSpec.InputUnion {
	contents := cloneToolOutputContents(result.Contents)
	if len(contents) == 0 {
		contents = []inferenceSpec.ToolOutputItemUnion{{
			Kind: inferenceSpec.ContentItemKindText,
			TextItem: &inferenceSpec.ContentItemText{
				Text: toolOutputText(result),
			},
		}}
	}

	toolType := call.Type
	if toolType == "" {
		toolType = inferenceSpec.ToolTypeFunction
	}
	output := &inferenceSpec.ToolOutput{
		Type:     toolType,
		ID:       string(resultID),
		CallID:   firstText(call.ProviderCallID, call.ID),
		ChoiceID: call.ChoiceID,
		Name:     call.Name,
		Role:     inferenceSpec.RoleTool,
		Status:   inferenceSpec.StatusCompleted,
		IsError:  result.Kind != workflowsessionRuntime.ToolOutputKindSuccess,
		Contents: contents,
	}
	if toolType == inferenceSpec.ToolTypeCustom {
		return inferenceSpec.InputUnion{
			Kind:             inferenceSpec.InputKindCustomToolOutput,
			CustomToolOutput: output,
		}
	}
	return inferenceSpec.InputUnion{
		Kind:               inferenceSpec.InputKindFunctionToolOutput,
		FunctionToolOutput: output,
	}
}

func cloneToolOutputContents(
	values []inferenceSpec.ToolOutputItemUnion,
) []inferenceSpec.ToolOutputItemUnion {
	return jsonutil.CloneJSONInValue(values)
}

func toolOutputText(result workflowsessionRuntime.ToolOutput) string {
	if strings.TrimSpace(result.Text) != "" {
		return result.Text
	}
	if strings.TrimSpace(result.Error) != "" {
		return result.Error
	}
	if len(result.Structured) != 0 {
		return string(result.Structured)
	}
	return defaultToolCompletedText
}
