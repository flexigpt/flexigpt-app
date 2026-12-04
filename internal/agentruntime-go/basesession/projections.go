package basesession

func BuildConversationProjection(value Session) ConversationProjection {
	cloned := CloneSession(value)
	turnIDs := make([]TurnID, len(cloned.Turns))
	for index := range cloned.Turns {
		turnIDs[index] = cloned.Turns[index].ID
	}
	return ConversationProjection{
		SchemaVersion:     SchemaVersion,
		SessionID:         cloned.ID,
		SessionRevision:   cloned.Revision,
		Title:             cloned.Title,
		CreatedAt:         cloned.CreatedAt,
		UpdatedAt:         cloned.UpdatedAt,
		Messages:          cloned.Conversation.Messages,
		AssociatedTurnIDs: turnIDs,
	}
}

func BuildSessionSnapshot(value Session) SessionSnapshot {
	cloned := CloneSession(value)
	return SessionSnapshot{
		Session:  cloned,
		Turns:    cloned.Turns,
		Sequence: cloned.EventSequence,
	}
}

func BuildTurnSnapshot(value Session, turnID TurnID) (TurnSnapshot, error) {
	for index := range value.Turns {
		if value.Turns[index].ID == turnID {
			return TurnSnapshot{
				SessionID:       value.ID,
				SessionRevision: value.Revision,
				Turn:            CloneTurn(value.Turns[index]),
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
