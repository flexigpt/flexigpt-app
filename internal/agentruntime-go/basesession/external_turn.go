package basesession

import (
	"context"
	"errors"
	"fmt"
)

// populateExternalTurnRetryLocked derives a new external Turn admission from
// one authoritative prior Base Turn. WorkflowSession retains only the source
// Turn identity between attempts. BaseSession retains ownership of transcript
// selection, foreground reuse semantics, defaults, limits, and captured
// invocation facts.
func (r *Runtime) populateExternalTurnRetryLocked(
	sessionValue *Session,
	command *StartExternalTurnCommand,
) error {
	if sessionValue == nil {
		return ErrSessionNotFound
	}
	if command == nil {
		return errors.New("external turn retry command is unavailable")
	}

	source := findTurn(sessionValue, command.RetrySourceTurnID)
	if source == nil {
		return ErrTurnNotFound
	}
	if len(source.ModelOperations) == 0 {
		return errors.New("retry source turn has no model operation")
	}

	initial := source.ModelOperations[0]
	if initial.Current.ID == "" {
		return errors.New("retry source turn has no initial current message")
	}

	command.Owner = source.Owner
	command.Scope = source.Scope
	command.Policy = source.Policy
	command.Defaults = source.Defaults
	limits := source.Limits
	command.Limits = &limits
	command.CapturedInvocation = initial.CapturedInvocation
	command.CurrentContext = nil
	command.Conversation = nil
	command.CurrentMessageID = ""
	command.ReuseConversationInput = false
	command.Input = ExternalTurnInput{}

	if source.Scope.Isolated {
		history, historyErr := retryHistoryFromTranscript(
			source,
			initial.Current.ID,
		)
		if historyErr != nil {
			return historyErr
		}
		command.Input = ExternalTurnInput{
			History: history,
			Current: cloneConversationMessage(initial.Current),
		}
		return nil
	}

	boundary := ConversationBoundaryForSession(*sessionValue)
	command.Conversation = &boundary
	command.CurrentMessageID = initial.Current.ID
	command.ReuseConversationInput = true
	return nil
}

// retryHistoryFromTranscript reconstructs the initial isolated interaction
// from its authoritative transcript. Terminal ModelOperation.History values
// are compacted before persistence and are not a second transcript source.
func retryHistoryFromTranscript(
	turn *Turn,
	currentID MessageID,
) ([]ConversationMessage, error) {
	if turn == nil || currentID == "" {
		return nil, errors.New("retry source turn has no initial current message")
	}

	for index := range turn.Transcript {
		if turn.Transcript[index].ID != currentID {
			continue
		}
		return cloneConversationMessages(turn.Transcript[:index]), nil
	}
	return nil, errors.New(
		"retry source turn transcript has no initial current message",
	)
}

