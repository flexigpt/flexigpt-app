package workflowsession

import (
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

const (
	responseCancellingStr = "The response is cancelling."
	responseTerminalStr   = "The response is terminal."
)

// BuildExecutionPresentationForSession adds every public response-owned
// control to the same complete execution upsert that carries workflow-owned
// controls. Event consumers can therefore replace execution actions without
// retaining a snapshot-only global action list.
func BuildExecutionPresentationForSession(
	session Session,
	execution Execution,
	publications []ConversationPublicationProjection,
) WorkflowExecutionPresentation {
	output := BuildExecutionPresentation(execution, publications)

	for index := range output.Actions {
		output.Actions[index].ExpectedWorkflowRevision = session.WorkflowRevision
	}

	output.Actions = append(
		output.Actions,
		responseActionsForExecution(session, execution)...,
	)
	return output
}

// BuildBaseTurnActionDescriptors remains available only to narrow diagnostic
// reads that intentionally expose a Base turn. Unified chat presentation must
// use responseActionsForExecution instead.
func BuildBaseTurnActionDescriptors(
	_ basesession.SessionID,
	sessionRevision basesession.Revision,
	turn basesession.Turn,
) []WorkflowActionDescriptor {
	return buildBaseTurnActionDescriptors(
		sessionRevision,
		0,
		"",
		"",
		0,
		turn,
		true,
	)
}

func responseActionsForExecution(
	session Session,
	execution Execution,
) []WorkflowActionDescriptor {
	output := make([]WorkflowActionDescriptor, 0)

	for _, item := range execution.WorkItems {
		if item.Input.BaseTurn == nil ||
			item.Input.BaseTurn.Reference == nil ||
			!item.Input.BaseTurn.Reference.Admitted {
			continue
		}

		turnID := item.Input.BaseTurn.Reference.TurnID
		for _, turn := range session.Turns {
			if turn.ID != turnID {
				continue
			}
			output = append(
				output,
				buildBaseTurnActionDescriptors(
					session.Revision,
					session.WorkflowRevision,
					execution.ID,
					item.ID,
					execution.Revision,
					turn,
					false,
				)...,
			)
			break
		}
	}
	return output
}

func buildBaseTurnActionDescriptors(
	sessionRevision basesession.Revision,
	workflowRevision basesession.Revision,
	executionID ExecutionID,
	workItemID WorkItemID,
	executionRevision basesession.Revision,
	turn basesession.Turn,
	includeTurnID bool,
) []WorkflowActionDescriptor {
	actions := make([]WorkflowActionDescriptor, 0, 4+4*len(turn.ToolCalls)+len(turn.Waits))
	terminal := turn.State.Terminal()

	action := func(
		kind WorkflowActionKind,
		owner WorkflowActionOwner,
		available bool,
		reason string,
		consequence string,
		toolCallID basesession.ToolCallID,
		waitID basesession.WaitID,
	) {
		value := WorkflowActionDescriptor{
			Kind:                      kind,
			Owner:                     owner,
			Authority:                 WorkflowActionAuthorityLocalOnly,
			Available:                 available,
			DisabledReason:            reason,
			Consequence:               consequence,
			ExecutionID:               executionID,
			WorkItemID:                workItemID,
			ToolCallID:                toolCallID,
			WaitID:                    waitID,
			ExpectedBaseRevision:      sessionRevision,
			ExpectedWorkflowRevision:  workflowRevision,
			ExpectedExecutionRevision: executionRevision,
			ExpectedTurnRevision:      turn.Revision,
		}
		if includeTurnID {
			value.TurnID = turn.ID
		}
		actions = append(actions, value)
	}

	action(
		WorkflowActionPauseTurn,
		WorkflowActionOwnerTurn,
		!terminal && !turn.Controls.CancellationRequested && !turn.Controls.Paused,
		baseTurnActionReason(turn, "The response is already paused."),
		"Pause the current response.",
		"",
		"",
	)
	action(
		WorkflowActionResumeTurn,
		WorkflowActionOwnerTurn,
		!terminal && !turn.Controls.CancellationRequested && turn.Controls.Paused,
		baseTurnActionReason(turn, "The response is already active."),
		"Resume the current response.",
		"",
		"",
	)
	action(
		WorkflowActionCancelTurn,
		WorkflowActionOwnerTurn,
		!terminal,
		baseTurnActionReason(turn, ""),
		"Cancel the current response.",
		"",
		"",
	)
	action(
		WorkflowActionContinueTurn,
		WorkflowActionOwnerTurn,
		baseTurnCanContinue(turn),
		baseTurnContinueReason(turn),
		"Start the next model operation for this response.",
		"",
		"",
	)

	for _, call := range turn.ToolCalls {
		mutable, mutationReason := baseToolMutationAvailable(turn, call)
		executable := mutable &&
			(call.State == basesession.ToolCallStatePending ||
				call.State == basesession.ToolCallStateReady)
		completable := mutable &&
			(call.State == basesession.ToolCallStatePending ||
				call.State == basesession.ToolCallStateReady ||
				call.State == basesession.ToolCallStateFailed ||
				call.State == basesession.ToolCallStateBlocked ||
				call.State == basesession.ToolCallStateUncertain)
		retryable := baseToolRetryAvailable(turn, call)

		action(
			WorkflowActionExecuteToolCall,
			WorkflowActionOwnerToolCall,
			executable,
			mutationReason,
			"Execute the selected model-requested Tool.",
			call.ID,
			"",
		)
		action(
			WorkflowActionRetryToolCall,
			WorkflowActionOwnerToolCall,
			retryable,
			baseToolRetryReason(turn, call),
			"Retry an eligible model-requested Tool.",
			call.ID,
			"",
		)
		action(
			WorkflowActionSkipToolCall,
			WorkflowActionOwnerToolCall,
			completable,
			mutationReason,
			"Record a skipped result for this Tool.",
			call.ID,
			"",
		)
		action(
			WorkflowActionCompleteToolAsError,
			WorkflowActionOwnerToolCall,
			completable,
			mutationReason,
			"Record an error result for this Tool.",
			call.ID,
			"",
		)
	}

	for _, wait := range turn.Waits {
		ts := make([]WaitResolution, 0, len(wait.AllowedResolutions))
		for _, t := range wait.AllowedResolutions {
			ts = append(ts, WaitResolution(t))
		}
		value := WorkflowActionDescriptor{
			Kind:      WorkflowActionResolveWait,
			Owner:     WorkflowActionOwnerWait,
			Authority: WorkflowActionAuthorityLocalOnly,
			Available: !terminal && !turn.Controls.CancellationRequested &&
				wait.Status == basesession.WaitStatusPending,
			DisabledReason:            baseWaitActionReason(turn, wait),
			Consequence:               "Submit one allowed response for this request.",
			InputSchema:               wait.InputSchema.Clone(),
			AllowedResolutions:        ts,
			ExecutionID:               executionID,
			WorkItemID:                workItemID,
			WaitID:                    wait.ID,
			ExpectedBaseRevision:      sessionRevision,
			ExpectedWorkflowRevision:  workflowRevision,
			ExpectedExecutionRevision: executionRevision,
			ExpectedTurnRevision:      turn.Revision,
		}
		if includeTurnID {
			value.TurnID = turn.ID
		}
		actions = append(actions, value)
	}
	return actions
}

func baseTurnActionReason(
	turn basesession.Turn,
	current string,
) string {
	switch {
	case turn.State.Terminal():
		return responseTerminalStr
	case turn.Controls.CancellationRequested:
		return responseCancellingStr
	default:
		return current
	}
}

func baseTurnCanContinue(turn basesession.Turn) bool {
	if turn.State.Terminal() ||
		turn.Controls.Paused ||
		turn.Controls.CancellationRequested ||
		turn.ActiveModelOperationID != "" ||
		baseTurnHasPendingRecoveryReview(turn) {
		return false
	}
	for _, call := range turn.ToolCalls {
		switch call.State {
		case basesession.ToolCallStateEvaluationQueued,
			basesession.ToolCallStateEvaluating,
			basesession.ToolCallStateExecutionQueued,
			basesession.ToolCallStateWaiting,
			basesession.ToolCallStateRunning:
			return false
		default:
		}
		if !call.Required || call.ProviderManaged ||
			call.ConsumedByOperationID != "" {
			continue
		}
		if call.State != basesession.ToolCallStateResolved ||
			call.SelectedResultID == "" {
			return false
		}
	}
	return true
}

func baseTurnContinueReason(turn basesession.Turn) string {
	switch {
	case turn.State.Terminal():
		return responseTerminalStr
	case turn.Controls.Paused:
		return "The response is paused."
	case turn.Controls.CancellationRequested:
		return responseCancellingStr
	case baseTurnHasPendingRecoveryReview(turn):
		return "Recovery review must be resolved before continuation."
	case turn.ActiveModelOperationID != "":
		return "A model operation is still active."
	default:
		for _, call := range turn.ToolCalls {
			if call.Required && !call.ProviderManaged &&
				call.ConsumedByOperationID == "" &&
				(call.State != basesession.ToolCallStateResolved ||
					call.SelectedResultID == "") {
				return "Required Tool results are not settled."
			}
		}
		return ""
	}
}

func baseToolMutationAvailable(
	turn basesession.Turn,
	call basesession.ToolCall,
) (mutable bool, mutationReason string) {
	switch {
	case turn.State.Terminal():
		return false, responseTerminalStr
	case turn.Controls.CancellationRequested:
		return false, responseCancellingStr
	case baseTurnHasPendingRecoveryReview(turn):
		return false, "Recovery review must be resolved before changing Tool calls."
	case turn.ActiveModelOperationID != "":
		return false, "A model operation is still active."
	case call.ProviderManaged:
		return false, "This Tool is managed by the provider."
	case !call.Required:
		return false, "This Tool is not a model continuation Tool."
	case call.ConsumedByOperationID != "":
		return false, "The selected Tool result was already consumed."
	case baseTurnLatestBatchOperationID(turn) != "" &&
		call.OriginOperationID != baseTurnLatestBatchOperationID(turn):
		return false, "The Tool does not belong to the current Tool batch."
	}

	switch call.State {
	case basesession.ToolCallStateEvaluationQueued,
		basesession.ToolCallStateEvaluating,
		basesession.ToolCallStateExecutionQueued,
		basesession.ToolCallStateWaiting,
		basesession.ToolCallStateRunning:
		return false, "The Tool is active and cannot be changed manually."
	default:
		return true, ""
	}
}

func baseToolRetryAvailable(
	turn basesession.Turn,
	call basesession.ToolCall,
) bool {
	if turn.State.Terminal() ||
		turn.Controls.CancellationRequested ||
		turn.ActiveModelOperationID != "" ||
		call.ProviderManaged ||
		!call.Required ||
		call.ConsumedByOperationID != "" {
		return false
	}
	if latest := baseTurnLatestBatchOperationID(turn); latest != "" &&
		call.OriginOperationID != latest {
		return false
	}

	switch call.State {
	case basesession.ToolCallStateFailed,
		basesession.ToolCallStateBlocked,
		basesession.ToolCallStateUncertain:
		return true
	case basesession.ToolCallStateResolved:
		for _, result := range call.Results {
			if result.ID == call.SelectedResultID {
				return result.Kind != basesession.ToolResultKindSuccess
			}
		}
	default:
	}
	return false
}

func baseToolRetryReason(
	turn basesession.Turn,
	call basesession.ToolCall,
) string {
	if available, reason := baseToolMutationAvailable(turn, call); !available &&
		!baseToolRetryAvailable(turn, call) {
		return reason
	}
	if !baseToolRetryAvailable(turn, call) {
		return "The Tool is not in a retryable state."
	}
	return ""
}

func baseWaitActionReason(
	turn basesession.Turn,
	wait basesession.Wait,
) string {
	if turn.State.Terminal() {
		return responseTerminalStr
	}
	if turn.Controls.CancellationRequested {
		return responseCancellingStr
	}
	if wait.Status != basesession.WaitStatusPending {
		return "The request is not waiting for a response."
	}
	return ""
}

func baseTurnHasPendingRecoveryReview(turn basesession.Turn) bool {
	for _, wait := range turn.Waits {
		if wait.Kind != basesession.WaitKindRecovery {
			continue
		}
		if wait.Status == basesession.WaitStatusPending ||
			wait.Status == basesession.WaitStatusResolving {
			return true
		}
	}
	return false
}

func baseTurnLatestBatchOperationID(turn basesession.Turn) basesession.ModelOperationID {
	for _, v := range slices.Backward(turn.ModelOperations) {
		operationID := v.ID
		for _, call := range turn.ToolCalls {
			if call.OriginOperationID == operationID {
				return operationID
			}
		}
	}
	return ""
}
