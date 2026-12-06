package basesession

import (
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	SequentialChatDriverKind    = "sequential-chat"
	SequentialChatDriverVersion = uint32(1)

	SingleModelDriverKind    = "single-model"
	SingleModelDriverVersion = uint32(1)
)

type sequentialChatDriverState struct {
	BatchOperationID ModelOperationID `json:"batchOperationID,omitempty"`
	BatchConsumed    bool             `json:"batchConsumed"`
}

type singleModelDriverState struct {
	BatchOperationID ModelOperationID `json:"batchOperationID,omitempty"`
}

type localToolBatchAction uint8

const (
	localToolBatchActionNone localToolBatchAction = iota
	localToolBatchActionRunning
	localToolBatchActionExecute
	localToolBatchActionWaiting
	localToolBatchActionResolved
)

type localToolBatchProgress struct {
	HasBatch                  bool
	Action                    localToolBatchAction
	ToolCall                  ToolCallID
	Automatic                 bool
	AllAutomaticAndSuccessful bool
}

type SequentialChatDriver struct{}

func NewSequentialChatDriver() *SequentialChatDriver {
	return &SequentialChatDriver{}
}

func (d *SequentialChatDriver) Kind() string {
	return SequentialChatDriverKind
}

func (d *SequentialChatDriver) Version() uint32 {
	return SequentialChatDriverVersion
}

func (d *SequentialChatDriver) InitialState() DriverState {
	return encodeDriverState(
		d.Kind(),
		d.Version(),
		sequentialChatDriverState{},
	)
}

func (d *SequentialChatDriver) Advance(
	state DriverState,
	event DriverEvent,
) (DriverTransition, error) {
	if state.Kind != "" && state.Kind != d.Kind() {
		return DriverTransition{}, fmt.Errorf(
			"sequential chat driver cannot advance state for driver %q",
			state.Kind,
		)
	}
	if state.Version != 0 && state.Version != d.Version() {
		return DriverTransition{}, fmt.Errorf(
			"sequential chat driver does not support state version %d",
			state.Version,
		)
	}

	current := sequentialChatDriverState{}
	if len(state.Data) != 0 {
		value, err := jsonutil.DecodeCanonicalValue[sequentialChatDriverState](state.Data)
		if err != nil {
			return DriverTransition{}, fmt.Errorf(
				"decode sequential chat driver state: %w",
				err,
			)
		}
		current = value
	}

	view := event.View
	if event.Kind == DriverEventModelFinished {
		current.BatchOperationID = event.OperationID
		current.BatchConsumed = false

		if !event.ModelUsable && !event.ModelHasToolCalls {
			outcome := TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    "model_response_unusable",
				Message: "the model operation ended without a usable response",
			}
			return DriverTransition{
				NextState: encodeDriverState(d.Kind(), d.Version(), current),
				Outcome:   &outcome,
			}, nil
		}
	}

	if view.TurnState.Terminal() ||
		view.TurnState == TurnStatePaused ||
		view.TurnState == TurnStateCancelling ||
		view.Controls.Paused ||
		view.Controls.CancellationRequested {
		return DriverTransition{
			NextState: encodeDriverState(d.Kind(), d.Version(), current),
		}, nil
	}

	if view.ActiveModelOperationID != "" {
		return DriverTransition{
			NextState: encodeDriverState(d.Kind(), d.Version(), current),
		}, nil
	}

	progress := inspectLocalToolBatch(
		view,
		current.BatchOperationID,
	)
	if transition, handled := localToolBatchTransition(
		encodeDriverState(d.Kind(), d.Version(), current),
		progress,
	); handled {
		return transition, nil
	}
	if !progress.HasBatch {
		if event.Kind == DriverEventModelFinished ||
			(event.Kind == DriverEventResumed &&
				view.ActiveModelOperationID == "") {
			outcome := TurnOutcome{Kind: TurnOutcomeCompleted}
			return DriverTransition{
				NextState: encodeDriverState(
					d.Kind(),
					d.Version(),
					current,
				),
				Outcome: &outcome,
			}, nil
		}
		return DriverTransition{
			NextState: encodeDriverState(d.Kind(), d.Version(), current),
		}, nil
	}

	if current.BatchConsumed {
		return DriverTransition{
			NextState: encodeDriverState(d.Kind(), d.Version(), current),
		}, nil
	}

	automaticContinuation := !view.ContinuationRequested &&
		progress.AllAutomaticAndSuccessful &&
		!automationHoldApplies(
			view.Controls.AutomaticContinuation,
			current.BatchOperationID,
		)
	if view.ContinuationRequested || automaticContinuation {
		current.BatchConsumed = true
		running := TurnStateRunning
		return DriverTransition{
			NextState: encodeDriverState(
				d.Kind(),
				d.Version(),
				current,
			),
			Operations: []OperationIntent{{
				Kind:      OperationIntentStartModel,
				Automatic: automaticContinuation,
			}},
			SetLifecycle: &running,
		}, nil
	}

	waiting := TurnStateWaiting
	return DriverTransition{
		NextState:    encodeDriverState(d.Kind(), d.Version(), current),
		SetLifecycle: &waiting,
	}, nil
}

