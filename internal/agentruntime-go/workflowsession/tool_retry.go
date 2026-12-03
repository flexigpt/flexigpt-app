package workflowsession

import (
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// WorkItemRetrySnapshot preserves the previous current snapshot before retry
// resets it. Attempts and effect records remain in their original collections.
type WorkItemRetrySnapshot struct {
	RecordedAt   time.Time          `json:"recordedAt"`
	State        WorkItemState      `json:"state"`
	EffectState  EffectState        `json:"effectState,omitempty"`
	Binding      *SemanticBinding   `json:"binding,omitempty"`
	Output       *WorkItemOutput    `json:"output,omitempty"`
	Error        *SanitizedError    `json:"error,omitempty"`
	LLMStream    *LLMStreamState    `json:"llmStream,omitempty"`
	PortStreams  []PortStream       `json:"portStreams,omitempty"`
	RetryState   *RetryState        `json:"retryState,omitempty"`
	WaitID       basesession.WaitID `json:"waitID,omitempty"`
	DispatchedAt *time.Time         `json:"dispatchedAt,omitempty"`
	CompletedAt  *time.Time         `json:"completedAt,omitempty"`
}

func recordWorkRetrySnapshot(item *WorkItem, now time.Time) {
	if item == nil {
		return
	}
	snapshot := WorkItemRetrySnapshot{
		RecordedAt:   now.UTC(),
		State:        item.State,
		EffectState:  item.EffectState,
		Binding:      item.Binding,
		Output:       item.Output,
		Error:        item.Error,
		LLMStream:    item.LLMStream,
		PortStreams:  item.PortStreams,
		RetryState:   item.RetryState,
		WaitID:       item.WaitID,
		DispatchedAt: item.DispatchedAt,
		CompletedAt:  item.CompletedAt,
	}
	item.RetryHistory = append(
		item.RetryHistory,
		jsonutil.CloneJSONInValue(snapshot),
	)
}

func toolRetryEligibility(item WorkItem) basesession.ToolRetryEligibility {
	if item.Type != WorkItemTypeTool || item.Input.Tool == nil {
		return basesession.ToolRetryEligibility{}
	}
	active := false
	switch item.State {
	case WorkItemStateBinding,
		WorkItemStateDispatched,
		WorkItemStateWaiting,
		WorkItemStateReconciling:
		active = true
	default:
	}

	hasOutput := item.Output != nil && item.Output.Tool != nil
	return basesession.ToolRetryEligibility{
		State:           basesession.ToolRetryState(item.State),
		Active:          active,
		Consumed:        item.ConsumedByWorkItemID != "",
		HasOutput:       hasOutput,
		OutputSucceeded: hasOutput && item.Output.Tool.Kind == basesession.ToolOutputKindSuccess,
	}
}

func validateRetryToolControlExecution(
	execution Execution,
	workItemID WorkItemID,
) string {
	if execution.State.Terminal() ||
		execution.Controls.CancellationRequested {
		return errTerminalToolControl
	}
	for _, wait := range execution.Waits {
		if wait.Status != WaitStatusPending &&
			wait.Status != WaitStatusResolving {
			continue
		}
		ownsRetry := wait.WorkItemID == workItemID ||
			wait.WorkItemID == recoveryReviewWorkItemID
		if wait.Status == WaitStatusResolving && ownsRetry {
			return "tool wait resolution is active and cannot be retried"
		}
		if wait.Request.Kind == WaitKindRecovery {
			if !ownsRetry {
				return errRecoveryPendingToolControl
			}
			continue
		}
		if ownsRetry {
			return "tool work has an active domain wait"
		}
	}
	return ""
}

func validateRetryToolBatchItem(
	execution Execution,
	item WorkItem,
) string {
	if item.Type != WorkItemTypeTool || item.Input.Tool == nil {
		return errToolWorkItemUnavailable
	}
	if item.Input.Tool.Call.Binding.Kind == basesession.ToolBindingKindProvider {
		return errProviderToolManualMutation
	}
	if item.ConsumedByWorkItemID != "" {
		return errToolResultAlreadyConsumed
	}
	frame := mutableFrame(&execution, item.FrameID)
	if frame == nil || frame.Status.Terminal() || frame.CancellationRequested {
		return errToolOutsideCurrentBatch
	}
	if frameHasActiveLLMWork(execution, frame.ID) {
		return errActiveLLMToolControl
	}
	if frame.Program.InterpreterID == BuiltinAgentLoopInterpreterID {
		return validateManualToolBatchItem(execution, item)
	}
	return ""
}

func (r *Runtime) retireToolRetryRecoveryWaitsLocked(
	execution *Execution,
	workItemID WorkItemID,
) {
	if execution == nil {
		return
	}
	for index := range execution.Waits {
		wait := &execution.Waits[index]
		if wait.Request.Kind != WaitKindRecovery ||
			wait.Status != WaitStatusPending ||
			(wait.WorkItemID != workItemID &&
				wait.WorkItemID != recoveryReviewWorkItemID) {
			continue
		}
		wait.Status = WaitStatusResolved
		wait.Resolution = WaitResolutionContinue
		wait.UpdatedAt = r.now()
		r.cancelWaitDeadlineLocked(wait.ID)
		delete(r.privateWaits, wait.ID)
	}
}

func automaticRetryFailure(item WorkItem) *SanitizedError {
	if item.Error != nil {
		return cloneWorkflowSanitizedError(item.Error)
	}
	if item.Type != WorkItemTypeTool ||
		item.Output == nil ||
		item.Output.Tool == nil ||
		item.Output.Tool.Kind == basesession.ToolOutputKindSuccess {
		return nil
	}
	return &SanitizedError{
		Code:     "tool_output_unsuccessful",
		Category: ErrorCategoryExecution,
		Effect:   item.EffectState,
		Message: firstNonEmpty(
			item.Output.Tool.Error,
			item.Output.Tool.Text,
			"tool work completed with a non-success output",
		),
	}
}
