package basesession

import (
	"context"
	"time"
)

const streamEventFlushInterval = 100 * time.Millisecond

type modelStreamEventKey struct {
	sessionID   SessionID
	turnID      TurnID
	operationID ModelOperationID
	thinking    bool
}

type pendingModelStreamEvent struct {
	key        modelStreamEventKey
	text       string
	byteOffset uint64
}

// queueModelStreamEventLocked aggregates provider deltas in memory. It does
// not change a Session revision, create a checkpoint, or invoke the full
// effects pipeline for each provider chunk.
func (r *Runtime) queueModelStreamEventLocked(
	session *Session,
	turn *Turn,
	operationID ModelOperationID,
	text string,
	thinking bool,
	byteOffset uint64,
) {
	if r == nil || session == nil || turn == nil || text == "" {
		return
	}
	if r.streamEvents == nil {
		r.streamEvents = make(
			map[modelStreamEventKey]pendingModelStreamEvent,
		)
	}

	key := modelStreamEventKey{
		sessionID:   session.ID,
		turnID:      turn.ID,
		operationID: operationID,
		thinking:    thinking,
	}
	pending, found := r.streamEvents[key]
	if found {
		pending.text += text
		r.streamEvents[key] = pending
		return
	}

	r.streamEvents[key] = pendingModelStreamEvent{
		key:        key,
		text:       text,
		byteOffset: byteOffset,
	}

	lifecycle := r.lifecycleCtx
	r.launchEffect(func() {
		timer := time.NewTimer(streamEventFlushInterval)
		defer timer.Stop()

		select {
		case <-lifecycle.Done():
			return
		case <-timer.C:
		}

		r.flushModelStreamEvent(key)
	})
}

// flushModelStreamEvent publishes one aggregated live update. The complete
// output remains in the active operation and is durably checkpointed only by
// normal terminal or other concrete command boundaries.
func (r *Runtime) flushModelStreamEvent(
	key modelStreamEventKey,
) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	pending, found := r.streamEvents[key]
	if !found {
		r.mu.Unlock()
		return
	}
	delete(r.streamEvents, key)

	session, turn, err := r.sessionAndTurnLocked(
		key.sessionID,
		key.turnID,
	)
	if err != nil {
		r.mu.Unlock()
		return
	}
	operation := findModelOperation(turn, key.operationID)
	if operation == nil ||
		(operation.State != ModelOperationStatePreparing &&
			operation.State != ModelOperationStateRunning) ||
		turn.Controls.CancellationRequested {
		r.mu.Unlock()
		return
	}

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		session,
		turn,
		"",
		RuntimeEventModelOutputAppended,
		key.operationID,
		"",
		"",
		"",
		ModelOutputAppendedEventData{
			Thinking:   key.thinking,
			Text:       pending.text,
			ByteOffset: pending.byteOffset,
		},
	)
	event := effects.events[0]
	r.mu.Unlock()

	r.publishEvent(context.Background(), event)
}

func (r *Runtime) dropModelStreamEventsLocked(
	sessionID SessionID,
	turnID TurnID,
	operationID ModelOperationID,
) {
	if r == nil || len(r.streamEvents) == 0 {
		return
	}
	for key := range r.streamEvents {
		if key.sessionID != sessionID ||
			key.turnID != turnID ||
			key.operationID != operationID {
			continue
		}
		delete(r.streamEvents, key)
	}
}
