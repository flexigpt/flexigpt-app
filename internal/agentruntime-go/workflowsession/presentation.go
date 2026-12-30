package workflowsession

import (
	"slices"
	"sort"
	"strings"
	"time"

	inferenceSpec "github.com/flexigpt/inference-go/spec"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const workflowExecTerminalStr = "the workflow execution is terminal."

type WorkflowExecutionDisplay struct {
	WorkflowName        string                       `json:"workflowName"`
	WorkflowDescription string                       `json:"workflowDescription,omitempty"`
	Destinations        []WorkflowDestinationDisplay `json:"destinations,omitempty"`
}

type WorkflowDestinationDisplay struct {
	Destination WorkflowDestinationRef `json:"destination"`
	DisplayName string                 `json:"displayName"`
	Description string                 `json:"description,omitempty"`
	TargetKind  WorkflowTargetKind     `json:"targetKind"`
}

type WorkflowActionAuthority string

const (
	WorkflowActionAuthorityLocalOnly WorkflowActionAuthority = "localOnly"
)

type WorkflowActionOwner string

const (
	WorkflowActionOwnerExecution WorkflowActionOwner = "execution"
	WorkflowActionOwnerWorkItem  WorkflowActionOwner = "workItem"
	WorkflowActionOwnerTurn      WorkflowActionOwner = "turn"
	WorkflowActionOwnerToolCall  WorkflowActionOwner = "toolCall"
	WorkflowActionOwnerWait      WorkflowActionOwner = "wait"
)

type WorkflowActionKind string

const (
	WorkflowActionPauseExecution  WorkflowActionKind = "pauseExecution"
	WorkflowActionResumeExecution WorkflowActionKind = "resumeExecution"
	WorkflowActionCancelExecution WorkflowActionKind = "cancelExecution"
	WorkflowActionExecuteWorkItem WorkflowActionKind = "executeWorkItem"
	WorkflowActionRetryWorkItem   WorkflowActionKind = "retryWorkItem"
	WorkflowActionResolveWait     WorkflowActionKind = "resolveWait"

	WorkflowActionPauseTurn           WorkflowActionKind = "pauseTurn"
	WorkflowActionResumeTurn          WorkflowActionKind = "resumeTurn"
	WorkflowActionCancelTurn          WorkflowActionKind = "cancelTurn"
	WorkflowActionContinueTurn        WorkflowActionKind = "continueTurn"
	WorkflowActionExecuteToolCall     WorkflowActionKind = "executeToolCall"
	WorkflowActionRetryToolCall       WorkflowActionKind = "retryToolCall"
	WorkflowActionSkipToolCall        WorkflowActionKind = "skipToolCall"
	WorkflowActionCompleteToolAsError WorkflowActionKind = "completeToolAsError"
)

type WorkflowActionDescriptor struct {
	Kind                      WorkflowActionKind      `json:"kind"`
	Owner                     WorkflowActionOwner     `json:"owner"`
	Authority                 WorkflowActionAuthority `json:"authority"`
	Available                 bool                    `json:"available"`
	DisabledReason            string                  `json:"disabledReason,omitempty"`
	Consequence               string                  `json:"consequence,omitempty"`
	InputSchema               jsonutil.CanonicalValue `json:"inputSchema,omitempty"`
	AllowedResolutions        []WaitResolution        `json:"allowedResolutions,omitempty"`
	ExecutionID               ExecutionID             `json:"executionID,omitempty"`
	WorkItemID                WorkItemID              `json:"workItemID,omitempty"`
	TurnID                    basesession.TurnID      `json:"turnID,omitempty"`
	ToolCallID                basesession.ToolCallID  `json:"toolCallID,omitempty"`
	WaitID                    basesession.WaitID      `json:"waitID,omitempty"`
	ExpectedBaseRevision      basesession.Revision    `json:"expectedBaseRevision,omitempty"`
	ExpectedWorkflowRevision  basesession.Revision    `json:"expectedWorkflowRevision,omitempty"`
	ExpectedTurnRevision      basesession.Revision    `json:"expectedTurnRevision,omitempty"`
	ExpectedExecutionRevision basesession.Revision    `json:"expectedExecutionRevision,omitempty"`
}

type WorkflowExecutionProgress struct {
	TotalWorkItems     int `json:"totalWorkItems"`
	CompletedWorkItems int `json:"completedWorkItems"`
	FailedWorkItems    int `json:"failedWorkItems"`
	WaitingWorkItems   int `json:"waitingWorkItems"`
	RunningWorkItems   int `json:"runningWorkItems"`
	PendingWaits       int `json:"pendingWaits"`
	AttemptCount       int `json:"attemptCount"`
}

// WorkflowMessageOrigin safely associates a visible message with its owning
// Workflow execution. It never exposes a Base Turn ID or provider payload.
type WorkflowMessageOrigin struct {
	MessageID   basesession.MessageID `json:"messageID"`
	ExecutionID ExecutionID           `json:"executionID"`
	WorkItemID  WorkItemID            `json:"workItemID,omitempty"`
	ResponseID  string                `json:"responseID,omitempty"`
}

// WorkflowResponseAutomationPresentation is the public, authoritative state
// for response automation controls. It deliberately exposes availability and
// hold scope, but not Base Turn identities or scheduler internals.
type WorkflowResponseAutomationPresentation struct {
	AutomaticToolsHeld      bool                            `json:"automaticToolsHeld"`
	AutomaticToolsScope     basesession.AutomationHoldScope `json:"automaticToolsScope,omitempty"`
	CanHoldAutomaticTools   bool                            `json:"canHoldAutomaticTools"`
	CanResumeAutomaticTools bool                            `json:"canResumeAutomaticTools"`

	AutomaticFollowUpHeld      bool                            `json:"automaticFollowUpHeld"`
	AutomaticFollowUpScope     basesession.AutomationHoldScope `json:"automaticFollowUpScope,omitempty"`
	CanHoldAutomaticFollowUp   bool                            `json:"canHoldAutomaticFollowUp"`
	CanResumeAutomaticFollowUp bool                            `json:"canResumeAutomaticFollowUp"`
}

// WorkflowResponsePresentation is the public state of one response WorkItem.
//
// A response is internally executed by BaseSession, but callers use only the
// Workflow Execution and WorkItem identities. It deliberately excludes Base
// turn IDs, provider protocol values, attachment content, Tool binding data,
// and rich binary Tool output.
type WorkflowResponsePresentation struct {
	ExecutionID      ExecutionID                              `json:"executionID"`
	WorkItemID       WorkItemID                               `json:"workItemID"`
	ResponseID       string                                   `json:"responseID,omitempty"`
	Revision         basesession.Revision                     `json:"revision"`
	ResponseSequence uint64                                   `json:"responseSequence"`
	State            basesession.TurnState                    `json:"state"`
	MessageID        basesession.MessageID                    `json:"messageID,omitempty"`
	Status           string                                   `json:"status,omitempty"`
	Text             string                                   `json:"text,omitempty"`
	Thinking         string                                   `json:"thinking,omitempty"`
	Error            *basesession.OperationError              `json:"error,omitempty"`
	Usage            *inferenceSpec.Usage                     `json:"usage,omitempty"`
	Automation       *WorkflowResponseAutomationPresentation  `json:"automation,omitempty"`
	Continuation     WorkflowResponseContinuationPresentation `json:"continuation"`
	ToolCalls        []basesession.ToolCall                   `json:"toolCalls,omitempty"`
	Waits            []basesession.Wait                       `json:"waits,omitempty"`
	Outcome          *basesession.TurnOutcome                 `json:"outcome,omitempty"`
}

func workflowResponseContinuation(
	value basesession.Continuation,
) WorkflowResponseContinuationPresentation {
	output := WorkflowResponseContinuationPresentation{
		Revision:         value.Revision,
		ConsumedRevision: value.ConsumedRevision,
		Text:             value.Text,
		Attachments:      append([]attachmentRuntime.AttachmentHandle(nil), value.Attachments...),
		AppContext:       jsonutil.CloneJSONInValue(value.AppContext),
		Defaults:         jsonutil.CloneJSONInValue(value.Defaults),
		UpdatedAt:        new(value.UpdatedAt),
	}
	return output
}

func buildWorkflowResponseAutomationPresentation(
	turn basesession.Turn,
) *WorkflowResponseAutomationPresentation {
	availability := basesession.AutomationAvailabilityForTurn(turn)
	if !availability.Available() {
		return nil
	}

	return &WorkflowResponseAutomationPresentation{
		AutomaticToolsHeld:      availability.Tools.Held,
		AutomaticToolsScope:     availability.Tools.Scope,
		CanHoldAutomaticTools:   availability.Tools.CanHold,
		CanResumeAutomaticTools: availability.Tools.CanResume,

		AutomaticFollowUpHeld:      availability.Continuation.Held,
		AutomaticFollowUpScope:     availability.Continuation.Scope,
		CanHoldAutomaticFollowUp:   availability.Continuation.CanHold,
		CanResumeAutomaticFollowUp: availability.Continuation.CanResume,
	}
}

// WorkflowWaitPresentation is the public review contract for a Workflow wait.
// It excludes runtime-private wait bindings and accepted response payloads.
type WorkflowWaitPresentation struct {
	ID                 basesession.WaitID      `json:"id"`
	WorkItemID         WorkItemID              `json:"workItemID"`
	Status             WaitStatus              `json:"status"`
	Kind               WaitKind                `json:"kind"`
	Summary            jsonutil.CanonicalValue `json:"summary,omitempty"`
	InputSchema        jsonutil.CanonicalValue `json:"inputSchema,omitempty"`
	AllowedResolutions []WaitResolution        `json:"allowedResolutions,omitempty"`
	Deadline           *time.Time              `json:"deadline,omitempty"`
	Assignees          *WaitAssignees          `json:"assignees,omitempty"`
	Resolution         WaitResolution          `json:"resolution,omitempty"`
	ResolvedBy         *HumanActor             `json:"resolvedBy,omitempty"`
	Error              *SanitizedError         `json:"error,omitempty"`
}

func workflowWaitPresentations(values []Wait) []WorkflowWaitPresentation {
	output := make([]WorkflowWaitPresentation, 0, len(values))
	for _, value := range values {
		item := WorkflowWaitPresentation{
			ID:                 value.ID,
			WorkItemID:         value.WorkItemID,
			Status:             value.Status,
			Kind:               value.Request.Kind,
			Summary:            value.Request.Summary.Clone(),
			InputSchema:        value.Request.InputSchema.Clone(),
			AllowedResolutions: append([]WaitResolution(nil), value.Request.AllowedResolutions...),
			Deadline:           cloneTime(value.Request.Deadline),
			Resolution:         value.Resolution,
			ResolvedBy:         cloneHumanActor(value.ResolvedBy),
			Error:              cloneWorkflowSanitizedError(value.Error),
		}
		if value.Request.Assignees != nil {
			assignees := *value.Request.Assignees
			assignees.Users = append([]string(nil), value.Request.Assignees.Users...)
			assignees.Roles = append([]string(nil), value.Request.Assignees.Roles...)
			item.Assignees = &assignees
		}
		output = append(output, item)
	}
	return output
}

type WorkflowWorkItemPresentation struct {
	ID          WorkItemID         `json:"id"`
	FrameID     ProgramFrameID     `json:"frameID"`
	Type        WorkItemType       `json:"type"`
	State       WorkItemState      `json:"state"`
	DisplayName string             `json:"displayName"`
	AttemptIDs  []AttemptID        `json:"attemptIDs,omitempty"`
	BaseTurnID  basesession.TurnID `json:"baseTurnID,omitempty"`
	Error       *SanitizedError    `json:"error,omitempty"`
	CreatedAt   time.Time          `json:"createdAt"`
	UpdatedAt   time.Time          `json:"updatedAt"`
}

type WorkflowResultMedia struct {
	WorkItemID   WorkItemID                          `json:"workItemID"`
	SourceStepID string                              `json:"sourceStepID"`
	Contents     []inferenceSpec.ToolOutputItemUnion `json:"contents"`
}

type WorkflowExecutionResultPresentation struct {
	Present       bool                    `json:"present"`
	Value         jsonutil.CanonicalValue `json:"value,omitempty"`
	SourceFrameID ProgramFrameID          `json:"sourceFrameID,omitempty"`
	Media         []WorkflowResultMedia   `json:"media,omitempty"`
}

type WorkflowExecutionPresentation struct {
	ExecutionID          ExecutionID                          `json:"executionID"`
	Revision             basesession.Revision                 `json:"revision"`
	State                ExecutionState                       `json:"state"`
	Workflow             *WorkflowExecutionDisplay            `json:"workflow,omitempty"`
	Invocation           *WorkflowInvocation                  `json:"invocation,omitempty"`
	Foreground           bool                                 `json:"foreground"`
	ConversationScope    string                               `json:"conversationScope"`
	ReplacementMessageID basesession.MessageID                `json:"replacementMessageID,omitempty"`
	Progress             WorkflowExecutionProgress            `json:"progress"`
	WorkItems            []WorkflowWorkItemPresentation       `json:"workItems"`
	Waits                []WorkflowWaitPresentation           `json:"waits,omitempty"`
	StepOutcomes         []WorkflowStepOutcomeProjection      `json:"stepOutcomes,omitempty"`
	Result               *WorkflowExecutionResultPresentation `json:"result,omitempty"`
	Publications         []ConversationPublicationProjection  `json:"publications,omitempty"`
	Actions              []WorkflowActionDescriptor           `json:"actions"`
	Outcome              *ExecutionOutcome                    `json:"outcome,omitempty"`
	CreatedAt            time.Time                            `json:"createdAt"`
	UpdatedAt            time.Time                            `json:"updatedAt"`
}

type TriggerSchedulePresentation struct {
	Calendar       string                 `json:"calendar,omitempty"`
	Interval       WorkflowDuration       `json:"interval,omitempty"`
	TimeZone       string                 `json:"timeZone,omitempty"`
	Overlap        WorkflowTriggerOverlap `json:"overlap,omitempty"`
	Missed         WorkflowTriggerMissed  `json:"missed"`
	NextOccurrence *time.Time             `json:"nextOccurrence,omitempty"`
	LastOccurrence *time.Time             `json:"lastOccurrence,omitempty"`
}

type TriggerEventPresentation struct {
	Event    string                  `json:"event"`
	Behavior WorkflowTriggerBehavior `json:"behavior,omitempty"`
}

type TriggerRegistrationPresentation struct {
	ID          TriggerID                    `json:"id"`
	Revision    uint64                       `json:"revision"`
	TriggerName string                       `json:"triggerName"`
	DisplayName string                       `json:"displayName"`
	Kind        WorkflowTriggerKind          `json:"kind"`
	State       TriggerRegistrationState     `json:"state"`
	Event       *TriggerEventPresentation    `json:"event,omitempty"`
	Schedule    *TriggerSchedulePresentation `json:"schedule,omitempty"`
	Invocation  *WorkflowTriggerInvocation   `json:"invocation,omitempty"`
	ReplacedBy  TriggerID                    `json:"replacedBy,omitempty"`
	CreatedAt   time.Time                    `json:"createdAt"`
	UpdatedAt   time.Time                    `json:"updatedAt"`
}

// WorkItemIDPair avoids exposing a Base turn identity while keeping the
// response associated with its Workflow execution in one concrete value.
type WorkItemIDPair struct {
	ExecutionID ExecutionID `json:"executionID"`
}

func BuildWorkflowResponsePresentation(
	session Session,
	executionID ExecutionID,
	workItemID WorkItemID,
	turn basesession.Turn,
) WorkflowResponsePresentation {
	output := WorkflowResponsePresentation{
		ExecutionID:      executionID,
		WorkItemID:       workItemID,
		Revision:         turn.Revision,
		ResponseSequence: turn.EventSequence,
		State:            turn.State,
		Continuation:     workflowResponseContinuation(turn.Continuation),
		Automation:       buildWorkflowResponseAutomationPresentation(turn),
		ToolCalls:        workflowResponseToolCalls(turn.ToolCalls),
		Waits:            jsonutil.CloneJSONInValue(turn.Waits),
	}
	if turn.Outcome != nil {
		value := *turn.Outcome
		output.Outcome = &value
	}
	if len(turn.ModelOperations) == 0 {
		return output
	}

	operation := turn.ModelOperations[len(turn.ModelOperations)-1]
	output.ResponseID = string(operation.ID)
	output.Text = operation.StreamedText
	output.Thinking = operation.StreamedThinking
	output.MessageID = operation.AssistantMessageID
	output.Status = operation.AssistantMessageStatus
	if operation.Error != nil {
		value := *operation.Error
		output.Error = &value
	}
	if operation.Usage != nil {
		value := *operation.Usage
		output.Usage = &value
	}

	if output.MessageID != "" &&
		output.Status != "" &&
		output.Text != "" {
		return output
	}

	messages := session.Conversation.Messages
	if turn.Scope.Isolated {
		messages = turn.Transcript
	}
	for _, message := range slices.Backward(messages) {
		if message.Role != basesession.MessageRoleAssistant ||
			message.ModelOperationID != operation.ID {
			continue
		}
		if output.MessageID == "" {
			output.MessageID = message.ID
		}
		if output.Status == "" {
			output.Status = message.Status
		}
		if output.Text == "" {
			output.Text = message.Text
		}
		break
	}
	return output
}

func BuildWorkflowResponsePresentations(
	session Session,
) []WorkflowResponsePresentation {
	output := make([]WorkflowResponsePresentation, 0)
	for _, execution := range session.Executions {
		for _, item := range execution.WorkItems {
			if item.Input.BaseTurn == nil ||
				item.Input.BaseTurn.Reference == nil {
				continue
			}
			for _, turn := range session.Turns {
				if turn.ID != item.Input.BaseTurn.Reference.TurnID {
					continue
				}
				output = append(output, BuildWorkflowResponsePresentation(
					session,
					execution.ID,
					item.ID,
					turn,
				))
				break
			}
		}
	}
	sort.Slice(output, func(left, right int) bool {
		if output[left].ExecutionID != output[right].ExecutionID {
			return output[left].ExecutionID < output[right].ExecutionID
		}
		return output[left].WorkItemID < output[right].WorkItemID
	})
	return output
}

// BuildWorkflowMessageOrigins returns response ownership for current and
// historical Base Turn attempts. It derives only public Workflow identities.
func BuildWorkflowMessageOrigins(session Session) []WorkflowMessageOrigin {
	turns := make(map[basesession.TurnID]basesession.Turn, len(session.Turns))
	for _, turn := range session.Turns {
		turns[turn.ID] = turn
	}

	output := make([]WorkflowMessageOrigin, 0)
	seen := make(map[basesession.MessageID]struct{})
	for executionIndex := range session.Executions {
		execution := &session.Executions[executionIndex]
		for itemIndex := range execution.WorkItems {
			item := &execution.WorkItems[itemIndex]
			if item.Input.BaseTurn == nil {
				continue
			}

			for _, turnID := range responseWorkItemTurnIDs(execution, item) {
				turn, found := turns[turnID]
				if !found {
					continue
				}
				operationIDs := make(
					map[basesession.ModelOperationID]struct{},
					len(turn.ModelOperations),
				)
				for _, operation := range turn.ModelOperations {
					operationIDs[operation.ID] = struct{}{}
				}

				messages := session.Conversation.Messages
				if turn.Scope.Isolated {
					messages = turn.Transcript
				}
				for _, message := range messages {
					if message.Role != basesession.MessageRoleAssistant ||
						message.ID == "" ||
						message.ModelOperationID == "" {
						continue
					}
					if _, belongs := operationIDs[message.ModelOperationID]; !belongs {
						continue
					}
					if _, duplicate := seen[message.ID]; duplicate {
						continue
					}
					seen[message.ID] = struct{}{}
					output = append(output, WorkflowMessageOrigin{
						MessageID:   message.ID,
						ExecutionID: execution.ID,
						WorkItemID:  item.ID,
						ResponseID:  string(message.ModelOperationID),
					})
				}
			}
		}
	}

	sort.Slice(output, func(left, right int) bool {
		if output[left].MessageID != output[right].MessageID {
			return output[left].MessageID < output[right].MessageID
		}
		if output[left].ExecutionID != output[right].ExecutionID {
			return output[left].ExecutionID < output[right].ExecutionID
		}
		return output[left].WorkItemID < output[right].WorkItemID
	})
	return output
}

func workflowMessageOriginForMessage(
	session Session,
	message basesession.ConversationMessage,
) *WorkflowMessageOrigin {
	for _, origin := range BuildWorkflowMessageOrigins(session) {
		if origin.MessageID != message.ID {
			continue
		}
		value := origin
		return &value
	}

	owners := make([]basesession.TurnOwner, 0, 2)
	if message.InputOwner != nil {
		owners = append(owners, *message.InputOwner)
	}
	if message.Provenance != nil {
		owners = append(owners, message.Provenance.Owner)
	}
	for _, owner := range owners {
		if owner.Category != basesession.TurnOwnerCategoryExternal ||
			!strings.HasPrefix(owner.ID, "workflow-execution:") {
			continue
		}
		executionID := ExecutionID(strings.TrimPrefix(
			owner.ID,
			"workflow-execution:",
		))
		if executionID == "" {
			continue
		}
		for _, execution := range session.Executions {
			if execution.ID != executionID {
				continue
			}
			return &WorkflowMessageOrigin{
				MessageID:   message.ID,
				ExecutionID: executionID,
			}
		}
		for _, submission := range session.Submissions {
			if submission.ExecutionID != executionID {
				continue
			}
			return &WorkflowMessageOrigin{
				MessageID:   message.ID,
				ExecutionID: executionID,
			}
		}
	}
	return nil
}

func workflowResponseToolCalls(
	values []basesession.ToolCall,
) []basesession.ToolCall {
	output := jsonutil.CloneJSONInValue(values)
	for callIndex := range output {
		// Binding and authorization data are execution-private. Result content
		// is public response state and must remain available for Tool chips.
		output[callIndex].Binding.Data = nil
		output[callIndex].Authorization = nil
	}
	return output
}

func (v WorkflowDestinationRef) Validate() error {
	switch v.Kind {
	case WorkflowDestinationKindCall:
		if err := validateID("workflow destination call path", v.CallPath); err != nil {
			return err
		}
		if v.BindingKey != "" {
			return ErrInvalidWorkflowDestination
		}
	case WorkflowDestinationKindBinding:
		if err := validateID("workflow destination binding key", v.BindingKey); err != nil {
			return err
		}
		if v.CallPath != "" {
			return ErrInvalidWorkflowDestination
		}
	default:
		return ErrInvalidWorkflowDestination
	}
	return nil
}

func (v WorkflowDirectOperationSettings) Validate() error {
	if len(v.Arguments) != 0 && !v.Arguments.Valid() {
		return ErrInvalidWorkflowDestination
	}
	if len(v.Arguments) == 0 && v.Automatic == nil {
		return ErrInvalidWorkflowDestination
	}
	return nil
}

func (v WorkflowDestinationOverride) Validate() error {
	if err := v.Destination.Validate(); err != nil {
		return err
	}
	switch v.State {
	case WorkflowDestinationOverrideSet:
		if v.Target == nil && v.Configuration == nil && v.Direct == nil {
			return ErrInvalidWorkflowDestination
		}
		if v.Target != nil {
			if err := basesession.ValidateArtifactSelection(*v.Target); err != nil {
				return err
			}
		}
		if v.Destination.Kind == WorkflowDestinationKindBinding &&
			(v.Target == nil ||
				v.Configuration != nil ||
				v.Direct != nil) {
			return ErrInvalidWorkflowDestination
		}
		if v.Direct != nil {
			if err := v.Direct.Validate(); err != nil {
				return err
			}
		}
	case WorkflowDestinationOverrideClear:
		if v.Target != nil || v.Configuration != nil || v.Direct != nil {
			return ErrInvalidWorkflowDestination
		}
	default:
		return ErrInvalidWorkflowDestination
	}
	return nil
}

func (v WorkflowInvocation) Validate() error {
	if !v.Input.Valid() {
		return ErrInvalidWorkflowDestination
	}
	if err := basesession.ValidateTurnLimits(v.TurnLimits); err != nil {
		return err
	}
	if v.ExecutionLimits != nil {
		if err := v.ExecutionLimits.Validate(); err != nil {
			return err
		}
	}
	for _, input := range v.Attachments {
		if err := input.Validate(); err != nil {
			return err
		}
	}
	seen := make(map[string]struct{}, len(v.DestinationOverrides))
	for _, override := range v.DestinationOverrides {
		if err := override.Validate(); err != nil {
			return err
		}
		key := string(override.Destination.Kind) + "\x00" +
			override.Destination.CallPath + "\x00" +
			override.Destination.BindingKey
		if _, duplicate := seen[key]; duplicate {
			return ErrInvalidWorkflowDestination
		}
		seen[key] = struct{}{}
	}
	return nil
}

func (v WorkflowExecutionDisplay) Validate() error {
	if strings.TrimSpace(v.WorkflowName) == "" {
		return ErrInvalidWorkflowDestination
	}
	for _, destination := range v.Destinations {
		if err := destination.Destination.Validate(); err != nil {
			return err
		}
		if strings.TrimSpace(destination.DisplayName) == "" {
			return ErrInvalidWorkflowDestination
		}
	}
	return nil
}

// latestWorkflowEventActivity returns a safe upsert candidate. Repeated
// events can contain the same activity ID. Consumers must upsert by ID.
func latestWorkflowEventActivity(
	session Session,
	executionID ExecutionID,
) *Activity {
	for _, activity := range slices.Backward(session.Timeline) {
		if executionID != "" && activity.ExecutionID != executionID {
			continue
		}
		value := jsonutil.CloneJSONInValue(activity)
		if value.Action != nil {
			value.Action.Output = nil
		}
		if value.Workflow != nil {
			value.Workflow.Output = nil
		}
		return &value
	}
	return nil
}

func workflowExecutionStepOutcomes(
	execution Execution,
) []WorkflowStepOutcomeProjection {
	output := make([]WorkflowStepOutcomeProjection, 0)
	for _, frame := range execution.ProgramFrames {
		if frame.Program.InterpreterID != WorkflowInterpreterID {
			continue
		}
		state, err := jsonutil.DecodeCanonicalValue[WorkflowState](
			frame.State.Data,
		)
		if err != nil {
			continue
		}
		output = append(output, WorkflowStepOutcomeProjection{
			ExecutionID: execution.ID,
			FrameID:     frame.ID,
			Outcomes:    cloneWorkflowStepOutcomes(state.Outcomes),
		})
	}
	return output
}

func BuildExecutionPresentation(
	execution Execution,
	publications []ConversationPublicationProjection,
) WorkflowExecutionPresentation {
	output := WorkflowExecutionPresentation{
		ExecutionID: execution.ID,
		Revision:    execution.Revision,
		State:       execution.State,
		Progress: WorkflowExecutionProgress{
			TotalWorkItems: len(execution.WorkItems),
			AttemptCount:   len(execution.Attempts),
		},
		WorkItems:            make([]WorkflowWorkItemPresentation, 0, len(execution.WorkItems)),
		Waits:                workflowWaitPresentations(execution.Waits),
		StepOutcomes:         workflowExecutionStepOutcomes(execution),
		Actions:              []WorkflowActionDescriptor{},
		CreatedAt:            execution.CreatedAt,
		UpdatedAt:            execution.UpdatedAt,
		ReplacementMessageID: execution.ReplacementMessageID,
		Outcome:              cloneWorkflowExecutionOutcome(execution.Outcome),
	}

	if execution.Origin != nil {
		output.Foreground = execution.Origin.Foreground
		if execution.Origin.Invocation != nil {
			value := jsonutil.CloneJSONInValue(*execution.Origin.Invocation)
			output.Invocation = &value
		}
		if execution.Origin.Display != nil {
			value := jsonutil.CloneJSONInValue(*execution.Origin.Display)
			output.Workflow = &value
		}
	}
	if output.Workflow == nil {
		output.Workflow = &WorkflowExecutionDisplay{
			WorkflowName: "Workflow",
		}
	}
	switch {
	case output.Foreground:
		output.ConversationScope = "foreground"
	case len(execution.WorkItems) == 0:
		output.ConversationScope = "none"
	default:
		output.ConversationScope = "isolated"
	}

	for _, item := range execution.WorkItems {
		presentation := WorkflowWorkItemPresentation{
			ID:          item.ID,
			FrameID:     item.FrameID,
			Type:        item.Type,
			State:       item.State,
			DisplayName: workflowWorkItemDisplayName(item),
			AttemptIDs:  append([]AttemptID(nil), item.AttemptIDs...),
			Error:       cloneWorkflowSanitizedError(item.Error),
			CreatedAt:   item.CreatedAt,
			UpdatedAt:   item.UpdatedAt,
		}
		if item.Input.BaseTurn != nil && item.Input.BaseTurn.Reference != nil {
			presentation.BaseTurnID = item.Input.BaseTurn.Reference.TurnID
		}
		output.WorkItems = append(output.WorkItems, presentation)

		switch item.State {
		case WorkItemStateCompleted:
			output.Progress.CompletedWorkItems++
		case WorkItemStateFailed, WorkItemStateBlocked, WorkItemStateUncertain:
			output.Progress.FailedWorkItems++
		case WorkItemStateWaiting, WorkItemStateResourceWaiting, WorkItemStateRetryWaiting:
			output.Progress.WaitingWorkItems++
		case WorkItemStateBinding, WorkItemStateDispatched:
			output.Progress.RunningWorkItems++
		default:
		}
	}
	for _, wait := range execution.Waits {
		if wait.Status == WaitStatusPending || wait.Status == WaitStatusResolving {
			output.Progress.PendingWaits++
		}
	}
	for _, publication := range publications {
		if publication.ExecutionID == execution.ID {
			output.Publications = append(output.Publications, publication)
		}
	}

	if execution.State.Terminal() {
		result := WorkflowExecutionResultPresentation{}
		var root *ProgramFrame
		for _, frame := range execution.ProgramFrames {
			if frame.ParentFrameID != "" || !frame.Status.Terminal() {
				continue
			}
			value := frame
			root = &value
			result.SourceFrameID = frame.ID
			if len(frame.Output) != 0 && frame.Output.Valid() {
				result.Present = true
				result.Value = frame.Output.Clone()
			}
			break
		}
		if root != nil {
			if program, err := WorkflowProgramFromSnapshot(root.Program); err == nil {
				for _, source := range program.ResultMedia {
					for _, item := range execution.WorkItems {
						if item.FrameID != root.ID ||
							item.ProgramPath != "step/"+source.StepID ||
							item.Output == nil ||
							item.Output.Tool == nil ||
							len(item.Output.Tool.Contents) == 0 {
							continue
						}
						result.Media = append(result.Media, WorkflowResultMedia{
							WorkItemID:   item.ID,
							SourceStepID: source.StepID,
							Contents: jsonutil.CloneJSONInValue(
								item.Output.Tool.Contents,
							),
						})
					}
				}
			}
		}
		output.Result = &result
	}

	output.Actions = workflowExecutionActionDescriptors(execution)
	return output
}

func workflowWorkItemDisplayName(item WorkItem) string {
	switch item.Type {
	case WorkItemTypeBaseTurn:
		return "Response"
	case WorkItemTypeTool:
		if item.Input.Tool != nil &&
			strings.TrimSpace(item.Input.Tool.Invocation.Tool.DisplayName) != "" {
			return item.Input.Tool.Invocation.Tool.DisplayName
		}
		return "Tool"
	case WorkItemTypeWait:
		return "Workflow wait"
	case WorkItemTypeChildCall:
		return "Workflow call"
	case WorkItemTypeTransform:
		return "Workflow transformation"
	case WorkItemTypeCondition:
		return "Workflow decision"
	case WorkItemTypeStateUpdate:
		return "Workflow state update"
	case WorkItemTypeCompensation:
		return "Workflow compensation"
	case WorkItemTypeReconciliation:
		return "Workflow recovery"
	default:
		return "Workflow step"
	}
}

func workflowExecutionActionDescriptors(
	execution Execution,
) []WorkflowActionDescriptor {
	actions := make([]WorkflowActionDescriptor, 0, 3+2*len(execution.WorkItems)+len(execution.Waits))
	terminal := execution.State.Terminal()

	//nolint:gocritic // No combine append.
	actions = append(actions, workflowAction(
		WorkflowActionPauseExecution,
		WorkflowActionOwnerExecution,
		execution,
		"",
		"",
		"",
		"",
		!terminal && !execution.Controls.Paused,
		workflowExecutionActionReason(
			terminal,
			execution.Controls.Paused,
			"Workflow scheduling is already paused.",
		),
		"Pause new Workflow scheduling. Active responses continue.",
	))
	actions = append(actions, workflowAction(
		WorkflowActionResumeExecution,
		WorkflowActionOwnerExecution,
		execution,
		"",
		"",
		"",
		"",
		!terminal && execution.Controls.Paused,
		workflowExecutionActionReason(
			terminal,
			!execution.Controls.Paused,
			"Workflow scheduling is already active.",
		),
		"Resume new Workflow scheduling.",
	))
	actions = append(actions, workflowAction(
		WorkflowActionCancelExecution,
		WorkflowActionOwnerExecution,
		execution,
		"",
		"",
		"",
		"",
		!terminal,
		workflowExecutionActionReason(
			terminal,
			false,
			"",
		),
		"Cancel owned work and start required cleanup.",
	))

	for _, item := range execution.WorkItems {
		runnable := item.State == WorkItemStateReady &&
			!item.Automatic &&
			!unresolvedDependencies(execution, item) &&
			!execution.Controls.Paused &&
			!execution.Controls.CancellationRequested &&
			!terminal
		actions = append(actions, workflowAction(
			WorkflowActionExecuteWorkItem,
			WorkflowActionOwnerWorkItem,
			execution,
			item.ID,
			"",
			"",
			"",
			runnable,
			workflowWorkItemExecutionReason(execution, item),
			"Execute the selected manual Workflow step.",
		))

		retryable := false
		if !terminal && !execution.Controls.CancellationRequested {
			switch item.Type {
			case WorkItemTypeTool:
				retryable = workflowToolRetryEligibility(item).Validate() == nil
			case WorkItemTypeBaseTurn:
				retryable = workflowBaseTurnRetryEligible(item)
			default:
			}
		}
		actions = append(actions, workflowAction(
			WorkflowActionRetryWorkItem,
			WorkflowActionOwnerWorkItem,
			execution,
			item.ID,
			"",
			"",
			"",
			retryable,
			workflowWorkItemRetryReason(execution, item),
			"Create a new eligible Workflow work attempt.",
		))
	}

	for _, wait := range execution.Waits {
		available := wait.Status == WaitStatusPending && !terminal
		actions = append(actions, WorkflowActionDescriptor{
			Kind:                      WorkflowActionResolveWait,
			Owner:                     WorkflowActionOwnerWait,
			Authority:                 WorkflowActionAuthorityLocalOnly,
			Available:                 available,
			DisabledReason:            workflowWaitActionReason(wait, terminal),
			Consequence:               "Submit one allowed response for this Workflow request.",
			InputSchema:               wait.Request.InputSchema.Clone(),
			AllowedResolutions:        append([]WaitResolution(nil), wait.Request.AllowedResolutions...),
			ExecutionID:               execution.ID,
			WorkItemID:                wait.WorkItemID,
			WaitID:                    wait.ID,
			ExpectedExecutionRevision: execution.Revision,
		})
	}
	return actions
}

func workflowAction(
	kind WorkflowActionKind,
	owner WorkflowActionOwner,
	execution Execution,
	workItemID WorkItemID,
	turnID basesession.TurnID,
	toolCallID basesession.ToolCallID,
	waitID basesession.WaitID,
	available bool,
	reason string,
	consequence string,
) WorkflowActionDescriptor {
	return WorkflowActionDescriptor{
		Kind:                      kind,
		Owner:                     owner,
		Authority:                 WorkflowActionAuthorityLocalOnly,
		Available:                 available,
		DisabledReason:            reason,
		Consequence:               consequence,
		ExecutionID:               execution.ID,
		WorkItemID:                workItemID,
		TurnID:                    turnID,
		ToolCallID:                toolCallID,
		WaitID:                    waitID,
		ExpectedExecutionRevision: execution.Revision,
	}
}

func workflowExecutionActionReason(
	terminal bool,
	inverse bool,
	message string,
) string {
	if terminal {
		return workflowExecTerminalStr
	}
	if inverse {
		return message
	}
	return ""
}

func workflowWorkItemExecutionReason(
	execution Execution,
	item WorkItem,
) string {
	switch {
	case execution.State.Terminal():
		return workflowExecTerminalStr
	case execution.Controls.Paused:
		return "Workflow scheduling is paused."
	case execution.Controls.CancellationRequested:
		return "The Workflow execution is cancelling."
	case item.Automatic:
		return "This Workflow step is automatic."
	case item.State != WorkItemStateReady:
		return "The Workflow step is not ready."
	case unresolvedDependencies(execution, item):
		return "A required Workflow dependency is not settled."
	default:
		return ""
	}
}

func workflowBaseTurnRetryEligible(item WorkItem) bool {
	if item.Type != WorkItemTypeBaseTurn ||
		!item.State.Terminal() ||
		item.Input.BaseTurn == nil {
		return false
	}

	// A completed Base Turn is already represented by the assistant message.
	// Retrying it would create a surprising background action after every
	// ordinary chat response. Users retry completed chat work by editing and
	// resending the user message.
	switch item.State {
	case WorkItemStateFailed,
		WorkItemStateCancelled,
		WorkItemStateUncertain,
		WorkItemStateBlocked:
	default:
		return false
	}

	work := item.Input.BaseTurn
	return work.Admission != nil ||
		(work.Reference != nil && work.Reference.Admitted)
}

func workflowWorkItemRetryReason(
	execution Execution,
	item WorkItem,
) string {
	if execution.State.Terminal() {
		return workflowExecTerminalStr
	}
	if execution.Controls.CancellationRequested {
		return "The Workflow execution is cancelling."
	}
	switch item.Type {
	case WorkItemTypeTool:
		if err := workflowToolRetryEligibility(item).Validate(); err != nil {
			return err.Error()
		}
		return ""

	case WorkItemTypeBaseTurn:
		if !item.State.Terminal() {
			return "The response is still active."
		}
		if !workflowBaseTurnRetryEligible(item) {
			return "The response has no retry admission source."
		}
		return ""

	default:
		return "This Workflow step has no manual retry operation."
	}
}

func workflowWaitActionReason(wait Wait, terminal bool) string {
	if terminal {
		return workflowExecTerminalStr
	}
	if wait.Status != WaitStatusPending {
		return "The Workflow request is not waiting for a response."
	}
	return ""
}

func cloneWorkflowExecutionOutcome(
	value *ExecutionOutcome,
) *ExecutionOutcome {
	if value == nil {
		return nil
	}
	output := *value
	output.Error = cloneWorkflowSanitizedError(value.Error)
	return &output
}

func BuildTriggerRegistrationPresentation(
	value TriggerRegistration,
) TriggerRegistrationPresentation {
	revision := value.Revision
	if revision == 0 {
		// Existing durable registrations were written before registration
		// revisions became observable. Their first observable revision is 1.
		revision = 1
	}
	output := TriggerRegistrationPresentation{
		ID:          value.ID,
		Revision:    revision,
		TriggerName: value.TriggerName,
		DisplayName: firstNonEmpty(value.TriggerName, "Workflow trigger"),
		Kind:        value.Kind,
		State:       value.State,
		ReplacedBy:  value.ReplacedBy,
		CreatedAt:   value.CreatedAt,
		UpdatedAt:   value.UpdatedAt,
	}
	if value.Invocation != nil {
		invocation := jsonutil.CloneJSONInValue(*value.Invocation)
		output.Invocation = &invocation
	}

	program, err := WorkflowProgramFromSnapshot(value.Program)
	if err != nil {
		return output
	}
	trigger, found := workflowTriggerForName(program, value.TriggerName)
	if !found {
		return output
	}
	if trigger.Event != nil {
		output.Event = &TriggerEventPresentation{
			Event:    trigger.Event.Event,
			Behavior: trigger.Event.Behavior,
		}
	}
	if trigger.Schedule != nil {
		output.Schedule = &TriggerSchedulePresentation{
			Calendar:       trigger.Schedule.Calendar,
			Interval:       trigger.Schedule.Interval,
			TimeZone:       trigger.Schedule.TimeZone,
			Overlap:        trigger.Schedule.Overlap,
			Missed:         trigger.Schedule.Missed,
			NextOccurrence: cloneTime(value.NextOccurrence),
			LastOccurrence: cloneTime(value.LastOccurrence),
		}
	}
	return output
}

func sortTriggerPresentations(values []TriggerRegistrationPresentation) {
	sort.Slice(values, func(left, right int) bool {
		if values[left].CreatedAt.Equal(values[right].CreatedAt) {
			return values[left].ID < values[right].ID
		}
		return values[left].CreatedAt.Before(values[right].CreatedAt)
	})
}