type SingleModelDriver struct{}

func NewSingleModelDriver() *SingleModelDriver {
	return &SingleModelDriver{}
}

func (d *SingleModelDriver) Kind() string {
	return SingleModelDriverKind
}

func (d *SingleModelDriver) Version() uint32 {
	return SingleModelDriverVersion
}

func (d *SingleModelDriver) InitialState() DriverState {
	return encodeDriverState(
		d.Kind(),
		d.Version(),
		singleModelDriverState{},
	)
}

func (d *SingleModelDriver) Advance(
	state DriverState,
	event DriverEvent,
) (DriverTransition, error) {
	if state.Kind != "" && state.Kind != d.Kind() {
		return DriverTransition{}, fmt.Errorf(
			"single model driver cannot advance state for driver %q",
			state.Kind,
		)
	}
	if state.Version != 0 && state.Version != d.Version() {
		return DriverTransition{}, fmt.Errorf(
			"single model driver does not support state version %d",
			state.Version,
		)
	}

	current := singleModelDriverState{}
	if len(state.Data) != 0 {
		value, err := jsonutil.DecodeCanonicalValue[singleModelDriverState](state.Data)
		if err != nil {
			return DriverTransition{}, fmt.Errorf(
				"decode single model driver state: %w",
				err,
			)
		}
		current = value
	}
	if event.Kind == DriverEventModelFinished {
		current.BatchOperationID = event.OperationID
		if !event.ModelUsable && !event.ModelHasToolCalls {
			outcome := TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    "model_response_unusable",
				Message: "the model operation ended without a usable response",
			}
			return DriverTransition{
				NextState: encodeDriverState(d.Kind(), d.Version(), current),
				Outcome:   &outcome,
			}, nil
		}
	}

	view := event.View
	if view.TurnState.Terminal() ||
		view.TurnState == TurnStatePaused ||
		view.TurnState == TurnStateCancelling ||
		view.Controls.Paused ||
		view.Controls.CancellationRequested {
		return DriverTransition{
			NextState: encodeDriverState(d.Kind(), d.Version(), current),
		}, nil
	}
	if view.ActiveModelOperationID != "" {
		return DriverTransition{
			NextState: encodeDriverState(d.Kind(), d.Version(), current),
		}, nil
	}

	progress := inspectLocalToolBatch(
		view,
		current.BatchOperationID,
	)
	if transition, handled := localToolBatchTransition(
		encodeDriverState(d.Kind(), d.Version(), current),
		progress,
	); handled {
		return transition, nil
	}

	outcome := TurnOutcome{Kind: TurnOutcomeCompleted}
	return DriverTransition{
		NextState: encodeDriverState(d.Kind(), d.Version(), current),
		Outcome:   &outcome,
	}, nil
}

