package workflowsession

import (
	"errors"
	"slices"
	"strconv"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	workflowLLMMessagePrefix      = "workflow-llm:"
	workflowLLMMessageInputMidfix = ":input:"
	workflowHandoffIntentPrefix   = "workflow-handoff:"
	workflowPathColonSeparator    = ":"
)

type preparedWorkflowBaseInvocation struct {
	Defaults           basesession.InvocationDefaults
	Messages           []basesession.ConversationMessage
	Context            []string
	CapturedInvocation *basesession.CapturedInvocation
}

func (v WorkflowLLMInvocationTemplate) Validate() error {
	if (len(v.MessageSegments) == 0) == (v.Conversation == nil) {
		return errors.New(
			"workflow invocation requires messages or a foreground conversation boundary",
		)
	}
	if v.Conversation != nil {
		if err := v.Conversation.Validate(); err != nil {
			return err
		}
	}
	if err := basesession.ValidateTurnLimits(v.TurnLimits); err != nil {
		return err
	}
	if len(v.MessageSegments) == 0 && v.Conversation == nil {
		return errors.New("workflow model or agent invocation requires messages")
	}
	if v.Defaults != nil && v.DefaultsOverride != nil {
		return errors.New(
			"workflow model or agent invocation has both captured and source defaults",
		)
	}
	if v.DefaultsOverride != nil &&
		workflowInvocationOverridesTarget(v.DefaultsOverride) {
		return errors.New(
			"workflow model or agent defaults cannot replace the selected target",
		)
	}
	if len(v.PreparedTargets) != 0 &&
		(v.Defaults == nil || v.DefaultsOverride != nil) {
		return errors.New(
			"prepared workflow model or agent invocation has no captured defaults",
		)
	}
	for _, segment := range v.MessageSegments {
		if (len(segment.Messages) == 0) == (segment.Collection == nil) {
			return errors.New("workflow model or agent message segment is invalid")
		}
		if segment.Collection != nil {
			if err := segment.Collection.Validate(); err != nil {
				return err
			}
		}
		for index := range segment.Messages {
			if err := segment.Messages[index].Validate(); err != nil {
				return err
			}
		}
	}
	for _, segment := range v.InstructionSegments {
		if (len(segment.Instructions) == 0) == (segment.Collection == nil) {
			return errors.New("workflow model or agent instruction segment is invalid")
		}
		if segment.Collection != nil {
			if err := segment.Collection.Validate(); err != nil {
				return err
			}
		}
		for index := range segment.Instructions {
			if err := segment.Instructions[index].Validate(); err != nil {
				return err
			}
		}
	}

	return nil
}

