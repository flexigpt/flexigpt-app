package basesession

import (
	"context"
	"errors"
	"fmt"
)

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
		previous.Duplicate = true
		return &previous, nil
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
	sessionRevision := sessionValue.Revision
	r.mu.Unlock()

	initial, preparationErr := r.prepareExplicitInitialModelOperation(
		ctx,
		command.SessionID,
		turnID,
		operationID,
		command.Defaults,
		command.CapturedInvocation,
		input,
	)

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
	if sessionValue.Revision != sessionRevision {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			Message:         "session changed while external turn input was prepared; retry admission",
		})
		r.mu.Unlock()
		return &receipt, nil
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
	r.mu.Unlock()
	r.flushEffects(ctx, effects)
	return &receipt, nil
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
		ID:                 initial.TurnID,
		SessionID:          sessionValue.ID,
		Owner:              owner,
		Scope:              scope,
		Policy:             policy,
		Revision:           1,
		State:              TurnStateQueued,
		CreatedAt:          now,
		UpdatedAt:          now,
		Driver:             driver.InitialState(),
		Defaults:           initial.Defaults,
		CapturedInvocation: initial.CapturedInvocation,
		Transcript:         append(input.History, initial.Current),
		SkillState: SkillSessionState{
			Generation: 1,
			Enabled:    initial.Prepared.EffectiveSkills,
			Active:     initial.Prepared.ActiveSkills,
		},
		Limits: normalizedLimits,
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
		&initial.Prepared,
		false,
		effects,
	)
	if err != nil {
		*sessionValue = previousSession
		*effects = previousEffects
		delete(r.turnToSession, initial.TurnID)
		return CommandReceipt{}, err
	}

	effects.work = append(effects.work, work)
	r.checkpointLocked(effects, RuntimeEventTurnAccepted, sessionValue, turn)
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
