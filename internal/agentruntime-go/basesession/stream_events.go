package basesession

import "context"

// queueModelStreamEventLocked publishes each provider delta immediately. It
// does not change a Session revision, create a checkpoint, or invoke the full
// effects pipeline for each provider chunk.
func (r *Runtime) queueModelStreamEventLocked(
	session *Session,
	turn *Turn,
	operationID ModelOperationID,
	text string,
	thinking bool,
	byteOffset uint64,
) {
	if r == nil || r.closed || session == nil || turn == nil || text == "" {
		return
	}

	operation := findModelOperation(turn, operationID)
	if operation == nil ||
		(operation.State != ModelOperationStatePreparing &&
			operation.State != ModelOperationStateRunning) ||
		turn.Controls.CancellationRequested {

		return
	}

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		session,
		turn,
		"",
		RuntimeEventModelOutputAppended,

		operationID,
		"",
		"",
		"",
		ModelOutputAppendedEventData{
			Thinking:   thinking,
			Text:       text,
			ByteOffset: byteOffset,
		},
	)
	if len(effects.events) == 0 {
		return
	}
	event := effects.events[0]

	r.launchEffect(func() {
		r.publishEvent(context.Background(), event)
	})
}
