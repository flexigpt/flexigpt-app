package basesession

// snapshotConversationMessage strips provider replay data. Provider inputs
// can contain materialized attachment text or bytes and are not UI state.
func snapshotConversationMessage(value ConversationMessage) ConversationMessage {
	output := cloneConversationMessage(value)
	output.AttachmentReferences = nil
	output.ProtocolInputs = nil
	output.ProtocolOutputs = nil
	output.RuntimeMetadata = nil
	return output
}

func snapshotTurn(value Turn) Turn {
	output := CloneTurn(value)
	output.Continuation.AttachmentReferences = nil

	for index := range output.Transcript {
		output.Transcript[index] = snapshotConversationMessage(
			output.Transcript[index],
		)
	}
	for index := range output.ModelOperations {
		operation := &output.ModelOperations[index]
		for messageIndex := range operation.History {
			operation.History[messageIndex] = snapshotConversationMessage(
				operation.History[messageIndex],
			)
		}
		operation.Current = snapshotConversationMessage(operation.Current)

		operation.ProtocolOutputs = nil
		operation.DebugDetails = nil
		operation.RuntimeMetadata = nil
		operation.Preparation.RuntimeConfiguration = nil
		operation.Preparation.ProviderInputs = nil
		operation.Preparation.CurrentProviderInputs = nil
	}
	return output
}

func snapshotSession(value Session) Session {
	output := CloneSession(value)
	for index := range output.Conversation.Messages {
		output.Conversation.Messages[index] = snapshotConversationMessage(
			output.Conversation.Messages[index],
		)
	}
	for index := range output.Turns {
		output.Turns[index] = snapshotTurn(output.Turns[index])
	}
	return output
}

func BuildConversationProjection(value Session) ConversationProjection {
	cloned := snapshotSession(value)
	return ConversationProjection{
		SchemaVersion:   SchemaVersion,
		SessionID:       cloned.ID,
		SessionRevision: cloned.Revision,
		Title:           cloned.Title,
		CreatedAt:       cloned.CreatedAt,
		UpdatedAt:       cloned.UpdatedAt,
		Messages:        cloned.Conversation.Messages,
	}
}

func BuildSessionSnapshot(value Session) SessionSnapshot {
	cloned := snapshotSession(value)
	return SessionSnapshot{
		Session:  cloned,
		Turns:    cloned.Turns,
		Sequence: cloned.EventSequence,
	}
}

func BuildTurnSnapshot(value Session, turnID TurnID) (TurnSnapshot, error) {
	for index := range value.Turns {
		if value.Turns[index].ID == turnID {
			turn := snapshotTurn(value.Turns[index])
			return TurnSnapshot{
				SessionID:       value.ID,
				SessionRevision: value.Revision,
				Turn:            turn,
			}, nil
		}
	}
	return TurnSnapshot{}, ErrTurnNotFound
}

func BuildSessionListItem(value Session) SessionListItem {
	active := make([]TurnID, 0)
	for _, turn := range value.Turns {
		if !turn.State.Terminal() {
			active = append(active, turn.ID)
		}
	}
	return SessionListItem{
		ID:          value.ID,
		Revision:    value.Revision,
		Title:       value.Title,
		CreatedAt:   value.CreatedAt,
		UpdatedAt:   value.UpdatedAt,
		TurnCount:   len(value.Turns),
		ActiveTurns: active,
	}
}

func BuildTurnListItem(value Turn) TurnListItem {
	pendingWaitCount := 0
	for _, wait := range value.Waits {
		if wait.Status == WaitStatusPending ||
			wait.Status == WaitStatusResolving {
			pendingWaitCount++
		}
	}

	var outcome *TurnOutcome
	if value.Outcome != nil {
		copyValue := *value.Outcome
		outcome = &copyValue
	}

	return TurnListItem{
		ID:               value.ID,
		SessionID:        value.SessionID,
		Revision:         value.Revision,
		State:            value.State,
		CreatedAt:        value.CreatedAt,
		UpdatedAt:        value.UpdatedAt,
		PendingWaitCount: pendingWaitCount,
		Outcome:          outcome,
	}
}
