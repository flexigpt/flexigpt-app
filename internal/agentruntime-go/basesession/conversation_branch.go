package basesession

import "time"

// discardConversationBranchTurnsLocked removes durable Turn state that belongs
// to the branch starting at the edited message. It cancels private execution
// contexts first. Late model, tool, and wait callbacks then find no Turn and
// cannot restore discarded state.
func (r *Runtime) discardConversationBranchTurnsLocked(
	sessionValue *Session,
	discardedMessages map[MessageID]struct{},
	discardedAfter time.Time,
	preserve TurnID,
	effects *runtimeEffects,
) {
	if r == nil || sessionValue == nil || effects == nil {
		return
	}

	discardedTurns := make(map[TurnID]struct{})
	kept := make([]Turn, 0, len(sessionValue.Turns))
	for index := range sessionValue.Turns {
		turn := sessionValue.Turns[index]
		if turn.ID == preserve ||
			!turnBelongsToDiscardedConversationBranch(
				turn,
				discardedMessages,
				discardedAfter,
			) {
			kept = append(kept, turn)
			continue
		}

		discardedTurns[turn.ID] = struct{}{}
		r.discardTurnRuntimeStateLocked(&turn, effects)
		delete(r.turnToSession, turn.ID)
	}
	sessionValue.Turns = kept

	r.discardBaseBranchCommandRecordsLocked(
		sessionValue,
		discardedTurns,
		discardedMessages,
	)
}

func conversationMessageIDSet(
	messages []ConversationMessage,
) map[MessageID]struct{} {
	output := make(map[MessageID]struct{}, len(messages))
	for _, message := range messages {
		if message.ID != "" {
			output[message.ID] = struct{}{}
		}
	}
	return output
}

func turnBelongsToDiscardedConversationBranch(
	turn Turn,
	discardedMessages map[MessageID]struct{},
	discardedAfter time.Time,
) bool {
	for _, operation := range turn.ModelOperations {
		if _, found := discardedMessages[operation.Current.ID]; found {
			return true
		}
	}
	if _, found := discardedMessages[turn.Continuation.MessageID]; found {
		return true
	}
	for _, message := range turn.Transcript {
		if _, found := discardedMessages[message.ID]; found {
			return true
		}
	}

	if !discardedAfter.IsZero() &&
		!turn.CreatedAt.Before(discardedAfter) {
		return true
	}

	// A foreground Turn that is still active belongs to the current branch.
	// An edit replaces that branch even when an incomplete runtime record has
	// not yet attached its current message identity.
	return !turn.State.Terminal() && !turnUsesIsolatedTranscript(&turn)
}

func (r *Runtime) discardTurnRuntimeStateLocked(
	turn *Turn,
	effects *runtimeEffects,
) {
	if r == nil || turn == nil || effects == nil {
		return
	}

	r.cancelOutstandingWaitsLocked(
		turn,
		"conversation branch was discarded by an edited user message",
	)

	for _, operation := range turn.ModelOperations {
		delete(r.streamCheckpointAt, operation.ID)
	}
	for key, cancel := range r.cancels {
		if !isTurnDispatchCancelKey(key, turn.ID) {
			continue
		}
		delete(r.cancels, key)
		effects.cancels = append(effects.cancels, cancel)
	}
	if turn.SkillState.ID != "" {
		effects.work = append(effects.work, runtimeWork{
			Kind:      workCloseSkill,
			SessionID: turn.SessionID,
			TurnID:    turn.ID,
			SkillID:   turn.SkillState.ID,
		})
	}
}

func (r *Runtime) discardBaseBranchCommandRecordsLocked(
	sessionValue *Session,
	discardedTurns map[TurnID]struct{},
	discardedMessages map[MessageID]struct{},
) {
	if r == nil || sessionValue == nil {
		return
	}

	keepRecord := func(record CommandRecord) bool {
		if _, found := discardedTurns[record.Receipt.TurnID]; found {
			return false
		}
		for _, messageID := range record.Receipt.MessageIDs {
			if _, found := discardedMessages[messageID]; found {
				return false
			}
		}
		return true
	}

	commands := make([]CommandRecord, 0, len(sessionValue.Commands))
	for _, record := range sessionValue.Commands {
		if keepRecord(record) {
			commands = append(commands, record)
		}
	}
	sessionValue.Commands = commands

	for id, record := range r.commandRecords {
		if record.Receipt.SessionID != sessionValue.ID ||
			keepRecord(record) {
			continue
		}
		delete(r.commandRecords, id)
		if pending := r.pendingCommandCommits[sessionValue.ID]; pending != nil {
			delete(pending, id)
		}
	}
	if pending := r.pendingCommandCommits[sessionValue.ID]; len(pending) == 0 {
		delete(r.pendingCommandCommits, sessionValue.ID)
	}
}
