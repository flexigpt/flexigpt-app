package basesession

import "time"

// ConversationReplacementMessageID identifies the old truncation target.
// Message identities before that target are unchanged by replacement.
func ConversationReplacementMessageID(before, after Session) MessageID {
	if after.Conversation.Epoch <= before.Conversation.Epoch {
		return ""
	}
	for index, message := range before.Conversation.Messages {
		if index >= len(after.Conversation.Messages) ||
			after.Conversation.Messages[index].ID != message.ID {
			return message.ID
		}
		if after.Conversation.Messages[index].ModelOperationID !=
			message.ModelOperationID ||
			after.Conversation.Messages[index].Text != message.Text {
			return message.ID
		}
	}
	return ""
}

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
		if turn.ID != preserve {
			for operationIndex, operation := range turn.ModelOperations {
				if _, discard := discardedMessages[operation.Current.ID]; !discard {
					continue
				}
				if operationIndex > 0 {
					r.discardTurnRuntimeStateLocked(&turn, effects)
					turn = conversationTurnPrefix(turn, operationIndex)
					kept = append(kept, turn)
					goto nextTurn
				}
				break
			}
		}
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
	nextTurn:
	}
	sessionValue.Turns = kept

	r.discardBaseBranchCommandRecordsLocked(
		sessionValue,
		discardedTurns,
		discardedMessages,
	)
}

func conversationTurnPrefix(turn Turn, operationCount int) Turn {
	turn.ModelOperations = turn.ModelOperations[:operationCount]
	operations := make(map[ModelOperationID]struct{}, operationCount)
	for _, operation := range turn.ModelOperations {
		operations[operation.ID] = struct{}{}
	}

	calls := make([]ToolCall, 0, len(turn.ToolCalls))
	attempts := 0
	for _, call := range turn.ToolCalls {
		if _, keep := operations[call.OriginOperationID]; !keep {
			continue
		}
		if _, keep := operations[call.ConsumedByOperationID]; !keep {
			call.ConsumedByOperationID = ""
		}
		call.Authorization = nil
		call.WaitID = ""
		attempts += len(call.Attempts)
		calls = append(calls, call)
	}
	turn.ToolCalls = calls

	waits := make([]Wait, 0, len(turn.Waits))
	for _, wait := range turn.Waits {
		if _, keep := operations[wait.OperationID]; keep &&
			wait.Status != WaitStatusPending &&
			wait.Status != WaitStatusResolving {
			waits = append(waits, wait)
		}
	}
	turn.Waits = waits

	apps := make([]AppInstance, 0, len(turn.Apps))
	for _, app := range turn.Apps {
		if _, keep := operations[app.OriginOperationID]; keep {
			apps = append(apps, app)
		}
	}
	turn.Apps = apps

	latest := turn.ModelOperations[operationCount-1]
	turn.Defaults = latest.Defaults
	turn.SkillState = SkillSessionState{
		Generation: 1,
		Enabled:    latest.Preparation.EffectiveSkills,
		Active:     latest.Preparation.ActiveSkills,
	}
	turn.Controls = AutomationControls{}
	turn.Continuation = Continuation{}
	turn.RequestedToolCallIDs = nil
	turn.ContinuationRequested = false
	turn.ActiveModelOperationID = ""
	turn.Usage = TurnUsage{
		ModelOperations: operationCount,
		ToolAttempts:    attempts,
	}
	turn.State = TurnStateCompleted
	turn.Outcome = &TurnOutcome{Kind: TurnOutcomeCompleted}
	return turn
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
	if turnUsesIsolatedTranscript(&turn) {
		for _, operation := range turn.ModelOperations {
			for _, message := range operation.History {
				if _, found := discardedMessages[message.ID]; found {
					return true
				}
			}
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

	// Exact current-message identities take precedence over timestamps.
	if len(turn.ModelOperations) != 0 {
		return false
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
		r.dropModelStreamEventsLocked(
			turn.SessionID,
			turn.ID,
			operation.ID,
		)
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

	operations := make(map[ModelOperationID]struct{})
	for _, turn := range sessionValue.Turns {
		for _, operation := range turn.ModelOperations {
			operations[operation.ID] = struct{}{}
		}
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
		for _, operationID := range record.Receipt.OperationIDs {
			if _, retained := operations[operationID]; !retained {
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