// StartExternalTurn admits one coherent interaction owned by another runtime.
// Its transcript is isolated from normal Session conversation history.
func (r *Runtime) StartExternalTurn(
	ctx context.Context,
	command StartExternalTurnCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(
		command.Meta,
		command,
	)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue := r.sessions[command.SessionID]
	if sessionValue == nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedSessionRevisionMessage(
		sessionValue,
		command.Meta.ExpectedSessionRevision,
	); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if command.RetrySourceTurnID != "" {
		if retryErr := r.populateExternalTurnRetryLocked(
			sessionValue,
			&command,
		); retryErr != nil {
			receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
				CommandID:       command.Meta.ID,
				SessionID:       command.SessionID,
				TurnID:          command.TurnID,
				SessionRevision: sessionValue.Revision,
				Message:         retryErr.Error(),
			})
			r.mu.Unlock()
			return &receipt, nil
		}
	}

	owner := normalizedTurnOwner(command.Owner)
	policy := normalizedTurnPolicy(command.Policy)
	if owner.Category == TurnOwnerCategoryNormal {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			Message:         "external turns require an external owner",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if err := validateTurnAdmission(owner, command.Scope, policy); err != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			Message:         err.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	turnID := command.TurnID
	if turnID == "" {
		turnID = TurnID(r.newID())
	}
	if _, exists := r.turnToSession[turnID]; exists {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			Message:         "turn already exists",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if active := activeExternalTurn(sessionValue, owner, command.Scope); active != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          active.ID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    active.Revision,
			Message:         "an active turn already owns this external interaction scope",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	input := command.Input
	conversationRevision := sessionValue.Conversation.Revision
	rejectInput := func(cause error) (*CommandReceipt, error) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			Message:         cause.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if command.Scope.Isolated {
		if command.Conversation != nil {
			return rejectInput(errors.New(
				"isolated turn cannot consume a foreground conversation boundary",
			))
		}
	} else if command.Conversation != nil {
		if err := requireConversationBoundary(sessionValue, *command.Conversation); err != nil {
			return rejectInput(err)
		}
		currentMessageID := command.Conversation.MessageID
		if command.CurrentMessageID != "" {
			currentMessageID = command.CurrentMessageID
		}
		current, found := conversationMessageByID(
			sessionValue.Conversation.Messages,
			currentMessageID,
		)
		if !found || current.Role != MessageRoleUser {
			return rejectInput(errors.New(
				"foreground turn requires an admitted user message",
			))
		}
		if current.InputOwner == nil ||
			normalizedTurnOwner(*current.InputOwner) != owner ||
			(current.ModelOperationID != "" &&
				!command.ReuseConversationInput) {
			return rejectInput(errors.New(
				"foreground input is already consumed or belongs to another owner",
			))
		}
		input.Current = cloneConversationMessage(current)
		input.History = selectHistory(
			sessionValue.Conversation.Messages,
			current.ID,
			command.Defaults.History,
		)
	} else if command.ReuseConversationInput {
		return rejectInput(errors.New(
			"reused conversation input requires a foreground conversation boundary",
		))
	} else {
		if input.Current.Role != MessageRoleUser ||
			!conversationMessageHasInput(input.Current) {
			return rejectInput(errors.New(
				"foreground turn requires explicit user interaction input",
			))
		}
		if conversationMessageIndex(
			sessionValue.Conversation.Messages,
			input.Current.ID,
		) >= 0 {
			input.Current.ID = MessageID("external-input:" + string(turnID))
		}
		input.Current.InputOwner = &owner
	}
	if len(command.CurrentContext) != 0 {
		input.Current.InjectedContext = append(
			input.Current.InjectedContext,
			command.CurrentContext...,
		)
	}
	if err := ValidateConversationMessage(input.Current); err != nil {
		return rejectInput(err)
	}
	now := r.now()
	for index := range input.History {
		if input.History[index].ID == "" {
			input.History[index].ID = MessageID(r.newID())
		}
		if input.History[index].CreatedAt.IsZero() {
			input.History[index].CreatedAt = now
		}
	}
	if input.Current.ID == "" {
		input.Current.ID = MessageID(r.newID())
	}
	if input.Current.CreatedAt.IsZero() {
		input.Current.CreatedAt = now
	}
	if input.Current.Status == "" {
		input.Current.Status = string(MessageStatusAccepted)
	}

	operationID := ModelOperationID(r.newID())
	r.mu.Unlock()

	// External Turn input, history, defaults, owner, and scope are explicit.
	// Unrelated Base Session mutations do not change these admitted facts.
	initial, preparationErr := r.prepareExplicitInitialModelOperation(
		ctx,
		command.SessionID,
		turnID,
		operationID,
		command.Defaults,
		command.CapturedInvocation,
		input,
	)
	if preparationErr == nil {
		initial.ReusesConversationInput = command.ReuseConversationInput
	}

	r.mu.Lock()
	if r.closed {
		delete(r.commandReservations, command.Meta.ID)
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	sessionValue = r.sessions[command.SessionID]
	if sessionValue == nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    turnID,
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if _, exists := r.turnToSession[turnID]; exists {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			Message:         "turn already exists",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if active := activeExternalTurn(sessionValue, owner, command.Scope); active != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          active.ID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    active.Revision,
			Message:         "an active turn already owns this external interaction scope",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if !command.Scope.Isolated &&
		sessionValue.Conversation.Revision != conversationRevision {
		return rejectInput(errors.New(
			"foreground conversation changed while turn admission was prepared",
		))
	}
	if preparationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:          command.Meta.ID,
			SessionID:          command.SessionID,
			TurnID:             turnID,
			SessionRevision:    sessionValue.Revision,
			Message:            preparationErr.Error(),
			PreparationFailure: preparationFailureDetails(preparationErr),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	effects := runtimeEffects{}
	receipt, startErr := r.startExternalTurnLocked(
		sessionValue,
		command.Meta.ID,
		initial,
		input,
		owner,
		command.Scope,
		policy,
		command.Limits,
		&effects,
	)
	if startErr != nil {
		rejected := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			Message:         startErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(rejected)
	}

	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(
		&effects,
		RuntimeEventTurnAccepted,
		sessionValue,
		findTurn(sessionValue, receipt.TurnID),
	)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) startExternalTurnLocked(
	sessionValue *Session,
	commandID CommandID,
	initial initialModelOperation,
	input ExternalTurnInput,
	owner TurnOwner,
	scope InteractionScope,
	policy TurnExecutionPolicy,
	limits *TurnLimits,
	effects *runtimeEffects,
) (CommandReceipt, error) {
	if sessionValue == nil {
		return CommandReceipt{}, ErrSessionNotFound
	}
	if len(input.History) == 0 && input.Current.ID == "" {
		return CommandReceipt{}, errors.New("external turn has no current interaction input")
	}
	if _, exists := r.turnToSession[initial.TurnID]; exists {
		return CommandReceipt{}, fmt.Errorf("turn %q already exists", initial.TurnID)
	}

	normalizedLimits, err := normalizeTurnLimits(limits)
	if err != nil {
		return CommandReceipt{}, err
	}
	driver := r.drivers[executionDriverKind(policy)]
	if driver == nil {
		return CommandReceipt{}, errors.New("turn execution driver is unavailable")
	}

	previousSession := CloneSession(*sessionValue)
	previousEffects := *effects
	now := r.now()
	turnValue := Turn{
		ID:        initial.TurnID,
		SessionID: sessionValue.ID,
		Owner:     owner,
		Scope:     scope,
		Policy:    policy,
		Revision:  1,
		State:     TurnStateQueued,
		CreatedAt: now,
		UpdatedAt: now,
		Driver:    driver.InitialState(),
		Defaults:  initial.Defaults,
		SkillState: SkillSessionState{
			Generation: 1,
			Enabled:    initial.Prepared.EffectiveSkills,
			Active:     initial.Prepared.ActiveSkills,
		},
		Limits: normalizedLimits,
	}
	if scope.Isolated {
		turnValue.Transcript = make(
			[]ConversationMessage,
			0,
			len(input.History)+1,
		)
		turnValue.Transcript = append(turnValue.Transcript, input.History...)
		turnValue.Transcript = append(turnValue.Transcript, initial.Current)
	} else {
		index := conversationMessageIndex(
			sessionValue.Conversation.Messages,
			initial.Current.ID,
		)
		if index >= 0 {
			current := &sessionValue.Conversation.Messages[index]
			if current.ModelOperationID != "" &&
				!initial.ReusesConversationInput {
				return CommandReceipt{}, errors.New("foreground input is already consumed")
			}
			if !initial.ReusesConversationInput {
				*current = initial.Current
				sessionValue.Conversation.Revision++
			}
		} else {
			if initial.ReusesConversationInput {
				return CommandReceipt{}, errors.New(
					"reused foreground input is unavailable from the conversation",
				)
			}
			appendTurnConversationMessage(sessionValue, nil, initial.Current)
		}
	}
	sessionValue.Turns = append(sessionValue.Turns, turnValue)
	turn := &sessionValue.Turns[len(sessionValue.Turns)-1]
	r.turnToSession[turn.ID] = sessionValue.ID
	r.touchSessionLocked(sessionValue)

	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		commandID,
		RuntimeEventTurnAccepted,
		"",
		"",
		"",
		"",
		TurnStateChangedEventData{State: TurnStateQueued},
	)
	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		commandID,
		RuntimeEventTurnStateChanged,
		"",
		"",
		"",
		"",
		TurnStateChangedEventData{State: TurnStateRunning},
	)

	work, err := r.startModelOperationLocked(
		sessionValue,
		turn,
		commandID,
		initial.OperationID,
		initial.Current.ID,
		&initial.History,
		nil,
		initial.CapturedInvocation,
		&initial.Prepared,
		false,
		initial.ReusesConversationInput,
		effects,
	)
	if err != nil {
		*sessionValue = previousSession
		*effects = previousEffects
		delete(r.turnToSession, initial.TurnID)
		return CommandReceipt{}, err
	}

	effects.work = append(effects.work, work)
	return CommandReceipt{
		CommandID:       commandID,
		Accepted:        true,
		SessionID:       sessionValue.ID,
		TurnID:          turn.ID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		OperationIDs:    []ModelOperationID{work.OperationID},
	}, nil
}