func inspectLocalToolBatch(
	view DriverView,
	operationID ModelOperationID,
) localToolBatchProgress {
	batch := localBatchCalls(view.ToolCalls, operationID)
	if len(batch) == 0 {
		return localToolBatchProgress{}
	}

	progress := localToolBatchProgress{HasBatch: true}
	if hasInFlight(batch) {
		progress.Action = localToolBatchActionRunning
		return progress
	}

	if callID := firstRequestedOutstandingID(
		view.RequestedCallIDs,
		batch,
	); callID != "" {
		progress.Action = localToolBatchActionExecute
		progress.ToolCall = callID
		return progress
	}

	if callID, automatic := firstPendingToolCall(batch); callID != "" {
		if automatic &&
			!automationHoldApplies(
				view.Controls.AutomaticTools,
				operationID,
			) {
			progress.Action = localToolBatchActionExecute
			progress.ToolCall = callID
			progress.Automatic = true
			return progress
		}
		progress.Action = localToolBatchActionWaiting
		return progress
	}

	if hasUnresolved(batch) {
		progress.Action = localToolBatchActionWaiting
		return progress
	}

	progress.Action = localToolBatchActionResolved
	progress.AllAutomaticAndSuccessful = allAutomaticAndSuccessful(batch)
	return progress
}

func localToolBatchTransition(
	nextState DriverState,
	progress localToolBatchProgress,
) (DriverTransition, bool) {
	switch progress.Action {
	case localToolBatchActionRunning:
		running := TurnStateRunning
		return DriverTransition{
			NextState:    nextState,
			SetLifecycle: &running,
		}, true

	case localToolBatchActionExecute:
		running := TurnStateRunning
		return DriverTransition{
			NextState: nextState,
			Operations: []OperationIntent{{
				Kind:       OperationIntentExecuteTool,
				ToolCallID: progress.ToolCall,
				Automatic:  progress.Automatic,
			}},
			SetLifecycle: &running,
		}, true

	case localToolBatchActionWaiting:
		waiting := TurnStateWaiting
		return DriverTransition{
			NextState:    nextState,
			SetLifecycle: &waiting,
		}, true

	default:
		return DriverTransition{}, false
	}
}

func localBatchCalls(
	calls []DriverToolCallView,
	operationID ModelOperationID,
) []DriverToolCallView {
	output := make([]DriverToolCallView, 0, len(calls))
	for _, call := range calls {
		if call.OriginOperationID != operationID ||
			!call.Required ||
			call.ProviderManaged {
			continue
		}
		output = append(output, call)
	}
	return output
}

func hasInFlight(calls []DriverToolCallView) bool {
	for _, call := range calls {
		switch call.State {
		case ToolCallStateEvaluationQueued,
			ToolCallStateExecutionQueued,
			ToolCallStateEvaluating,
			ToolCallStateRunning:
			return true
		default:
		}
	}
	return false
}

func firstRequestedOutstandingID(
	requested []ToolCallID,
	calls []DriverToolCallView,
) ToolCallID {
	for _, id := range requested {
		for _, call := range calls {
			if call.ID != id || call.State == ToolCallStateResolved {
				continue
			}
			if call.State == ToolCallStatePending ||
				call.State == ToolCallStateReady {
				return call.ID
			}
		}
	}
	return ""
}

func firstPendingToolCall(
	calls []DriverToolCallView,
) (ToolCallID, bool) {
	for _, call := range calls {
		if call.State != ToolCallStatePending &&
			call.State != ToolCallStateReady {
			continue
		}
		return call.ID, call.Automatic
	}
	return "", false
}

func hasUnresolved(calls []DriverToolCallView) bool {
	for _, call := range calls {
		if call.State == ToolCallStateResolved ||
			call.State == ToolCallStateObserved {
			continue
		}
		return true
	}
	return false
}

func allAutomaticAndSuccessful(calls []DriverToolCallView) bool {
	if len(calls) == 0 {
		return false
	}
	for _, call := range calls {
		if !call.Automatic ||
			call.State != ToolCallStateResolved ||
			call.SelectedResult == nil ||
			*call.SelectedResult != ToolResultKindSuccess {
			return false
		}
	}
	return true
}

func automationHoldApplies(
	hold AutomationHold,
	operationID ModelOperationID,
) bool {
	if !hold.Enabled {
		return false
	}
	if hold.Scope == AutomationHoldIndefinite {
		return true
	}
	return hold.TargetOperationID == "" ||
		hold.TargetOperationID == operationID
}
