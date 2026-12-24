package basesession

import "github.com/flexigpt/flexigpt-app/internal/jsonutil"

// AutomationControlAvailability is the authoritative availability projection
// for one automatic response behavior. It contains no provider or executor
// state and is safe to project through WorkflowSession.
type AutomationControlAvailability struct {
	Held      bool                `json:"held"`
	Scope     AutomationHoldScope `json:"scope,omitempty"`
	CanHold   bool                `json:"canHold"`
	CanResume bool                `json:"canResume"`
}

// AutomationAvailability is the current response-level automation contract.
// Tools controls automatic local Tool dispatch. Continuation controls automatic
// follow-up model work after the current response batch settles.
type AutomationAvailability struct {
	Tools        AutomationControlAvailability `json:"tools"`
	Continuation AutomationControlAvailability `json:"continuation"`
}

// Available reports whether at least one automation command can change the
// current response state.
func (v AutomationAvailability) Available() bool {
	return v.Tools.CanHold ||
		v.Tools.CanResume ||
		v.Continuation.CanHold ||
		v.Continuation.CanResume
}

// AutomationAvailabilityForTurn computes command availability from durable
// Base Turn facts. Callers must not infer availability from TurnState alone.
func AutomationAvailabilityForTurn(turn Turn) AutomationAvailability {
	target := automationHoldTargetOperationID(turn)
	toolsMayRun := automaticToolsMayRun(turn, target)
	continuationMayRun := automaticContinuationMayRun(turn, target)

	return AutomationAvailability{
		Tools: automationControlAvailability(
			turn.Controls.AutomaticTools,
			target,
			toolsMayRun,
		),
		Continuation: automationControlAvailability(
			turn.Controls.AutomaticContinuation,
			target,
			continuationMayRun,
		),
	}
}

func automationHoldTargetOperationID(turn Turn) ModelOperationID {
	if turn.ActiveModelOperationID != "" {
		return turn.ActiveModelOperationID
	}
	return latestBatchOperationID(&turn)
}

func automationControlAvailability(
	hold AutomationHold,
	target ModelOperationID,
	mayRun bool,
) AutomationControlAvailability {
	held := hold.Enabled &&
		mayRun &&
		automationHoldApplies(hold, target)

	output := AutomationControlAvailability{
		Held:      held,
		CanHold:   mayRun && !held,
		CanResume: held,
	}
	if held {
		output.Scope = presentedAutomationHoldScope(hold)
	}
	return output
}

func presentedAutomationHoldScope(
	hold AutomationHold,
) AutomationHoldScope {
	if hold.Scope == "" {
		// Records written before scope became explicit had one-batch
		// semantics. Preserve that meaning while stale records are retired.
		return AutomationHoldOneBatch
	}
	return hold.Scope
}

func automationControlTargetIsLive(
	turn Turn,
	operationID ModelOperationID,
) bool {
	if turn.State.Terminal() ||
		turn.Controls.CancellationRequested ||
		operationID == "" {
		return false
	}
	return findModelOperation(&turn, operationID) != nil
}

func automaticToolsMayRun(
	turn Turn,
	operationID ModelOperationID,
) bool {
	if !automationControlTargetIsLive(turn, operationID) {
		return false
	}
	if turn.ActiveModelOperationID == operationID {
		// A running or queued model operation can still produce automatic
		// local Tool work. A hold remains meaningful until it settles.
		return true
	}

	for _, call := range turn.ToolCalls {
		if call.OriginOperationID != operationID ||
			!call.Required ||
			call.ProviderManaged ||
			!call.Automatic {
			continue
		}
		switch call.State {
		case ToolCallStatePending,
			ToolCallStateEvaluationQueued,
			ToolCallStateReady,
			ToolCallStateExecutionQueued,
			ToolCallStateWaiting:
			return true
		default:
		}
	}
	return false
}

func automaticContinuationMayRun(
	turn Turn,
	operationID ModelOperationID,
) bool {
	if !automationControlTargetIsLive(turn, operationID) ||
		turn.Driver.Kind != SequentialChatDriverKind ||
		turn.ContinuationRequested {
		return false
	}
	if turn.ActiveModelOperationID == operationID {
		// The current model operation can still finish with an automatic Tool
		// batch that permits automatic follow-up.
		return true
	}

	var state sequentialChatDriverState
	if len(turn.Driver.Data) == 0 ||
		jsonutil.DecodeCanonicalInto(turn.Driver.Data, &state) != nil ||
		state.BatchOperationID != operationID ||
		state.BatchConsumed {
		return false
	}

	view := buildDriverView(&turn)
	return allAutomaticAndSuccessful(
		localBatchCalls(view.ToolCalls, operationID),
	)
}

// expireOneBatchAutomationHolds removes a one-batch hold only after no
// automatic work in its target batch can still be held or resumed. This keeps
// Resume meaningful while a held automatic Tool or follow-up is pending.
func expireOneBatchAutomationHolds(turn *Turn) bool {
	if turn == nil {
		return false
	}

	target := automationHoldTargetOperationID(*turn)
	toolsMayRun := automaticToolsMayRun(*turn, target)
	continuationMayRun := automaticContinuationMayRun(*turn, target)
	changed := false

	if oneBatchAutomationHoldExpired(
		*turn,
		turn.Controls.AutomaticTools,
		target,
		toolsMayRun,
	) {
		turn.Controls.AutomaticTools = AutomationHold{}
		changed = true
	}
	if oneBatchAutomationHoldExpired(
		*turn,
		turn.Controls.AutomaticContinuation,
		target,
		continuationMayRun,
	) {
		turn.Controls.AutomaticContinuation = AutomationHold{}
		changed = true
	}
	return changed
}

func oneBatchAutomationHoldExpired(
	turn Turn,
	hold AutomationHold,
	target ModelOperationID,
	mayRun bool,
) bool {
	if !hold.Enabled ||
		presentedAutomationHoldScope(hold) != AutomationHoldOneBatch {
		return false
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		return true
	}
	if hold.TargetOperationID == "" ||
		target == "" ||
		!automationHoldApplies(hold, target) {
		return true
	}
	return !mayRun
}

func automationHoldCommandAvailabilityMessage(
	command SetAutomationHoldCommand,
	availability AutomationAvailability,
) string {
	if command.Enabled {
		switch {
		case command.Tools && !availability.Tools.CanHold:
			return "automatic Tool execution cannot be held in the current response state"
		case command.Continuation && !availability.Continuation.CanHold:
			return "automatic follow-up cannot be held in the current response state"
		}
		return ""
	}

	switch {
	case command.Tools && !availability.Tools.CanResume:
		return "automatic Tool execution is not currently held"
	case command.Continuation && !availability.Continuation.CanResume:
		return "automatic follow-up is not currently held"
	default:
		return ""
	}
}