func (v CapturedWorkflowLLMInvocation) Validate() error {
	if v.Defaults == nil {
		return errors.New(
			"captured workflow model or agent invocation has no defaults",
		)
	}
	if v.CapturedAt.IsZero() {
		return errors.New("captured workflow model or agent invocation has no logical time")
	}
	if err := basesession.ValidateTurnLimits(v.TurnLimits); err != nil {
		return err
	}
	if (len(v.Messages) == 0) == (v.Conversation == nil) {
		return errors.New(
			"captured workflow invocation requires messages or a foreground conversation boundary",
		)
	}
	if len(v.PreparedTargets) == 0 {
		return errors.New(
			"captured workflow model or agent invocation has no prepared targets",
		)
	}
	for index := range v.Messages {
		if err := v.Messages[index].Validate(); err != nil {
			return err
		}
	}
	for index := range v.Instructions {
		if err := v.Instructions[index].Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (v WorkflowLLMMessage) Validate() error {
	if v.Message != nil {
		if v.Role != "" || v.Text != nil || len(v.Attachments) != 0 {
			return errors.New(
				"workflow message cannot contain both a shared message and template fields",
			)
		}
		return basesession.ValidateConversationMessage(*v.Message)
	}
	switch v.Role {
	case basesession.MessageRoleSystem,
		basesession.MessageRoleDeveloper,
		basesession.MessageRoleUser,
		basesession.MessageRoleAssistant:
	default:
		return errors.New("workflow model or agent message role is unsupported")
	}
	if v.Text != nil {
		if err := v.Text.Validate(); err != nil {
			return err
		}
	}
	for _, attachment := range v.Attachments {
		if err := attachment.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (v WorkflowLLMInstruction) Validate() error {
	if v.ID != "" {
		if err := validateID("workflow instruction ID", v.ID); err != nil {
			return err
		}
	}
	return v.Content.Validate()
}

func (i *WorkflowInterpreter) captureWorkflowLLMInvocation(
	program WorkflowProgram,
	state WorkflowState,
	template WorkflowLLMInvocationTemplate,
) (CapturedWorkflowLLMInvocation, error) {
	if err := template.Validate(); err != nil {
		return CapturedWorkflowLLMInvocation{}, err
	}
	output := CapturedWorkflowLLMInvocation{
		Defaults:        template.Defaults,
		PreparedTargets: template.PreparedTargets,
		CapturedAt:      state.LogicalTime.UTC(),
		TurnLimits:      template.TurnLimits,
	}
	if template.Conversation != nil {
		value, err := i.evaluate(*template.Conversation, program, state)
		if err != nil {
			return CapturedWorkflowLLMInvocation{}, err
		}
		boundary, err := jsonutil.DecodeCanonicalValue[basesession.ConversationBoundary](value)
		if err != nil || boundary.MessageID == "" {
			return CapturedWorkflowLLMInvocation{}, errors.New(
				"workflow foreground conversation boundary is invalid",
			)
		}
		output.Conversation = &boundary
	}
	for _, segment := range template.MessageSegments {
		values := segment.Messages
		if segment.Collection != nil {
			value, err := i.evaluate(*segment.Collection, program, state)
			if err != nil {
				return CapturedWorkflowLLMInvocation{}, err
			}
			values, err = decodeWorkflowLLMMessageCollection(value)
			if err != nil {
				return CapturedWorkflowLLMInvocation{}, err
			}
		}
		for _, message := range values {
			if message.Message != nil {
				output.Messages = append(
					output.Messages,
					WorkflowLLMMessage{Message: message.Message},
				)
				continue
			}
			captured := WorkflowLLMMessage{
				Role:        message.Role,
				Attachments: message.Attachments,
			}
			if message.Text != nil {
				value, err := i.evaluate(*message.Text, program, state)
				if err != nil {
					return CapturedWorkflowLLMInvocation{}, err
				}
				captured.Text = &WorkflowValue{
					Kind:    WorkflowValueLiteral,
					Literal: value.Clone(),
				}
			}
			output.Messages = append(output.Messages, captured)
		}
	}
	for _, segment := range template.InstructionSegments {
		values := segment.Instructions
		if segment.Collection != nil {
			value, err := i.evaluate(*segment.Collection, program, state)
			if err != nil {
				return CapturedWorkflowLLMInvocation{}, err
			}
			values, err = decodeWorkflowLLMInstructionCollection(value)
			if err != nil {
				return CapturedWorkflowLLMInvocation{}, err
			}
		}
		for _, instruction := range values {
			value, err := i.evaluate(instruction.Content, program, state)
			if err != nil {
				return CapturedWorkflowLLMInvocation{}, err
			}
			output.Instructions = append(output.Instructions, WorkflowLLMInstruction{
				ID:    instruction.ID,
				Label: instruction.Label,
				Content: WorkflowValue{
					Kind:    WorkflowValueLiteral,
					Literal: value.Clone(),
				},
			})
		}
	}
	if err := output.Validate(); err != nil {
		return CapturedWorkflowLLMInvocation{}, err
	}
	return output, nil
}

func (i *WorkflowInterpreter) captureWorkflowCallInvocation(
	program WorkflowProgram,
	state WorkflowState,
	call WorkflowCall,
) (CapturedWorkflowLLMInvocation, error) {
	if call.LLMTemplate != nil && call.CapturedLLMInvocation != nil {
		return CapturedWorkflowLLMInvocation{}, errors.New(
			"workflow call has template and captured model invocation data",
		)
	}
	if call.CapturedLLMInvocation != nil {
		if err := call.CapturedLLMInvocation.Validate(); err != nil {
			return CapturedWorkflowLLMInvocation{}, err
		}
		return *call.CapturedLLMInvocation, nil
	}
	if call.LLMTemplate == nil {
		return CapturedWorkflowLLMInvocation{}, errors.New(
			"workflow call has no model or agent invocation template",
		)
	}
	return i.captureWorkflowLLMInvocation(program, state, *call.LLMTemplate)
}

func decodeWorkflowLLMMessageCollection(
	value jsonutil.CanonicalValue,
) ([]WorkflowLLMMessage, error) {
	var values []basesession.ConversationMessage
	if err := jsonutil.DecodeCanonicalInto(value, &values); err != nil || len(values) == 0 {
		return nil, errors.New("workflow message collection did not produce typed messages")
	}
	output := make([]WorkflowLLMMessage, 0, len(values))
	for _, value := range values {
		current := value
		message := WorkflowLLMMessage{
			Message: &current,
		}
		if err := message.Validate(); err != nil {
			return nil, err
		}
		output = append(output, message)
	}
	return output, nil
}

func decodeWorkflowLLMInstructionCollection(
	value jsonutil.CanonicalValue,
) ([]WorkflowLLMInstruction, error) {
	var values []struct {
		ID      string `json:"id,omitempty"`
		Label   string `json:"label,omitempty"`
		Content string `json:"content"`
	}
	if err := jsonutil.DecodeCanonicalInto(value, &values); err != nil {
		return nil, errors.New("workflow instruction collection did not produce typed instructions")
	}
	output := make([]WorkflowLLMInstruction, 0, len(values))
	for _, value := range values {
		instruction := WorkflowLLMInstruction{
			ID:      value.ID,
			Label:   value.Label,
			Content: WorkflowValue{Kind: WorkflowValueLiteral, Literal: jsonutil.MustCanonicalValue(value.Content)},
		}
		if err := instruction.Validate(); err != nil {
			return nil, err
		}
		output = append(output, instruction)
	}
	return output, nil
}

func (i *WorkflowInterpreter) prepareCapturedWorkflowLLMInvocation(
	frame ProgramFrame,
	path string,
	targetName string,
	target WorkflowTarget,
	captured CapturedWorkflowLLMInvocation,
) (preparedWorkflowBaseInvocation, error) {
	if err := captured.Validate(); err != nil {
		return preparedWorkflowBaseInvocation{}, err
	}
	prepared, found := captured.PreparedTargets[targetName]
	if !found {
		return preparedWorkflowBaseInvocation{}, errors.New(
			"workflow model or agent invocation has no captured target facts",
		)
	}
	if prepared.Model == nil {
		return preparedWorkflowBaseInvocation{}, errors.New(
			"workflow invocation has no prepared model",
		)
	}
	switch target.Kind {
	case WorkflowTargetModel:
		if target.Artifact == nil || *target.Artifact != *prepared.Model {
			return preparedWorkflowBaseInvocation{}, errors.New(
				"prepared model differs from workflow target",
			)
		}
	case WorkflowTargetAgent:
		if target.Artifact == nil ||
			prepared.Agent == nil ||
			*target.Artifact != *prepared.Agent {
			return preparedWorkflowBaseInvocation{}, errors.New(
				"prepared agent differs from workflow target",
			)
		}
	default:
		return preparedWorkflowBaseInvocation{}, errors.New(
			"prepared workflow invocation has another target kind",
		)
	}

	defaults := *captured.Defaults
	defaults, capturedInvocation, context, err := basesession.ApplyPreparedContributionPlan(
		defaults,
		prepared,
	)
	if err != nil {
		return preparedWorkflowBaseInvocation{}, err
	}

	messages := make([]basesession.ConversationMessage, 0, len(captured.Messages))
	for index := range captured.Messages {
		message := captured.Messages[index]
		if message.Message != nil {
			current := *message.Message
			if current.ID == "" {
				current.ID = basesession.MessageID(
					workflowLLMMessagePrefix + string(frame.ID) + ":" + path + ":" + strconv.Itoa(index),
				)
			}
			if current.CreatedAt.IsZero() {
				current.CreatedAt = captured.CapturedAt
			}
			messages = append(messages, current)
			continue
		}
		text := ""
		if message.Text != nil {
			text, err = capturedWorkflowLLMText(*message.Text)
			if err != nil {
				return preparedWorkflowBaseInvocation{}, err
			}
		}
		messages = append(messages, basesession.ConversationMessage{
			ID: basesession.MessageID(
				workflowLLMMessagePrefix +
					string(frame.ID) +
					workflowPathColonSeparator +
					path +
					workflowLLMMessageInputMidfix +
					strconv.Itoa(index),
			),
			CreatedAt:   captured.CapturedAt,
			Role:        message.Role,
			Status:      string(basesession.MessageStatusAccepted),
			Text:        text,
			Attachments: message.Attachments,
		})
	}
	if len(messages) == 0 && captured.Conversation == nil {
		return preparedWorkflowBaseInvocation{}, errors.New(
			"workflow model or agent invocation produced no concrete messages",
		)
	}
	if len(messages) != 0 {
		last := &messages[len(messages)-1]
		last.InjectedContext = append(last.InjectedContext, context...)
		context = nil
	}

	for _, instruction := range captured.Instructions {
		content, instructionErr := capturedWorkflowLLMText(
			instruction.Content,
		)
		if instructionErr != nil {
			return preparedWorkflowBaseInvocation{}, instructionErr
		}
		defaults.SystemInstructions = append(
			defaults.SystemInstructions,
			basesession.Instruction{
				ID:      instruction.ID,
				Label:   instruction.Label,
				Content: content,
			},
		)
	}

	return preparedWorkflowBaseInvocation{
		Defaults:           defaults,
		Messages:           messages,
		Context:            context,
		CapturedInvocation: capturedInvocation,
	}, nil
}

func capturedWorkflowLLMText(
	value WorkflowValue,
) (string, error) {
	if value.Kind != WorkflowValueLiteral {
		return "", errors.New(
			"captured workflow model or agent content is not literal",
		)
	}
	return jsonutil.DecodeCanonicalValue[string](value.Literal)
}

func workflowInvocationOverridesTarget(
	value *basesession.InvocationDefaultsOverride,
) bool {
	if value == nil {
		return false
	}
	if value.Agent != nil {
		return true
	}
	return slices.Contains(value.Clear, basesession.InvocationDefaultFieldAgent)
}

func (i *WorkflowInterpreter) invokeWorkflowLLMTarget(
	frame ProgramFrame,
	execution Execution,
	state WorkflowState,
	program WorkflowProgram,
	path string,
	step WorkflowStep,
	targetName string,
	target WorkflowTarget,
	call WorkflowCall,
	effect EffectContract,
	handoff *ConversationHandoffIntent,
	ports []PortPlan,
	budget *ExecutionBudget,
	providerTool *ProviderManagedToolTarget,
) (ProgramTransition, error) {
	if target.Kind != WorkflowTargetModel &&
		target.Kind != WorkflowTargetAgent {
		return workflowFailure(
			state,
			"workflow_target_invalid",
			"workflow target is not model or agent",
		)
	}

	automatic := true
	if call.DirectSettings != nil {
		if call.DirectSettings.Automatic != nil {
			automatic = *call.DirectSettings.Automatic
		}
	}
	if call.RetrySourceTurnID != "" {
		// A retry boundary has already persisted the authoritative Base Turn
		// identity. BaseTurnWork uses the shared BaseSession retry-admission
		// path instead of retaining another concrete model interaction.
		return i.workflowStepWork(
			program,
			state,
			path,
			WorkItemIntent{
				ProgramPath: path,
				Type:        WorkItemTypeBaseTurn,
				Automatic:   automatic,
				Effect:      effect,
				Budget:      cloneBudget(budget),
				Ports:       clonePortPlans(ports),
				Input: WorkItemPayload{BaseTurn: &BaseTurnWork{
					Handoff:           handoff,
					RetrySourceTurnID: call.RetrySourceTurnID,
				}},
			},
		)
	}

	if call.LLMTemplate == nil && call.CapturedLLMInvocation == nil {
		return workflowFailure(
			state,
			"workflow_invocation_input_invalid",
			"workflow model or agent target requires a typed invocation",
		)
	}
	captured, err := i.captureWorkflowCallInvocation(
		program,
		state,
		call,
	)
	if err != nil {
		return workflowFailure(state, "workflow_invocation_input_invalid", err.Error())
	}
	invocation, err := i.prepareCapturedWorkflowLLMInvocation(
		frame,
		path,
		targetName,
		target,
		captured,
	)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_invocation_input_invalid",
			err.Error(),
		)
	}

	if providerTool != nil {
		invocation.Defaults.ToolSelections = append(
			invocation.Defaults.ToolSelections,
			basesession.ToolSelection{
				Artifact: providerTool.Artifact.Selection(),
			},
		)
	}
	if len(invocation.Messages) == 0 && captured.Conversation == nil {
		return workflowFailure(
			state,
			"workflow_invocation_prepare_failed",
			"workflow model or agent invocation has no message payload",
		)
	}

	policy := basesession.TurnExecutionPolicy{
		Mode: basesession.TurnExecutionModeSingleModel,
	}
	if target.Kind == WorkflowTargetAgent {
		policy.Mode = basesession.TurnExecutionModeAgent
	}
	admission := BaseTurnAdmission{
		Foreground:         captured.Conversation != nil,
		Conversation:       captured.Conversation,
		CurrentContext:     invocation.Context,
		Limits:             captured.TurnLimits,
		Policy:             policy,
		Defaults:           basesession.SessionConfigurationFromInvocationDefaults(invocation.Defaults),
		CapturedInvocation: invocation.CapturedInvocation,
	}
	if len(invocation.Messages) != 0 {
		admission.CurrentMessageID = invocation.Messages[len(invocation.Messages)-1].ID
		admission.History = invocation.Messages[:len(invocation.Messages)-1]
		admission.Current = invocation.Messages[len(invocation.Messages)-1]
	}
	if captured.Conversation != nil {
		admission.CurrentMessageID = captured.Conversation.MessageID
	}
	for _, value := range admission.CurrentContext {
		if strings.TrimSpace(value) == "" {
			return workflowFailure(
				state, "workflow_invocation_input_invalid", "prepared context is empty",
			)
		}
	}

	return i.workflowStepWork(
		program,
		state,
		path,
		WorkItemIntent{
			ProgramPath: path,
			Type:        WorkItemTypeBaseTurn,
			Automatic:   true,
			Effect:      effect,
			Budget:      cloneBudget(budget),
			Ports:       clonePortPlans(ports),
			Input: WorkItemPayload{BaseTurn: &BaseTurnWork{
				Admission: &admission,
				Handoff:   handoff,
			}},
		},
	)
}

func (i *WorkflowInterpreter) handoffWorkflowAgentTarget(
	frame ProgramFrame,
	execution Execution,
	program WorkflowProgram,
	state WorkflowState,
	path string,
	step WorkflowStep,
	targetName string,
	target WorkflowTarget,
	call WorkflowCall,
	effect EffectContract,
	ports []PortPlan,
	budget *ExecutionBudget,
) (ProgramTransition, error) {
	if target.Kind != WorkflowTargetAgent || target.Artifact == nil {
		return workflowFailure(
			state,
			"workflow_handoff_invalid",
			"workflow handoff requires an agent target",
		)
	}
	if call.Conversation == nil {
		return workflowFailure(
			state,
			"workflow_handoff_invalid",
			"workflow handoff requires a conversation",
		)
	}

	conversationID, err := i.stringValue(
		*call.Conversation,
		program,
		state,
	)
	if err != nil {
		return workflowFailure(
			state,
			"workflow_handoff_invalid",
			err.Error(),
		)
	}

	owner := ""
	if call.Ownership != nil {
		owner, err = i.stringValue(
			call.Ownership.Owner,
			program,
			state,
		)
		if err != nil {
			return workflowFailure(
				state,
				"workflow_handoff_invalid",
				err.Error(),
			)
		}
	}

	targetAgent := *target.Artifact
	return i.invokeWorkflowLLMTarget(
		frame,
		execution,
		state,
		program,
		path,
		step,
		targetName,
		target,
		call,
		effect,
		&ConversationHandoffIntent{
			ID:                  workflowHandoffIntentPrefix + string(frame.ID) + workflowPathColonSeparator + path,
			ConversationID:      conversationID,
			Owner:               owner,
			TargetAgent:         targetAgent,
			RestoreOnCompletion: call.OnCompletion != WorkflowHandoffCompletionRetain,
		},
		ports,
		budget,
		nil,
	)
}
