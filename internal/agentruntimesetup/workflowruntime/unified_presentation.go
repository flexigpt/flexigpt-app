package workflowruntime

import (
	"sort"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

const (
	responseCancellingStr = "The response is cancelling."
	responseTerminalStr   = "The response is terminal."
)

func buildUnifiedSessionPresentation(
	session workflowsessionRuntime.Session,
) UnifiedSessionPresentation {
	baseSnapshot := basesession.BuildSessionSnapshot(session.Session)
	workflow := workflowsessionRuntime.BuildWorkflowProjection(session)

	output := UnifiedSessionPresentation{
		AuthorityBoundary: workflowsessionRuntime.WorkflowActionAuthorityLocalOnly,
		Timeline:          []UnifiedTimelineItem{},
		Executions:        workflow.Presentations,
		Responses:         workflow.Responses,
		MessageOrigins:    workflow.MessageOrigins,
		Actions:           []workflowsessionRuntime.WorkflowActionDescriptor{},
		WaitRelations:     []UnifiedWaitRelation{},
	}

	for _, presentation := range workflow.Presentations {
		output.Actions = append(output.Actions, presentation.Actions...)
	}
	output.WaitRelations = workflowBaseWaitRelations(session)

	for _, turn := range baseSnapshot.Turns {
		output.Actions = append(
			output.Actions,
			baseTurnActionDescriptors(session.ID, session.Revision, turn)...,
		)
	}
	for index := range baseSnapshot.Session.Conversation.Messages {
		message := baseSnapshot.Session.Conversation.Messages[index]
		output.Timeline = append(output.Timeline, UnifiedTimelineItem{
			Kind:       "message",
			OccurredAt: message.CreatedAt.UnixMilli(),
			TieBreaker: "base:message:" + string(message.ID),
			Message:    &message,
		})
	}
	for index := range session.Timeline {
		activity := session.Timeline[index]
		output.Timeline = append(output.Timeline, UnifiedTimelineItem{
			Kind:       "activity",
			OccurredAt: activity.CreatedAt.UnixMilli(),
			TieBreaker: "workflow:activity:" + string(activity.ID),
			Activity:   &activity,
		})
	}

	sort.Slice(output.Timeline, func(left, right int) bool {
		if output.Timeline[left].OccurredAt != output.Timeline[right].OccurredAt {
			return output.Timeline[left].OccurredAt < output.Timeline[right].OccurredAt
		}
		return output.Timeline[left].TieBreaker < output.Timeline[right].TieBreaker
	})
	return output
}

func workflowBaseWaitRelations(
	session workflowsessionRuntime.Session,
) []UnifiedWaitRelation {
	output := make([]UnifiedWaitRelation, 0)
	for _, execution := range session.Executions {
		for _, item := range execution.WorkItems {
			if item.Input.BaseTurn == nil ||
				item.Input.BaseTurn.Reference == nil {
				continue
			}
			turnID := item.Input.BaseTurn.Reference.TurnID
			for _, turn := range session.Turns {
				if turn.ID != turnID {
					continue
				}
				for _, wait := range turn.Waits {
					output = append(output, UnifiedWaitRelation{
						BaseTurnID:  turnID,
						BaseWaitID:  wait.ID,
						ExecutionID: execution.ID,
						WorkItemID:  item.ID,
					})
				}
				break
			}
		}
	}
	return output
}

func baseTurnActionDescriptors(
	sessionID basesession.SessionID,
	sessionRevision basesession.Revision,
	turn basesession.Turn,
) []workflowsessionRuntime.WorkflowActionDescriptor {
	actions := make([]workflowsessionRuntime.WorkflowActionDescriptor, 0)
	terminal := turn.State.Terminal()
	turnAction := func(
		kind workflowsessionRuntime.WorkflowActionKind,
		available bool,
		reason string,
		consequence string,
	) {
		actions = append(actions, workflowsessionRuntime.WorkflowActionDescriptor{
			Kind:                 kind,
			Owner:                workflowsessionRuntime.WorkflowActionOwnerTurn,
			Authority:            workflowsessionRuntime.WorkflowActionAuthorityLocalOnly,
			Available:            available,
			DisabledReason:       reason,
			Consequence:          consequence,
			TurnID:               turn.ID,
			ExpectedBaseRevision: sessionRevision,
			ExpectedTurnRevision: turn.Revision,
		})
	}

	turnAction(
		workflowsessionRuntime.WorkflowActionPauseTurn,
		!terminal && !turn.Controls.CancellationRequested && !turn.Controls.Paused,
		baseTurnActionReason(turn, "The response is already paused."),
		"Pause the current response.",
	)
	turnAction(
		workflowsessionRuntime.WorkflowActionResumeTurn,
		!terminal && !turn.Controls.CancellationRequested && turn.Controls.Paused,
		baseTurnActionReason(turn, "The response is already active."),
		"Resume the current response.",
	)
	turnAction(
		workflowsessionRuntime.WorkflowActionCancelTurn,
		!terminal,
		baseTurnActionReason(turn, ""),
		"Cancel the current response.",
	)
	turnAction(
		workflowsessionRuntime.WorkflowActionContinueTurn,
		baseTurnCanContinue(turn),
		baseTurnContinueReason(turn),
		"Start the next model operation for this response.",
	)

	for _, call := range turn.ToolCalls {
		toolAction := func(
			kind workflowsessionRuntime.WorkflowActionKind,
			available bool,
			reason string,
			consequence string,
		) {
			actions = append(actions, workflowsessionRuntime.WorkflowActionDescriptor{
				Kind:                 kind,
				Owner:                workflowsessionRuntime.WorkflowActionOwnerToolCall,
				Authority:            workflowsessionRuntime.WorkflowActionAuthorityLocalOnly,
				Available:            available,
				DisabledReason:       reason,
				Consequence:          consequence,
				TurnID:               turn.ID,
				ToolCallID:           call.ID,
				ExpectedBaseRevision: sessionRevision,
				ExpectedTurnRevision: turn.Revision,
			})
		}

		manual := !terminal &&
			!turn.Controls.CancellationRequested &&
			!call.ProviderManaged &&
			call.Required &&
			(call.State == basesession.ToolCallStatePending ||
				call.State == basesession.ToolCallStateReady)
		reason := baseToolActionReason(turn, call)
		toolAction(
			workflowsessionRuntime.WorkflowActionExecuteToolCall,
			manual,
			reason,
			"Execute the selected model-requested Tool.",
		)
		toolAction(
			workflowsessionRuntime.WorkflowActionRetryToolCall,
			!terminal && basesessionToolRetryable(call),
			baseToolRetryReason(turn, call),
			"Retry an eligible model-requested Tool.",
		)
		toolAction(
			workflowsessionRuntime.WorkflowActionSkipToolCall,
			manual,
			reason,
			"Record a skipped result for this Tool.",
		)
		toolAction(
			workflowsessionRuntime.WorkflowActionCompleteToolAsError,
			manual,
			reason,
			"Record an error result for this Tool.",
		)
	}

	for _, wait := range turn.Waits {
		actions = append(actions, workflowsessionRuntime.WorkflowActionDescriptor{
			Kind:                 workflowsessionRuntime.WorkflowActionResolveWait,
			Owner:                workflowsessionRuntime.WorkflowActionOwnerWait,
			Authority:            workflowsessionRuntime.WorkflowActionAuthorityLocalOnly,
			Available:            !terminal && wait.Status == basesession.WaitStatusPending,
			DisabledReason:       baseWaitActionReason(turn, wait),
			Consequence:          "Submit one allowed response for this request.",
			InputSchema:          wait.InputSchema.Clone(),
			TurnID:               turn.ID,
			WaitID:               wait.ID,
			ExpectedBaseRevision: sessionRevision,
			ExpectedTurnRevision: turn.Revision,
		})
	}
	_ = sessionID
	return actions
}

func baseTurnActionReason(turn basesession.Turn, current string) string {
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
		turn.ActiveModelOperationID != "" {
		return false
	}
	for _, call := range turn.ToolCalls {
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

func basesessionToolRetryable(call basesession.ToolCall) bool {
	if call.ProviderManaged || !call.Required ||
		call.ConsumedByOperationID != "" {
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

func baseToolActionReason(
	turn basesession.Turn,
	call basesession.ToolCall,
) string {
	switch {
	case turn.State.Terminal():
		return responseTerminalStr
	case turn.Controls.CancellationRequested:
		return responseCancellingStr
	case call.ProviderManaged:
		return "This Tool is managed by the provider."
	case !call.Required:
		return "This Tool is not a model continuation Tool."
	case call.State != basesession.ToolCallStatePending &&
		call.State != basesession.ToolCallStateReady:
		return "The Tool is not ready for manual execution."
	default:
		return ""
	}
}

func baseToolRetryReason(
	turn basesession.Turn,
	call basesession.ToolCall,
) string {
	if reason := baseToolActionReason(turn, call); reason != "" &&
		!basesessionToolRetryable(call) {
		return reason
	}
	if !basesessionToolRetryable(call) {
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
	if wait.Status != basesession.WaitStatusPending {
		return "The request is not waiting for a response."
	}
	return ""
}
