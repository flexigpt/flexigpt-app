package basesession

import (
	"context"
	"errors"
)

// ForgetSession removes a Session from the live BaseSession runtime after a
// different canonical-runtime path has already committed its full tombstone.
// It intentionally does not write another checkpoint or tombstone.
func (r *Runtime) ForgetSession(
	ctx context.Context,
	id SessionID,
) error {
	if r == nil {
		return ErrRuntimeClosed
	}
	if id == "" {
		return errors.New("base session id is required")
	}
	if ctx == nil {
		ctx = context.Background()
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return ErrRuntimeClosed
	}
	if _, retired := r.retiredSessionIDs[id]; retired {
		r.mu.Unlock()
		return nil
	}

	sessionValue := r.sessions[id]
	if sessionValue == nil {
		if r.retiredSessionIDs == nil {
			r.retiredSessionIDs = make(map[SessionID]struct{})
		}
		r.retiredSessionIDs[id] = struct{}{}
		r.mu.Unlock()
		return nil
	}

	effects := runtimeEffects{}
	r.recordSessionEventLocked(
		&effects,
		sessionValue,
		"",
		RuntimeEventSessionDeleted,
		nil,
	)

	for index := range sessionValue.Turns {
		turn := &sessionValue.Turns[index]
		r.cancelUndispatchedLocked(turn)
		r.cancelOutstandingWaitsLocked(
			turn,
			"session was deleted by the canonical workflow runtime",
		)

		if skillID := turn.SkillState.ID; skillID != "" {
			turn.SkillState.ID = ""
			effects.work = append(effects.work, runtimeWork{
				Kind:      workCloseSkill,
				SessionID: sessionValue.ID,
				TurnID:    turn.ID,
				SkillID:   skillID,
			})
		}

		for _, operation := range turn.ModelOperations {
			delete(r.streamCheckpointAt, operation.ID)
		}
		for key, cancel := range r.cancels {
			if isTurnDispatchCancelKey(key, turn.ID) {
				effects.cancels = append(effects.cancels, cancel)
				delete(r.cancels, key)
			}
		}
		delete(r.turnToSession, turn.ID)
	}

	delete(r.sessions, id)
	if r.retiredSessionIDs == nil {
		r.retiredSessionIDs = make(map[SessionID]struct{})
	}
	r.retiredSessionIDs[id] = struct{}{}
	r.mu.Unlock()

	r.flushEffects(ctx, effects)
	return nil
}
