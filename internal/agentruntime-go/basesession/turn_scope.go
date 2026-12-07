package basesession

import (
	"errors"
)

func normalTurnOwner() TurnOwner {
	return TurnOwner{Category: TurnOwnerCategoryNormal}
}

func normalizedTurnOwner(value TurnOwner) TurnOwner {
	if value.Category == "" {
		return normalTurnOwner()
	}
	return value
}

func normalizedTurnPolicy(value TurnExecutionPolicy) TurnExecutionPolicy {
	if value.Mode == "" {
		value.Mode = TurnExecutionModeAgent
	}
	return value
}

func validateTurnAdmission(
	owner TurnOwner,
	scope InteractionScope,
	policy TurnExecutionPolicy,
) error {
	owner = normalizedTurnOwner(owner)
	policy = normalizedTurnPolicy(policy)

	switch owner.Category {
	case TurnOwnerCategoryNormal:
		if owner.ID != "" {
			return errors.New("normal turn owner cannot have an external identity")
		}
		if scope.Isolated || scope.ID != "" {
			return errors.New("normal turn cannot have an isolated interaction scope")
		}
	default:
		if err := ValidateID("turn owner category", string(owner.Category)); err != nil {
			return err
		}
		if err := ValidateID("turn owner identity", owner.ID); err != nil {
			return err
		}
		if scope.Isolated {
			if err := ValidateID("interaction scope identity", scope.ID); err != nil {
				return err
			}
		} else if scope.ID != "" {
			return errors.New("foreground interaction scope cannot have an isolated scope identity")
		}
	}

	switch policy.Mode {
	case TurnExecutionModeAgent, TurnExecutionModeSingleModel:
		return nil
	default:
		return errors.New("turn execution policy is unsupported")
	}
}

func turnUsesIsolatedTranscript(turn *Turn) bool {
	return turn != nil && turn.Scope.Isolated
}

func turnConversationMessages(
	sessionValue *Session,
	turn *Turn,
) []ConversationMessage {
	if turnUsesIsolatedTranscript(turn) {
		return turn.Transcript
	}
	if sessionValue == nil {
		return nil
	}
	return sessionValue.Conversation.Messages
}

func mutableTurnConversationMessage(
	sessionValue *Session,
	turn *Turn,
	id MessageID,
) *ConversationMessage {
	if turnUsesIsolatedTranscript(turn) {
		for index := range turn.Transcript {
			if turn.Transcript[index].ID == id {
				return &turn.Transcript[index]
			}
		}
		return nil
	}
	if sessionValue == nil {
		return nil
	}
	for index := range sessionValue.Conversation.Messages {
		if sessionValue.Conversation.Messages[index].ID == id {
			return &sessionValue.Conversation.Messages[index]
		}
	}
	return nil
}

func setTurnConversationOperation(
	sessionValue *Session,
	turn *Turn,
	id MessageID,
	operationID ModelOperationID,
) bool {
	message := mutableTurnConversationMessage(sessionValue, turn, id)
	if message == nil {
		return false
	}
	message.ModelOperationID = operationID
	if !turnUsesIsolatedTranscript(turn) {
		sessionValue.Conversation.Revision++
	}
	return true
}

func appendTurnConversationMessage(
	sessionValue *Session,
	turn *Turn,
	message ConversationMessage,
) {
	if turnUsesIsolatedTranscript(turn) {
		turn.Transcript = append(turn.Transcript, message)
		return
	}
	sessionValue.Conversation.Messages = append(
		sessionValue.Conversation.Messages,
		message,
	)
	sessionValue.Conversation.Revision++
}

func activeConversationTurn(sessionValue *Session) *Turn {
	if sessionValue == nil {
		return nil
	}
	for index := range sessionValue.Turns {
		turn := &sessionValue.Turns[index]
		if turn.State.Terminal() ||
			turnUsesIsolatedTranscript(turn) {
			continue
		}
		return turn
	}
	return nil
}

func activeExternalTurn(
	sessionValue *Session,
	owner TurnOwner,
	scope InteractionScope,
) *Turn {
	if sessionValue == nil {
		return nil
	}
	owner = normalizedTurnOwner(owner)
	if !scope.Isolated {
		return activeConversationTurn(sessionValue)
	}
	for index := range sessionValue.Turns {
		turn := &sessionValue.Turns[index]
		if turn.State.Terminal() ||
			normalizedTurnOwner(turn.Owner) != owner ||
			turn.Scope != scope {
			continue
		}
		return turn
	}
	return nil
}

func executionDriverKind(policy TurnExecutionPolicy) string {
	switch normalizedTurnPolicy(policy).Mode {
	case TurnExecutionModeSingleModel:
		return SingleModelDriverKind
	default:
		return SequentialChatDriverKind
	}
}
