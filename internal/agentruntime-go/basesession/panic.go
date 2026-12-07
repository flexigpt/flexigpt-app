package basesession

import (
	"context"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
)

func (r *Runtime) launchWork(ctx context.Context, work runtimeWork) {
	r.launchEffectWithFailure(
		"basesession "+string(work.Kind),
		func(failure backgroundutil.PanicFailureError) {
			r.handleWorkPanic(ctx, work, failure)
		},
		func() {
			r.dispatchWork(ctx, work)
		},
	)
}

func (r *Runtime) handleWorkPanic(
	ctx context.Context,
	work runtimeWork,
	failure backgroundutil.PanicFailureError,
) {
	r.reportDiagnostic(ctx, RuntimeDiagnostic{
		SessionID: work.SessionID,
		TurnID:    work.TurnID,
		Operation: failure.Operation,
		Message:   "background execution panicked",
		Cause:     failure.Error(),
		At:        time.Now().UTC(),
	})

	switch work.Kind {
	case workModel:
		r.finishModelExecution(
			ctx,
			work,
			ModelExecutionResult{
				Error: &OperationError{
					Code:    backgroundutil.PanicFailureCode,
					Message: failure.Error(),
				},
			},
			failure,
		)
	case workToolEvaluate, workToolExecute:
		r.finishPanickedToolWork(ctx, work, failure)
	case workResolveWait, workExpireWait:
		r.finishPanickedWaitWork(ctx, work, failure)
	case workCloseSkill:
	default:
	}
}

func (r *Runtime) finishPanickedToolWork(
	ctx context.Context,
	work runtimeWork,
	failure backgroundutil.PanicFailureError,
) {
	r.mu.Lock()

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	call := findToolCall(turn, work.ToolCallID)
	if call == nil {
		r.mu.Unlock()
		return
	}

	switch call.State {
	case ToolCallStateEvaluationQueued,
		ToolCallStateEvaluating,
		ToolCallStateExecutionQueued,
		ToolCallStateRunning:
	default:
		r.mu.Unlock()
		return
	}

	effects := runtimeEffects{}
	releaseDispatchCancel(r.cancels, toolEvaluationCancelKey(turn.ID, call.ID), &effects)

	for index := range call.Attempts {
		attempt := &call.Attempts[index]
		if attempt.State != ToolAttemptStateRunning {
			continue
		}
		attempt.State = ToolAttemptStateUncertain
		attempt.Uncertain = true
		attempt.Error = failure.Error()
		attempt.FinishedAt = r.now()
		releaseDispatchCancel(r.cancels, toolExecutionCancelKey(turn.ID, attempt.ID), &effects)
	}

	if call.WaitID != "" {
		r.invalidatePanickedWaitLocked(sessionValue, turn, call.WaitID, failure.Error(), &effects)
	}

	call.State = ToolCallStateFailed
	call.LastFailure = failure.Error()
	call.Authorization = nil
	call.WaitID = ""
	removeRequestedCall(turn, call.ID)
	r.touchTurnLocked(sessionValue, turn)

	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventToolCallFailed,
		call.OriginOperationID,
		call.ID,
		"",
		"",
		ToolCallFailedEventData{Error: failure.Error()},
	)

	r.markTurnTerminalLocked(sessionValue, turn, "", panicTurnOutcome(turn, failure), &effects)
	r.checkpointLocked(&effects, RuntimeEventToolCallFailed, sessionValue, turn)

	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
}

func (r *Runtime) finishPanickedWaitWork(
	ctx context.Context,
	work runtimeWork,
	failure backgroundutil.PanicFailureError,
) {
	r.mu.Lock()

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	wait := findWait(turn, work.WaitID)
	if wait == nil || (wait.Status != WaitStatusPending && wait.Status != WaitStatusResolving) {
		r.mu.Unlock()
		return
	}

	effects := runtimeEffects{}
	releaseDispatchCancel(r.cancels, waitResolutionCancelKey(turn.ID, wait.ID), &effects)
	r.invalidatePanickedWaitLocked(sessionValue, turn, wait.ID, failure.Error(), &effects)

	if call := findToolCall(turn, wait.ToolCallID); call != nil {
		call.State = ToolCallStateFailed
		call.LastFailure = failure.Error()
		call.Authorization = nil
		call.WaitID = ""
		removeRequestedCall(turn, call.ID)

		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventToolCallFailed,
			call.OriginOperationID,
			call.ID,
			"",
			wait.ID,
			ToolCallFailedEventData{Error: failure.Error()},
		)
	}

	r.touchTurnLocked(sessionValue, turn)
	r.markTurnTerminalLocked(sessionValue, turn, "", panicTurnOutcome(turn, failure), &effects)
	r.checkpointLocked(&effects, RuntimeEventWaitResolved, sessionValue, turn)

	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
}

func (r *Runtime) invalidatePanickedWaitLocked(
	sessionValue *Session,
	turn *Turn,
	waitID WaitID,
	message string,
	effects *runtimeEffects,
) {
	wait := findWait(turn, waitID)
	if wait == nil {
		return
	}
	switch wait.Status {
	case WaitStatusPending, WaitStatusResolving:
	default:
		return
	}
	wait.Status = WaitStatusInvalid
	wait.Error = message
	wait.UpdatedAt = r.now()
	r.clearWaitReferenceLocked(wait.ID)

	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		"",
		RuntimeEventWaitResolved,
		wait.OperationID,
		wait.ToolCallID,
		"",
		wait.ID,
		wait,
	)
}

func panicTurnOutcome(turn *Turn, failure backgroundutil.PanicFailureError) TurnOutcome {
	kind := TurnOutcomeFailed
	if turn.Controls.CancellationRequested {
		kind = TurnOutcomeCancelled
	}
	return TurnOutcome{
		Kind:    kind,
		Code:    backgroundutil.PanicFailureCode,
		Message: failure.Error(),
	}
}

func releaseDispatchCancel(
	cancels map[string]context.CancelFunc,
	key string,
	effects *runtimeEffects,
) {
	cancel, found := cancels[key]
	if !found {
		return
	}
	delete(cancels, key)
	effects.cancels = append(effects.cancels, cancel)
}
