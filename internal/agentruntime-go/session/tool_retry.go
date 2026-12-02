package session

import "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"

func toolRetryEligibility(call ToolCall) basesession.ToolRetryEligibility {
	state := basesession.ToolRetryState(call.State)
	if call.State == ToolCallStateResolved {
		state = basesession.ToolRetryStateCompleted
	}

	active := false
	switch call.State {
	case ToolCallStateEvaluationQueued,
		ToolCallStateEvaluating,
		ToolCallStateExecutionQueued,
		ToolCallStateWaiting,
		ToolCallStateRunning:
		active = true
	default:
	}

	result := selectedToolResult(call)
	return basesession.ToolRetryEligibility{
		State:           state,
		Active:          active,
		Consumed:        call.ConsumedByOperationID != "",
		HasOutput:       result != nil,
		OutputSucceeded: result != nil && result.Kind == ToolResultKindSuccess,
	}
}
