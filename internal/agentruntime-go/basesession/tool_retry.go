package basesession

import "errors"

type ToolRetryState string

const (
	ToolRetryStateFailed    ToolRetryState = "failed"
	ToolRetryStateBlocked   ToolRetryState = "blocked"
	ToolRetryStateUncertain ToolRetryState = "uncertain"
	ToolRetryStateCompleted ToolRetryState = "completed"
)

var (
	ErrToolRetryActive = errors.New(
		"tool work is active and cannot be retried",
	)
	ErrToolRetryConsumed = errors.New(
		"the tool result was already consumed by a later model operation",
	)
	ErrToolRetrySuccessful = errors.New(
		"successful tool results cannot be retried",
	)
	ErrToolRetryState = errors.New(
		"tool work is not in a retryable lifecycle state",
	)
)

// ToolRetryEligibility contains lifecycle facts only. Effect classification,
// idempotency, MCP authorization, and target admission are not retry gates.
type ToolRetryEligibility struct {
	State           ToolRetryState
	Active          bool
	Consumed        bool
	HasOutput       bool
	OutputSucceeded bool
}

func (v ToolRetryEligibility) Validate() error {
	switch {
	case v.Active:
		return ErrToolRetryActive
	case v.Consumed:
		return ErrToolRetryConsumed
	}

	switch v.State {
	case ToolRetryStateFailed, ToolRetryStateBlocked, ToolRetryStateUncertain:
		return nil
	case ToolRetryStateCompleted:
		if v.HasOutput && !v.OutputSucceeded {
			return nil
		}
		return ErrToolRetrySuccessful
	default:
		return ErrToolRetryState
	}
}

func toolRetryEligibility(call ToolCall) ToolRetryEligibility {
	state := ToolRetryState(call.State)
	if call.State == ToolCallStateResolved {
		state = ToolRetryStateCompleted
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
	return ToolRetryEligibility{
		State:           state,
		Active:          active,
		Consumed:        call.ConsumedByOperationID != "",
		HasOutput:       result != nil,
		OutputSucceeded: result != nil && result.Kind == ToolResultKindSuccess,
	}
}
