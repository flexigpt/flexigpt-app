package basesession

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	toolCallNotFound               = "tool call was not found"
	maximumCommandFingerprintBytes = 128 << 20
)

func (r *Runtime) CreateSession(
	ctx context.Context,
	command CreateSessionCommand,
) (*CommandReceipt, error) {
	command.Owner = NormalizeSessionOwner(command.Owner)

	if command.Initialization != nil {
		if err := command.Initialization.Validate(); err != nil {
			return nil, err
		}
	}
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionID := command.SessionID
	if sessionID == "" {
		sessionID = SessionID(r.newID())
	}
	if _, retired := r.retiredSessionIDs[sessionID]; retired {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: sessionID,
			Message:   "session ID was previously deleted and cannot be reused",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if _, exists := r.sessions[sessionID]; exists {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: sessionID,
			Message:   "session already exists",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	r.mu.Unlock()

	preparedDefaults, preparationErr := r.prepareConfiguration(ctx, sessionID, command.Defaults)

	r.mu.Lock()
	if r.closed {
		delete(r.commandReservations, command.Meta.ID)
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}
	if _, retired := r.retiredSessionIDs[sessionID]; retired {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: sessionID,
			Message:   "session ID was previously deleted and cannot be reused",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if _, exists := r.sessions[sessionID]; exists {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: sessionID,
			Message:   "session already exists",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if preparationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: sessionID,
			Message:   preparationErr.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	now := r.now()
	sessionValue := &Session{
		ID:             sessionID,
		Revision:       1,
		Title:          strings.TrimSpace(command.Title),
		Owner:          command.Owner,
		CreatedAt:      now,
		UpdatedAt:      now,
		Defaults:       preparedDefaults,
		Initialization: command.Initialization,
	}
	r.sessions[sessionID] = sessionValue

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       sessionID,
		SessionRevision: sessionValue.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)

	effects := runtimeEffects{}
	r.recordSessionEventLocked(&effects, sessionValue, command.Meta.ID, RuntimeEventSessionCreated, sessionValue)
	r.checkpointLocked(&effects, RuntimeEventSessionCreated, sessionValue, nil)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) DeleteSession(
	ctx context.Context,
	command DeleteSessionCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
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
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if message := expectedSessionRevisionMessage(sessionValue, command.Meta.ExpectedSessionRevision); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if active := activeConversationTurn(sessionValue); active != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          active.ID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    active.Revision,
			Message:         "an active turn must be cancelled or completed before deleting its session",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	effects := runtimeEffects{}
	r.recordSessionEventLocked(&effects, sessionValue, command.Meta.ID, RuntimeEventSessionDeleted, nil)

	for index := range sessionValue.Turns {
		turn := &sessionValue.Turns[index]
		r.cancelOutstandingWaitsLocked(turn, "session was deleted")
		if skillID := turn.SkillState.ID; skillID != "" {
			turn.SkillState.ID = ""
			effects.work = append(effects.work, runtimeWork{
				Kind:      workCloseSkill,
				SessionID: sessionValue.ID,
				TurnID:    turn.ID,
				SkillID:   skillID,
			})
		}
		for key, cancel := range r.cancels {
			if isTurnDispatchCancelKey(key, turn.ID) {
				effects.cancels = append(effects.cancels, cancel)
				delete(r.cancels, key)
			}
		}
		delete(r.turnToSession, turn.ID)
	}

	deletedAt := r.now()
	delete(r.sessions, sessionValue.ID)
	if r.retiredSessionIDs == nil {
		r.retiredSessionIDs = make(map[SessionID]struct{})
	}
	r.retiredSessionIDs[sessionValue.ID] = struct{}{}
	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       sessionValue.ID,
		SessionRevision: sessionValue.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	effects.deletedSessions = append(effects.deletedSessions, SessionTombstone{
		SessionID: sessionValue.ID,
		DeletedAt: deletedAt,
		Commands:  r.commandRecordsForSessionLocked(sessionValue.ID),
	})
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) UpdateSessionConfiguration(
	ctx context.Context,
	command UpdateSessionConfigurationCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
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
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if message := expectedSessionRevisionMessage(sessionValue, command.Meta.ExpectedSessionRevision); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	defaults := command.Defaults
	sessionRevisionBeforePreparation := sessionValue.Revision
	r.mu.Unlock()

	preparedDefaults, preparationErr := r.prepareConfiguration(ctx, command.SessionID, defaults)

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
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if sessionValue.Revision != sessionRevisionBeforePreparation {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         "session changed while configuration was being prepared; retry update",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if preparationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:          command.Meta.ID,
			SessionID:          command.SessionID,
			SessionRevision:    sessionValue.Revision,
			Message:            preparationErr.Error(),
			PreparationFailure: preparationFailureDetails(preparationErr),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	sessionValue.Defaults = preparedDefaults
	r.touchSessionLocked(sessionValue)

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		SessionRevision: sessionValue.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)

	effects := runtimeEffects{}
	r.recordSessionEventLocked(
		&effects,
		sessionValue,
		command.Meta.ID,
		RuntimeEventSessionConfigurationChanged,
		sessionValue.Defaults,
	)
	r.checkpointLocked(&effects, RuntimeEventSessionConfigurationChanged, sessionValue, nil)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) RenameSession(
	ctx context.Context,
	command RenameSessionCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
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
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if message := expectedSessionRevisionMessage(sessionValue, command.Meta.ExpectedSessionRevision); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	title := strings.TrimSpace(command.Title)
	effects := runtimeEffects{}

	if sessionValue.Title != title {
		sessionValue.Title = title
		r.touchSessionLocked(sessionValue)
		r.recordSessionEventLocked(
			&effects,
			sessionValue,
			command.Meta.ID,
			RuntimeEventSessionRenamed,
			SessionRenamedEventData{Title: title},
		)
		r.checkpointLocked(&effects, RuntimeEventSessionRenamed, sessionValue, nil)
	}

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		SessionRevision: sessionValue.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) StartTurn(
	ctx context.Context,
	command StartTurnCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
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
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if message := expectedSessionRevisionMessage(sessionValue, command.Meta.ExpectedSessionRevision); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if active := activeConversationTurn(sessionValue); active != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          active.ID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    active.Revision,
			Message:         "an active turn already owns this session",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if !hasUserInput(command.Input) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         "turn input must contain text, attachments, or MCP App context",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	effectiveDefaults := jsonutil.CloneJSONInValue(sessionValue.Defaults)
	persistConfiguration := command.Defaults != nil
	if command.Defaults != nil {
		effectiveDefaults = *command.Defaults
	}

	plannedTurnID := command.TurnID
	if plannedTurnID == "" {
		plannedTurnID = TurnID(r.newID())
	}
	plannedOperationID := ModelOperationID(r.newID())
	plannedMessageID := MessageID(r.newID())
	plannedMessageCreatedAt := r.now()
	preparedInput := command.Input
	preparedInput.MessageID = plannedMessageID
	preparedInput.MessageCreatedAt = plannedMessageCreatedAt
	messagesBeforePreparation := cloneConversationMessages(sessionValue.Conversation.Messages)
	sessionRevisionBeforePreparation := sessionValue.Revision

	r.mu.Unlock()
	prepared, preparationErr := r.prepareSubmission(
		ctx,
		command.SessionID,
		effectiveDefaults,
		preparedInput,
		plannedOperationID,
		persistConfiguration,
	)
	var initial initialModelOperation
	if preparationErr == nil {
		initial, preparationErr = r.prepareInitialModelOperation(
			ctx,
			command.SessionID,
			plannedTurnID,
			plannedOperationID,
			plannedMessageID,
			prepared.Defaults,
			messagesBeforePreparation,
			prepared.Input,
			nil,
		)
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
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if sessionValue.Revision != sessionRevisionBeforePreparation {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         "session changed while submission was being prepared; retry submission",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if active := activeConversationTurn(sessionValue); active != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          active.ID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    active.Revision,
			Message:         "an active turn already owns this session",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if preparationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:          command.Meta.ID,
			SessionID:          command.SessionID,
			SessionRevision:    sessionValue.Revision,
			Message:            preparationErr.Error(),
			PreparationFailure: preparationFailureDetails(preparationErr),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	var turnDefaults *SessionConfiguration
	if prepared.PersistConfiguration {
		value := prepared.Defaults
		turnDefaults = &value
	}

	effects := runtimeEffects{}
	receipt, startErr := r.startTurnLocked(
		sessionValue,
		command.Meta.ID,
		initial,
		turnDefaults,
		command.Limits,
		"",
		&effects,
	)
	if startErr != nil {
		rejected := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         startErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(rejected)
	}

	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) UpdateContinuationInput(
	ctx context.Context,
	command UpdateContinuationInputCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "cannot update continuation input for a terminal or cancelling turn",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if command.ExpectedInputRevision != nil &&
		turn.Continuation.Revision != *command.ExpectedInputRevision {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message: fmt.Sprintf(
				"continuation input revision mismatch: expected %d, current %d",
				*command.ExpectedInputRevision,
				turn.Continuation.Revision,
			),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	effectiveDefaults := jsonutil.CloneJSONInValue(turn.Defaults)
	if command.Input.Defaults != nil {
		effectiveDefaults = jsonutil.CloneJSONInValue(*command.Input.Defaults)
	}
	continuationRevisionBeforePreparation := turn.Continuation.Revision
	plannedMessageID := turn.Continuation.MessageID
	plannedMessageCreatedAt := turn.Continuation.MessageCreatedAt
	if plannedMessageID == "" {
		plannedMessageID = MessageID(r.newID())
		plannedMessageCreatedAt = r.now()
	}
	preparedInput := UserInput{
		MessageID:            plannedMessageID,
		MessageCreatedAt:     plannedMessageCreatedAt,
		Text:                 command.Input.Text,
		Attachments:          command.Input.Attachments,
		AttachmentReferences: command.Input.AttachmentReferences,
		AppContext:           command.Input.AppContext,
		Metadata:             command.Input.Metadata,
	}

	r.mu.Unlock()
	prepared, preparationErr := r.prepareSubmission(
		ctx,
		command.SessionID,
		effectiveDefaults,
		preparedInput,
		"",
		false,
	)
	r.mu.Lock()

	if r.closed {
		delete(r.commandReservations, command.Meta.ID)
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	sessionValue, turn, lookupErr = r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if turn.State.Terminal() ||
		turn.Controls.CancellationRequested ||
		turn.Continuation.Revision != continuationRevisionBeforePreparation {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn changed while continuation input was being prepared; retry update",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if preparationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         preparationErr.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	input := command.Input
	input.Text = prepared.Input.Text
	input.Attachments = prepared.Input.Attachments
	input.AttachmentReferences = prepared.Input.AttachmentReferences
	input.AppContext = prepared.Input.AppContext
	input.Metadata = prepared.Input.Metadata
	input.MessageID = prepared.Input.MessageID
	input.MessageCreatedAt = prepared.Input.MessageCreatedAt
	if command.Input.Defaults != nil {
		input.Defaults = &prepared.Defaults
	}
	input.Revision = turn.Continuation.Revision + 1
	input.ConsumedRevision = turn.Continuation.ConsumedRevision
	input.UpdatedAt = r.now()

	turn.Continuation = input
	r.touchTurnLocked(sessionValue, turn)

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventContinuationUpdated,
		"",
		"",
		"",
		"",
		ContinuationRevisionEventData{Revision: input.Revision},
	)
	r.checkpointLocked(&effects, RuntimeEventContinuationUpdated, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) ContinueTurn(
	ctx context.Context,
	command ContinueTurnCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.Controls.Paused {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn is paused",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.Controls.CancellationRequested || turn.State.Terminal() {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn cannot continue",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.ActiveModelOperationID != "" || hasInFlightToolCalls(turn) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "model or tool work is still in progress",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if !allRequiredCallsResolved(turn) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "required tool calls must be resolved before continuation",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	effects := runtimeEffects{}
	work, continuationErr := r.beginContinuationModelLocked(
		sessionValue,
		turn,
		command.Meta.ID,
		false,
		&effects,
	)
	if continuationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         continuationErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}

	effects.work = append(effects.work, work)
	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		OperationIDs:    []ModelOperationID{work.OperationID},
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventContinuationConsumed, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) ExecuteCalls(
	ctx context.Context,
	command ExecuteCallsCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.Controls.Paused ||
		turn.Controls.CancellationRequested ||
		turn.State.Terminal() ||
		turn.ActiveModelOperationID != "" ||
		hasPendingRecoveryReview(turn) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn is not dispatchable",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	callIDs := command.CallIDs
	if len(callIDs) == 0 {
		callIDs = unresolvedCallsForLatestOperation(turn)
	}
	callIDs = uniqueToolCallIDs(callIDs)

	if len(callIDs) == 0 {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "no unresolved tool calls are available",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	for _, callID := range callIDs {
		call := findToolCall(turn, callID)
		if call == nil {
			receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
				CommandID:       command.Meta.ID,
				SessionID:       command.SessionID,
				TurnID:          command.TurnID,
				SessionRevision: sessionValue.Revision,
				TurnRevision:    turn.Revision,
				Message:         fmt.Sprintf("tool call %q was not found", callID),
			})
			r.mu.Unlock()
			return &receipt, nil
		}
		if call.ProviderManaged || !call.Required {
			receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
				CommandID:       command.Meta.ID,
				SessionID:       command.SessionID,
				TurnID:          command.TurnID,
				SessionRevision: sessionValue.Revision,
				TurnRevision:    turn.Revision,
				Message:         fmt.Sprintf("tool call %q is provider-managed", callID),
			})
			r.mu.Unlock()
			return &receipt, nil
		}
		if message := toolMutationMessage(turn, call); message != "" {
			receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
				CommandID:       command.Meta.ID,
				SessionID:       command.SessionID,
				TurnID:          command.TurnID,
				SessionRevision: sessionValue.Revision,
				TurnRevision:    turn.Revision,
				Message:         message,
			})
			r.mu.Unlock()
			return &receipt, nil
		}
		if call.State != ToolCallStatePending && call.State != ToolCallStateReady {
			receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
				CommandID:       command.Meta.ID,
				SessionID:       command.SessionID,
				TurnID:          command.TurnID,
				SessionRevision: sessionValue.Revision,
				TurnRevision:    turn.Revision,
				Message:         fmt.Sprintf("tool call %q is not runnable; retry it before execution", callID),
			})
			r.mu.Unlock()
			return &receipt, nil
		}
	}

	turn.RequestedToolCallIDs = appendUniqueToolCallIDs(turn.RequestedToolCallIDs, callIDs)
	if command.Continue {
		turn.ContinuationRequested = true
	}
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventToolCallsExecutionRequested,
		"",
		"",
		"",
		"",
		ToolCallsExecutionRequestedEventData{
			CallIDs:  append([]ToolCallID(nil), callIDs...),
			Continue: command.Continue,
		},
	)
	r.advanceDriverLocked(
		sessionValue,
		turn,
		command.Meta.ID,
		DriverEvent{Kind: DriverEventExplicitExecution},
		&effects,
	)

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		ToolCallIDs:     callIDs,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventTurnStateChanged, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) RetryCall(
	ctx context.Context,
	command RetryCallCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	call := findToolCall(turn, command.CallID)
	if call == nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         toolCallNotFound,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if call.State == ToolCallStateRunning ||
		call.State == ToolCallStateEvaluating ||
		call.State == ToolCallStateWaiting {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "tool call is already active",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if call.ProviderManaged || !call.Required {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "provider-managed tool calls cannot be retried by the local runtime",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if message := retryToolMutationMessage(turn, call); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if retryErr := toolRetryEligibility(*call).Validate(); retryErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         retryErr.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	r.retireToolRetryRecoveryWaitsLocked(turn, call.ID)

	call.SelectedResultID = ""
	call.LastFailure = ""
	call.Authorization = nil
	call.WaitID = ""
	call.State = ToolCallStatePending
	turn.RequestedToolCallIDs = appendUniqueToolCallIDs(turn.RequestedToolCallIDs, []ToolCallID{call.ID})
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventToolCallRetried,
		"",
		call.ID,
		"",
		"",
		nil,
	)
	r.advanceDriverLocked(
		sessionValue,
		turn,
		command.Meta.ID,
		DriverEvent{
			Kind:       DriverEventExplicitExecution,
			ToolCallID: call.ID,
		},
		&effects,
	)

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		ToolCallIDs:     []ToolCallID{call.ID},
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventTurnStateChanged, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) SkipCall(
	ctx context.Context,
	command SkipCallCommand,
) (*CommandReceipt, error) {
	return r.completeCallWithResult(
		ctx,
		command.Meta,
		command.SessionID,
		command.TurnID,
		command.CallID,
		ToolResultKindSkipped,
		"The tool call was intentionally skipped by the user.",
	)
}

func (r *Runtime) CompleteCallAsError(
	ctx context.Context,
	command CompleteCallAsErrorCommand,
) (*CommandReceipt, error) {
	message := strings.TrimSpace(command.Error)
	if message == "" {
		message = "The tool call failed without a usable result."
	}
	return r.completeCallWithResult(
		ctx,
		command.Meta,
		command.SessionID,
		command.TurnID,
		command.CallID,
		ToolResultKindError,
		message,
	)
}

func (r *Runtime) ResolveWait(
	ctx context.Context,
	command ResolveWaitCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "terminal or cancelling turns cannot resolve waiting requests",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	wait := findWait(turn, command.WaitID)
	if wait == nil || wait.Status != WaitStatusPending {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "waiting request is not pending",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if !waitAllowsResolution(*wait, command.Resolution) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "wait resolution is not allowed for this waiting request",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	if wait.Kind == WaitKindRecovery {
		wait.Status = WaitStatusResolved
		wait.Error = ""
		wait.UpdatedAt = r.now()
		r.clearWaitReferenceLocked(wait.ID)

		effects := runtimeEffects{}
		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			command.Meta.ID,
			RuntimeEventWaitResolved,
			wait.OperationID,
			wait.ToolCallID,
			"",
			wait.ID,
			wait,
		)

		if command.Resolution == WaitResolutionCancel {
			r.markTurnTerminalLocked(
				sessionValue,
				turn,
				command.Meta.ID,
				TurnOutcome{
					Kind:    TurnOutcomeCancelled,
					Code:    "recovery_cancelled",
					Message: "the recovered turn was cancelled by the user",
				},
				&effects,
			)
		} else {
			work, resumed, resumeErr := r.resumeRecoveredModelLocked(
				sessionValue,
				turn,
				command.Meta.ID,
				&effects,
			)
			if resumeErr != nil {
				r.markTurnTerminalLocked(
					sessionValue,
					turn,
					command.Meta.ID,
					TurnOutcome{
						Kind:    TurnOutcomeFailed,
						Code:    "recovery_resume_failed",
						Message: resumeErr.Error(),
					},
					&effects,
				)
			} else if resumed {
				effects.work = append(effects.work, work)
			} else {
				turn.State = TurnStateWaiting
				r.touchTurnLocked(sessionValue, turn)
				r.recordTurnEventLocked(
					&effects,
					sessionValue,
					turn,
					command.Meta.ID,
					RuntimeEventTurnStateChanged,
					"",
					"",
					"",
					"",
					TurnStateChangedEventData{State: TurnStateWaiting},
				)
			}
		}

		receipt := CommandReceipt{
			CommandID:       command.Meta.ID,
			Accepted:        true,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			WaitIDs:         []WaitID{command.WaitID},
		}
		r.finishCommandLocked(command.Meta, fingerprint, receipt)
		r.checkpointLocked(&effects, RuntimeEventWaitResolved, sessionValue, turn)
		r.mu.Unlock()
		return &receipt, r.flushEffects(ctx, effects)
	}

	wait.Status = WaitStatusResolving
	wait.UpdatedAt = r.now()
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventWaitResolutionRequested,
		wait.OperationID,
		wait.ToolCallID,
		"",
		wait.ID,
		WaitResolutionRequestedEventData{Resolution: command.Resolution},
	)
	effects.work = append(effects.work, runtimeWork{
		Kind:       workResolveWait,
		SessionID:  command.SessionID,
		TurnID:     command.TurnID,
		WaitID:     command.WaitID,
		Resolution: command.Resolution,
		Input:      command.Input,
	})

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		WaitIDs:         []WaitID{command.WaitID},
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventWaitResolved, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) SetAutomationHold(
	ctx context.Context,
	command SetAutomationHoldCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "terminal or cancelling turns cannot change automation controls",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if !command.Tools && !command.Continuation {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "automation hold must target tools, continuation, or both",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	scope := command.Scope
	if scope == "" {
		scope = AutomationHoldOneBatch
	}
	if scope != AutomationHoldOneBatch && scope != AutomationHoldIndefinite {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "automation hold scope is unsupported",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	controlsBeforeExpiry := turn.Controls
	expireOneBatchAutomationHolds(turn)
	availability := AutomationAvailabilityForTurn(*turn)

	// Do not acknowledge a command that cannot change current response
	// behavior. The response projection exposes the same availability facts
	// so normal UI paths do not submit these rejected no-op commands.
	if message := automationHoldCommandAvailabilityMessage(
		command,
		availability,
	); message != "" {
		turn.Controls = controlsBeforeExpiry
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	target := automationHoldTargetOperationID(*turn)
	hold := AutomationHold{
		Enabled:           command.Enabled,
		Scope:             scope,
		TargetOperationID: target,
		SetByCommandID:    command.Meta.ID,
	}
	if !command.Enabled {
		hold = AutomationHold{}
	}
	if command.Tools {
		turn.Controls.AutomaticTools = hold
	}
	if command.Continuation {
		turn.Controls.AutomaticContinuation = hold
	}
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventAutomationChanged,
		target,
		"",
		"",
		"",
		turn.Controls,
	)

	if !command.Enabled {
		active := findModelOperation(turn, turn.ActiveModelOperationID)
		if active != nil &&
			active.State == ModelOperationStateQueued &&
			active.Automatic &&
			turn.State == TurnStateWaiting &&
			!turn.Controls.Paused &&
			!automationHoldApplies(turn.Controls.AutomaticContinuation, active.ID) {
			turn.State = TurnStateRunning
			r.touchTurnLocked(sessionValue, turn)
			r.recordTurnEventLocked(
				&effects,
				sessionValue,
				turn,
				command.Meta.ID,
				RuntimeEventTurnStateChanged,
				active.ID,
				"",
				"",
				"",
				TurnStateChangedEventData{State: turn.State},
			)
			effects.work = append(effects.work, runtimeWork{
				Kind:        workModel,
				SessionID:   sessionValue.ID,
				TurnID:      turn.ID,
				OperationID: active.ID,
				Automatic:   true,
			})
		} else {
			r.advanceDriverLocked(
				sessionValue,
				turn,
				command.Meta.ID,
				DriverEvent{Kind: DriverEventControlsChanged},
				&effects,
			)
		}
	}

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventAutomationChanged, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) PauseTurn(
	ctx context.Context,
	command PauseTurnCommand,
) (*CommandReceipt, error) {
	return r.setPause(ctx, command.Meta, command.SessionID, command.TurnID, true)
}

func (r *Runtime) ResumeTurn(
	ctx context.Context,
	command ResumeTurnCommand,
) (*CommandReceipt, error) {
	return r.setPause(ctx, command.Meta, command.SessionID, command.TurnID, false)
}

func (r *Runtime) CancelTurn(
	ctx context.Context,
	command CancelTurnCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}

	if turn.State.Terminal() {
		receipt := CommandReceipt{
			CommandID:       command.Meta.ID,
			Accepted:        true,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn is already terminal",
		}
		r.finishCommandLocked(command.Meta, fingerprint, receipt)
		r.mu.Unlock()
		return &receipt, nil
	}

	turn.Controls.CancellationRequested = true
	turn.State = TurnStateCancelling
	r.cancelUndispatchedLocked(turn)
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	for key, cancel := range r.cancels {
		if isTurnDispatchCancelKey(key, turn.ID) {
			effects.cancels = append(effects.cancels, cancel)
			delete(r.cancels, key)
		}
	}

	if !hasActiveExternalWork(turn) {
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			command.Meta.ID,
			TurnOutcome{
				Kind:    TurnOutcomeCancelled,
				Code:    string(TurnStateCancelled),
				Message: firstNonEmpty(strings.TrimSpace(command.Reason), "turn cancellation was requested"),
			},
			&effects,
		)
	} else {
		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			command.Meta.ID,
			RuntimeEventTurnStateChanged,
			turn.ActiveModelOperationID,
			"",
			"",
			"",
			TurnStateChangedEventData{State: TurnStateCancelling},
		)
	}

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventTurnCancelled, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) EditAndResend(
	ctx context.Context,
	command EditAndResendCommand,
) (*CommandReceipt, error) {
	type preparationSnapshot struct {
		ready             bool
		replaceIndex      int
		conversationEpoch Revision
		defaults          SessionConfiguration
		persistConf       bool
		messages          []ConversationMessage
		turnID            TurnID
		operationID       ModelOperationID
		messageID         MessageID
		messageCreatedAt  time.Time
		input             UserInput
		toolResults       []ToolResult
	}

	snapshot := preparationSnapshot{}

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
	if sessionValue != nil && !hasUserInput(command.Input) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         "turn input must contain text, attachments, or MCP App context",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	if sessionValue != nil &&
		expectedEditSessionRevisionMessage(
			sessionValue,
			command.Meta.ExpectedSessionRevision,
			sessionValue.Conversation.Epoch,
		) == "" {
		index := -1
		for i, message := range sessionValue.Conversation.Messages {
			if message.ID == command.ReplaceMessageID {
				index = i
				break
			}
		}
		if index >= 0 &&
			sessionValue.Conversation.Messages[index].Role == MessageRoleUser {
			snapshot.ready = true
			snapshot.replaceIndex = index
			snapshot.conversationEpoch = sessionValue.Conversation.Epoch
			snapshot.defaults = jsonutil.CloneJSONInValue(sessionValue.Defaults)
			snapshot.messages = cloneConversationMessages(sessionValue.Conversation.Messages[:index])
			snapshot.turnID = command.TurnID
			if snapshot.turnID == "" {
				snapshot.turnID = TurnID(r.newID())
			}
			snapshot.operationID = ModelOperationID(r.newID())
			snapshot.messageID = MessageID(r.newID())
			snapshot.messageCreatedAt = r.now()
			snapshot.toolResults = jsonutil.CloneJSONInValue(
				sessionValue.Conversation.Messages[index].ToolResults,
			)
			snapshot.input = command.Input
			snapshot.input.MessageID = snapshot.messageID
			snapshot.input.MessageCreatedAt = snapshot.messageCreatedAt
			snapshot.persistConf = command.Defaults != nil
			if command.Defaults != nil {
				snapshot.defaults = jsonutil.CloneJSONInValue(*command.Defaults)
			}
		}
	}
	r.mu.Unlock()

	var (
		prepared       PreparedSubmission
		preparationErr error
		initial        initialModelOperation
	)
	if snapshot.ready {
		prepared, preparationErr = r.prepareSubmission(
			ctx,
			command.SessionID,
			snapshot.defaults,
			snapshot.input,
			snapshot.operationID,
			snapshot.persistConf,
		)
		if preparationErr == nil {
			initial, preparationErr = r.prepareInitialModelOperation(
				ctx,
				command.SessionID,
				snapshot.turnID,
				snapshot.operationID,
				snapshot.messageID,
				prepared.Defaults,
				snapshot.messages,
				prepared.Input,
				snapshot.toolResults,
			)
		}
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
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if message := expectedEditSessionRevisionMessage(
		sessionValue,
		command.Meta.ExpectedSessionRevision,
		snapshot.conversationEpoch,
	); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if !snapshot.ready ||
		sessionValue.Conversation.Epoch != snapshot.conversationEpoch {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         "conversation branch changed while edit-and-resend input was being prepared; retry the edit",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	index := snapshot.replaceIndex

	if preparationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:          command.Meta.ID,
			SessionID:          command.SessionID,
			SessionRevision:    sessionValue.Revision,
			Message:            preparationErr.Error(),
			PreparationFailure: preparationFailureDetails(preparationErr),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	var turnDefaults *SessionConfiguration
	if prepared.PersistConfiguration {
		value := jsonutil.CloneJSONInValue(prepared.Defaults)
		turnDefaults = &value
	}

	previousSession := CloneSession(*sessionValue)
	discardedMessages := conversationMessageIDSet(
		sessionValue.Conversation.Messages[index:],
	)
	discardedAfter := sessionValue.Conversation.Messages[index].CreatedAt
	replaceConversationSuffixLocked(sessionValue, index)
	r.touchSessionLocked(sessionValue)

	// This is a fresh operation preparation. The edited command's Defaults,
	// tools, MCP selections, and attachment set are the only inputs used by
	// the new branch. No prior ModelOperation preparation is reused.
	effects := runtimeEffects{}
	receipt, startErr := r.startTurnLocked(
		sessionValue,
		command.Meta.ID,
		initial,
		turnDefaults,
		command.Limits,
		command.ReplaceMessageID,
		&effects,
	)
	if startErr != nil {
		*sessionValue = previousSession
		rejected := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: sessionValue.Revision,
			Message:         startErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(rejected)
	}

	r.discardConversationBranchTurnsLocked(
		sessionValue,
		discardedMessages,
		discardedAfter,
		receipt.TurnID,
		&effects,
	)

	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) beginCommandLocked(
	meta CommandMeta,
	payload any,
) (receipt CommandReceipt, duplicate bool, fingerprint string, err error) {
	if meta.ID == "" {
		return CommandReceipt{}, false, "", errors.New("command ID is required")
	}

	fingerprint, err = CommandFingerprint(payload)
	if err != nil {
		return CommandReceipt{}, false, "", err
	}
	if previous, found := r.commandRecords[meta.ID]; found {
		if previous.Fingerprint != fingerprint {
			return CommandReceipt{}, false, "", ErrCommandIDConflict
		}
		return previous.Receipt, true, fingerprint, nil
	}

	if r.commandReservations == nil {
		r.commandReservations = make(map[CommandID]string)
	}
	if reservedFingerprint, found := r.commandReservations[meta.ID]; found {
		if reservedFingerprint != fingerprint {
			return CommandReceipt{}, false, "", ErrCommandIDConflict
		}
		return CommandReceipt{}, false, fingerprint, ErrCommandInProgress
	}
	r.commandReservations[meta.ID] = fingerprint
	return CommandReceipt{}, false, fingerprint, nil
}

func (r *Runtime) finishCommandLocked(
	meta CommandMeta,
	fingerprint string,
	receipt CommandReceipt,
) {
	delete(r.commandReservations, meta.ID)

	record := CommandRecord{
		ID:          meta.ID,
		Fingerprint: fingerprint,
		Receipt:     receipt,
		RecordedAt:  r.now(),
	}
	r.commandRecords[meta.ID] = record
	r.markCommandCommitPendingLocked(receipt.SessionID, meta.ID)

	sessionValue := r.sessions[receipt.SessionID]
	if sessionValue == nil {
		return
	}
	for index := range sessionValue.Commands {
		if sessionValue.Commands[index].ID == meta.ID {
			sessionValue.Commands[index] = record
			return
		}
	}
	sessionValue.Commands = append(sessionValue.Commands, record)
}

func (r *Runtime) rejectReceiptLocked(
	meta CommandMeta,
	fingerprint string,
	receipt CommandReceipt,
) CommandReceipt {
	receipt.Accepted = false
	if receipt.CommandID == "" {
		receipt.CommandID = meta.ID
	}
	r.finishCommandLocked(meta, fingerprint, receipt)
	return receipt
}

func commandReceiptResult(receipt CommandReceipt) (*CommandReceipt, error) {
	return &receipt, nil
}

func preparationFailureDetails(cause error) *OperationPreparationFailureDetails {
	var failure *OperationPreparationFailureError
	if !errors.As(cause, &failure) || failure == nil {
		return nil
	}
	return &OperationPreparationFailureDetails{
		Code:       failure.Code,
		Message:    failure.Error(),
		Resolution: failure.Summary,
	}
}

// CommandFingerprint creates the durable command identity digest shared by
// BaseSession and WorkflowSession command ledgers.
func CommandFingerprint(value any) (string, error) {
	raw, err := jsonutil.MarshalCanonicalObject(value, maximumCommandFingerprintBytes)
	if err != nil {
		return "", fmt.Errorf("canonicalize command payload: %w", err)
	}
	typed := append(fmt.Appendf(nil, "%T\x00", value), raw...)
	sum := sha256.Sum256(typed)
	return hex.EncodeToString(sum[:]), nil
}

func expectedSessionRevisionMessage(sessionValue *Session, expected *Revision) string {
	if expected == nil || sessionValue.Revision == *expected {
		return ""
	}
	return fmt.Sprintf("session revision mismatch: expected %d, current %d", *expected, sessionValue.Revision)
}

// An edit replaces the conversation branch. Turn streaming and tool-state
// updates on the discarded suffix must not force the user to retry the edit.
// A changed Epoch still rejects the request because another branch rewrite
// occurred before this edit was committed.
func expectedEditSessionRevisionMessage(
	sessionValue *Session,
	expected *Revision,
	expectedEpoch Revision,
) string {
	if expected == nil || sessionValue.Revision == *expected ||
		sessionValue.Conversation.Epoch == expectedEpoch {
		return ""
	}
	return fmt.Sprintf("session revision mismatch: expected %d, current %d", *expected, sessionValue.Revision)
}

func expectedRevisionsMessage(sessionValue *Session, turn *Turn, meta CommandMeta) string {
	if message := expectedSessionRevisionMessage(sessionValue, meta.ExpectedSessionRevision); message != "" {
		return message
	}
	if meta.ExpectedTurnRevision == nil || turn.Revision == *meta.ExpectedTurnRevision {
		return ""
	}
	return fmt.Sprintf("turn revision mismatch: expected %d, current %d", *meta.ExpectedTurnRevision, turn.Revision)
}

func (r *Runtime) startTurnLocked(
	sessionValue *Session,
	commandID CommandID,
	initial initialModelOperation,
	defaults *SessionConfiguration,
	limits *TurnLimits,
	replacementMessageID MessageID,
	effects *runtimeEffects,
) (CommandReceipt, error) {
	normalizedLimits, err := normalizeTurnLimits(limits)
	if err != nil {
		return CommandReceipt{}, err
	}

	turnID := initial.TurnID
	if _, exists := r.turnToSession[turnID]; exists {
		return CommandReceipt{}, fmt.Errorf("turn %q already exists", turnID)
	}

	previousSession := CloneSession(*sessionValue)
	previousEffects := *effects

	turnDefaults := jsonutil.CloneJSONInValue(initial.Defaults)
	if defaults != nil {
		turnDefaults = jsonutil.CloneJSONInValue(*defaults)
		sessionValue.Defaults = jsonutil.CloneJSONInValue(*defaults)
	}

	driver := r.drivers[SequentialChatDriverKind]
	if driver == nil {
		return CommandReceipt{}, errors.New("sequential chat driver is unavailable")
	}

	now := r.now()
	turnValue := Turn{
		ID:        turnID,
		SessionID: sessionValue.ID,
		Revision:  1,
		State:     TurnStateQueued,
		CreatedAt: now,
		UpdatedAt: now,
		Driver:    driver.InitialState(),
		Defaults:  turnDefaults,
		SkillState: SkillSessionState{
			Generation: 1,
			Enabled:    jsonutil.CloneJSONInValue(initial.Prepared.EffectiveSkills),
			Active:     jsonutil.CloneJSONInValue(initial.Prepared.ActiveSkills),
		},
		Limits: normalizedLimits,
	}

	inputMessage := initial.Current
	appendTurnConversationMessage(sessionValue, nil, inputMessage)
	sessionValue.Turns = append(sessionValue.Turns, turnValue)
	turn := &sessionValue.Turns[len(sessionValue.Turns)-1]
	r.turnToSession[turnID] = sessionValue.ID
	r.touchSessionLocked(sessionValue)

	messageEventKind := RuntimeEventConversationMessageAdded
	var messageEventData runtimeEventData = inputMessage
	if replacementMessageID != "" {
		messageEventKind = RuntimeEventConversationReplaced
		messageEventData = ConversationReplacementEventData{
			Message:              inputMessage,
			ReplacementMessageID: replacementMessageID,
		}
	}
	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		commandID,
		messageEventKind,
		initial.OperationID,
		"",
		"",
		"",
		messageEventData,
	)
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
		inputMessage.ID,
		nil,
		nil,
		initial.CapturedInvocation,
		&initial.Prepared,
		false,
		false,
		effects,
	)
	if err != nil {
		*sessionValue = previousSession
		*effects = previousEffects
		delete(r.turnToSession, turnID)
		return CommandReceipt{}, err
	}

	effects.work = append(effects.work, work)

	return CommandReceipt{
		CommandID:       commandID,
		Accepted:        true,
		SessionID:       sessionValue.ID,
		TurnID:          turnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		OperationIDs:    []ModelOperationID{work.OperationID},
	}, nil
}

func (r *Runtime) startModelOperationLocked(
	sessionValue *Session,
	turn *Turn,
	commandID CommandID,
	requestedOperationID ModelOperationID,
	currentMessageID MessageID,
	historyOverride *[]ConversationMessage,
	operationDefaults *SessionConfiguration,
	capturedInvocation *CapturedInvocation,
	prepared *OperationPreparation,
	automatic bool,
	reusesConversationInput bool,
	effects *runtimeEffects,
) (runtimeWork, error) {
	if turn.Limits.MaxModelOperations > 0 &&
		turn.Usage.ModelOperations >= turn.Limits.MaxModelOperations {
		return runtimeWork{}, errors.New("turn model operation limit reached")
	}

	current, found := conversationMessageByID(
		turnConversationMessages(sessionValue, turn),
		currentMessageID,
	)
	if !found {
		return runtimeWork{}, errors.New("model operation current message was not found")
	}

	effectiveDefaults := jsonutil.CloneJSONInValue(turn.Defaults)
	if operationDefaults != nil {
		effectiveDefaults = jsonutil.CloneJSONInValue(*operationDefaults)
	}

	var history []ConversationMessage
	if historyOverride != nil {
		history = cloneConversationMessages(*historyOverride)
	} else {
		history = selectHistory(
			turnConversationMessages(sessionValue, turn),
			currentMessageID,
			effectiveDefaults.History,
		)
	}
	operationID := requestedOperationID
	if operationID == "" {
		operationID = ModelOperationID(r.newID())
	}

	current.ModelOperationID = operationID
	if !reusesConversationInput {
		if !setTurnConversationOperation(
			sessionValue,
			turn,
			currentMessageID,
			operationID,
		) {
			return runtimeWork{}, errors.New(
				"model operation current message was not found",
			)
		}
	}

	operation := ModelOperation{
		ID:        operationID,
		State:     ModelOperationStateQueued,
		Automatic: automatic,
		Defaults:  effectiveDefaults,
		History:   cloneConversationMessages(history),
		Current:   cloneConversationMessage(current),

		CapturedInvocation:      capturedInvocation,
		ContinuationRevision:    turn.Continuation.ConsumedRevision,
		ReusesConversationInput: reusesConversationInput,
		Preparation: OperationPreparation{
			State: PreparationStatePending,
		},
	}
	if prepared != nil {
		operation.Preparation = cloneOperationPreparation(*prepared)
	}

	turn.ModelOperations = append(turn.ModelOperations, operation)
	turn.ActiveModelOperationID = operationID
	turn.State = TurnStateRunning
	turn.Usage.ModelOperations++
	// A newly admitted model operation supersedes any one-batch hold that
	// targeted an earlier batch.
	automationExpired := expireOneBatchAutomationHolds(turn)
	r.touchTurnLocked(sessionValue, turn)

	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		commandID,
		RuntimeEventModelOperationQueued,
		operationID,
		"",
		"",
		"",
		nil,
	)

	if automationExpired {
		r.recordTurnEventLocked(
			effects,
			sessionValue,
			turn,
			commandID,
			RuntimeEventAutomationChanged,
			operationID,
			"",
			"",
			"",
			turn.Controls,
		)
	}
	if operation.Preparation.State == PreparationStatePrepared {
		r.recordTurnEventLocked(
			effects,
			sessionValue,
			turn,
			commandID,
			RuntimeEventModelOperationPrepared,
			operationID,
			"",
			"",
			"",
			ModelOperationPreparedEventData{
				Fingerprint: operation.Preparation.Fingerprint,
				Resolution:  jsonutil.CloneJSONInValue(operation.Preparation.Resolution),
			},
		)
	}

	return runtimeWork{
		Kind:        workModel,
		SessionID:   sessionValue.ID,
		TurnID:      turn.ID,
		OperationID: operationID,
		Automatic:   automatic,
	}, nil
}

func (r *Runtime) beginContinuationModelLocked(
	sessionValue *Session,
	turn *Turn,
	commandID CommandID,
	automatic bool,
	effects *runtimeEffects,
) (runtimeWork, error) {
	if hasPendingRecoveryReview(turn) {
		return runtimeWork{}, errors.New("recovery review must be resolved before continuation")
	}
	if turn.ActiveModelOperationID != "" {
		return runtimeWork{}, errors.New("a model operation is already active")
	}
	if !allRequiredCallsResolved(turn) {
		return runtimeWork{}, errors.New("required tool calls remain unresolved")
	}
	if turn.Limits.MaxModelOperations > 0 &&
		turn.Usage.ModelOperations >= turn.Limits.MaxModelOperations {
		return runtimeWork{}, errors.New("turn model operation limit reached")
	}

	staged := Continuation{}
	hasNewRevision := turn.Continuation.Revision > turn.Continuation.ConsumedRevision
	if hasNewRevision {
		staged = jsonutil.CloneJSONInValue(turn.Continuation)
		staged.AttachmentReferences = jsonutil.CloneJSONInValue(turn.Continuation.AttachmentReferences)
	}

	results := collectUnconsumedToolResults(turn)
	hasInput := strings.TrimSpace(staged.Text) != "" ||
		len(staged.Attachments) != 0 ||
		len(staged.AttachmentReferences) != 0 ||
		len(staged.AppContext) != 0 ||
		len(results) != 0

	if !hasInput {
		return runtimeWork{}, errors.New(
			"continuation requires tool results, text, attachments, MCP App context, or configuration that produces an input",
		)
	}

	previousSession := CloneSession(*sessionValue)
	previousEffects := *effects
	turnID := turn.ID
	operationID := ModelOperationID(r.newID())

	messageID := staged.MessageID
	if messageID == "" {
		messageID = MessageID(r.newID())
	}
	messageCreatedAt := staged.MessageCreatedAt
	if messageCreatedAt.IsZero() {
		messageCreatedAt = r.now()
	}
	var operationDefaults *SessionConfiguration
	if staged.Defaults != nil {
		value := jsonutil.CloneJSONInValue(*staged.Defaults)
		operationDefaults = &value
	}
	var reusablePreparation *OperationPreparation
	if operationDefaults == nil {
		reusablePreparation = r.continuationPreparationForTurnLocked(
			turn,
		)
	}
	capturedInvocation := latestCapturedInvocation(turn)
	if staged.Defaults != nil {
		// An explicit continuation configuration is a new invocation boundary.
		// Do not retain prepared MCP or Tool choices from an earlier operation.
		capturedInvocation = nil
	}

	inputMessage := ConversationMessage{
		ID:                   messageID,
		CreatedAt:            messageCreatedAt,
		Role:                 MessageRoleUser,
		Status:               string(MessageStatusContinuation),
		Text:                 staged.Text,
		Attachments:          jsonutil.CloneJSONInValue(staged.Attachments),
		AttachmentReferences: jsonutil.CloneJSONInValue(staged.AttachmentReferences),
		ToolResults:          jsonutil.CloneJSONInValue(results),
		AppContext:           staged.AppContext,
		Metadata:             staged.Metadata.Clone(),
	}
	inputMessage.ModelOperationID = operationID
	appendTurnConversationMessage(sessionValue, turn, inputMessage)
	r.touchTurnLocked(sessionValue, turn)
	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		commandID,
		RuntimeEventConversationMessageAdded,
		operationID,
		"",
		"",
		"",
		inputMessage,
	)

	if hasNewRevision {
		turn.Continuation.ConsumedRevision = staged.Revision
	}
	turn.Continuation.MessageID = ""
	turn.Continuation.MessageCreatedAt = time.Time{}
	turn.ContinuationRequested = false

	work, err := r.startModelOperationLocked(
		sessionValue,
		turn,
		commandID,
		operationID,
		inputMessage.ID,
		nil,
		operationDefaults,
		capturedInvocation,
		nil,
		automatic,
		false,
		effects,
	)
	if err != nil {
		*sessionValue = previousSession
		*effects = previousEffects
		_ = findTurn(sessionValue, turnID)
		return runtimeWork{}, err
	}
	if reusablePreparation != nil {
		if r.preparedOperationReuses == nil {
			r.preparedOperationReuses = make(
				map[ModelOperationID]OperationPreparation,
			)
		}
		r.preparedOperationReuses[work.OperationID] = *reusablePreparation
	}

	if operationDefaults != nil {
		turn.Defaults = jsonutil.CloneJSONInValue(*operationDefaults)
	}
	turn.Continuation = Continuation{
		Revision:         turn.Continuation.Revision,
		ConsumedRevision: turn.Continuation.ConsumedRevision,
		UpdatedAt:        turn.Continuation.UpdatedAt,
	}

	for callIndex := range turn.ToolCalls {
		call := &turn.ToolCalls[callIndex]
		if !isContinuationToolResult(*call) ||
			call.ConsumedByOperationID != "" ||
			call.SelectedResultID == "" {
			continue
		}
		call.ConsumedByOperationID = work.OperationID
	}
	r.touchTurnLocked(sessionValue, turn)

	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		commandID,
		RuntimeEventContinuationConsumed,
		work.OperationID,
		"",
		"",
		"",
		ContinuationRevisionEventData{Revision: turn.Continuation.ConsumedRevision},
	)
	return work, nil
}

func latestCapturedInvocation(turn *Turn) *CapturedInvocation {
	if turn == nil {
		return nil
	}
	for _, v := range slices.Backward(turn.ModelOperations) {
		if v.CapturedInvocation != nil {
			return v.CapturedInvocation
		}
	}
	return nil
}

func isContinuationToolResult(call ToolCall) bool {
	return call.Required && !call.ProviderManaged
}

func (r *Runtime) completeCallWithResult(
	ctx context.Context,
	meta CommandMeta,
	sessionID SessionID,
	turnID TurnID,
	callID ToolCallID,
	kind ToolResultKind,
	message string,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	payload := struct {
		Meta      CommandMeta
		SessionID SessionID
		TurnID    TurnID
		CallID    ToolCallID
		Kind      ToolResultKind
		Message   string
	}{
		Meta:      meta,
		SessionID: sessionID,
		TurnID:    turnID,
		CallID:    callID,
		Kind:      kind,
		Message:   message,
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(meta, payload)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(sessionID, turnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID: meta.ID,
			SessionID: sessionID,
			TurnID:    turnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if revisionMessage := expectedRevisionsMessage(sessionValue, turn, meta); revisionMessage != "" {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID:       meta.ID,
			SessionID:       sessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         revisionMessage,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	call := findToolCall(turn, callID)
	if call == nil {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID:       meta.ID,
			SessionID:       sessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         toolCallNotFound,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if call.State == ToolCallStateRunning ||
		call.State == ToolCallStateEvaluating ||
		call.State == ToolCallStateWaiting {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID:       meta.ID,
			SessionID:       sessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "tool call is active and cannot be completed manually",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if call.ProviderManaged || !call.Required {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID:       meta.ID,
			SessionID:       sessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "provider-managed tool calls do not accept local results",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if msg := toolMutationMessage(turn, call); msg != "" {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID:       meta.ID,
			SessionID:       sessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         msg,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	result := ToolResult{
		ID:             ToolResultID(r.newID()),
		CallID:         call.ID,
		ProviderCallID: call.ProviderCallID,
		Name:           call.Name,
		ChoiceID:       call.ChoiceID,
		Type:           call.Type,
		Kind:           kind,
		Text:           message,
		Error:          message,
		CreatedAt:      r.now(),
	}
	selectToolResult(call, result)
	call.State = ToolCallStateResolved
	call.LastFailure = ""
	removeRequestedCall(turn, call.ID)
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		meta.ID,
		RuntimeEventToolResultRecorded,
		call.OriginOperationID,
		call.ID,
		"",
		"",
		result,
	)
	r.advanceDriverLocked(
		sessionValue,
		turn,
		meta.ID,
		DriverEvent{
			Kind:        DriverEventToolSettled,
			OperationID: call.OriginOperationID,
			ToolCallID:  call.ID,
		},
		&effects,
	)

	receipt := CommandReceipt{
		CommandID:       meta.ID,
		Accepted:        true,
		SessionID:       sessionID,
		TurnID:          turnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		ToolCallIDs:     []ToolCallID{call.ID},
	}
	r.finishCommandLocked(meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventToolResultRecorded, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) setPause(
	ctx context.Context,
	meta CommandMeta,
	sessionID SessionID,
	turnID TurnID,
	paused bool,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	payload := struct {
		Meta      CommandMeta
		SessionID SessionID
		TurnID    TurnID
		Paused    bool
	}{
		Meta:      meta,
		SessionID: sessionID,
		TurnID:    turnID,
		Paused:    paused,
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(meta, payload)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		return r.duplicateCommandResult(ctx, previous)
	}

	sessionValue, turn, lookupErr := r.sessionAndTurnLocked(sessionID, turnID)
	if lookupErr != nil {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID: meta.ID,
			SessionID: sessionID,
			TurnID:    turnID,
			Message:   lookupErr.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if revisionMessage := expectedRevisionsMessage(sessionValue, turn, meta); revisionMessage != "" {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID:       meta.ID,
			SessionID:       sessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         revisionMessage,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID:       meta.ID,
			SessionID:       sessionID,
			TurnID:          turnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "terminal or cancelling turns cannot change pause state",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	turn.Controls.Paused = paused
	if paused {
		turn.State = TurnStatePaused
	} else if turn.State == TurnStatePaused {
		turn.State = TurnStateRunning
	}
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		meta.ID,
		RuntimeEventTurnStateChanged,
		turn.ActiveModelOperationID,
		"",
		"",
		"",
		TurnStateChangedEventData{State: turn.State},
	)
	if !paused {
		active := findModelOperation(turn, turn.ActiveModelOperationID)
		if active != nil && active.State == ModelOperationStateQueued {
			effects.work = append(effects.work, runtimeWork{
				Kind:        workModel,
				SessionID:   sessionID,
				TurnID:      turnID,
				OperationID: active.ID,
				Automatic:   active.Automatic,
			})
		} else {
			r.advanceDriverLocked(
				sessionValue,
				turn,
				meta.ID,
				DriverEvent{Kind: DriverEventResumed},
				&effects,
			)
		}
	}

	receipt := CommandReceipt{
		CommandID:       meta.ID,
		Accepted:        true,
		SessionID:       sessionID,
		TurnID:          turnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
	}
	r.finishCommandLocked(meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventTurnStateChanged, sessionValue, turn)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func (r *Runtime) advanceDriverLocked(
	sessionValue *Session,
	turn *Turn,
	commandID CommandID,
	event DriverEvent,
	effects *runtimeEffects,
) {
	if hasPendingRecoveryReview(turn) {
		return
	}

	driver := r.drivers[turn.Driver.Kind]
	if driver == nil {
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			commandID,
			TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    "driver_unavailable",
				Message: "turn driver is unavailable",
			},
			effects,
		)
		return
	}

	event.View = buildDriverView(turn)
	var (
		transition DriverTransition
		err        error
	)
	backgroundutil.RunSafely(
		"basesession driver transition",
		func() {
			transition, err = driver.Advance(turn.Driver, event)
		},
		func(failure backgroundutil.PanicFailureError) {
			err = failure
		},
	)
	if err != nil {
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			commandID,
			TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    "driver_transition_failed",
				Message: err.Error(),
			},
			effects,
		)
		return
	}

	turn.Driver = transition.NextState
	if transition.Outcome != nil {
		r.markTurnTerminalLocked(sessionValue, turn, commandID, *transition.Outcome, effects)
		return
	}

	if transition.SetLifecycle != nil &&
		!turn.Controls.Paused &&
		!turn.Controls.CancellationRequested {
		turn.State = *transition.SetLifecycle
		r.touchTurnLocked(sessionValue, turn)
		r.recordTurnEventLocked(
			effects,
			sessionValue,
			turn,
			commandID,
			RuntimeEventTurnStateChanged,
			event.OperationID,
			event.ToolCallID,
			"",
			"",
			TurnStateChangedEventData{State: turn.State},
		)
	}

	for _, intent := range transition.Operations {
		switch intent.Kind {
		case OperationIntentStartModel:
			work, startErr := r.beginContinuationModelLocked(
				sessionValue,
				turn,
				commandID,
				intent.Automatic,
				effects,
			)
			if startErr != nil {
				r.markTurnTerminalLocked(
					sessionValue,
					turn,
					commandID,
					TurnOutcome{
						Kind:    TurnOutcomeFailed,
						Code:    "continuation_failed",
						Message: startErr.Error(),
					},
					effects,
				)
				return
			}
			effects.work = append(effects.work, work)

		case OperationIntentExecuteTool:
			call := findToolCall(turn, intent.ToolCallID)
			if call == nil {
				continue
			}
			kind := workToolEvaluate
			switch call.State {
			case ToolCallStatePending:
				call.State = ToolCallStateEvaluationQueued
			case ToolCallStateReady:
				call.State = ToolCallStateExecutionQueued
				kind = workToolExecute
			default:
				continue
			}
			r.touchTurnLocked(sessionValue, turn)
			effects.work = append(effects.work, runtimeWork{
				Kind:       kind,
				SessionID:  sessionValue.ID,
				TurnID:     turn.ID,
				ToolCallID: intent.ToolCallID,
				Automatic:  intent.Automatic,
			})

		case OperationIntentCompleteTurn:
			r.markTurnTerminalLocked(
				sessionValue,
				turn,
				commandID,
				TurnOutcome{Kind: TurnOutcomeCompleted},
				effects,
			)

		default:
			r.markTurnTerminalLocked(
				sessionValue,
				turn,
				commandID,
				TurnOutcome{
					Kind:    TurnOutcomeFailed,
					Code:    "unsupported_operation_intent",
					Message: fmt.Sprintf("driver proposed unsupported operation intent %q", intent.Kind),
				},
				effects,
			)
		}
	}

	// Tool settlement can make a one-batch hold obsolete without starting a
	// second model operation. Publish the state transition so response UI
	// controls cannot retain a stale Resume action.
	if expireOneBatchAutomationHolds(turn) {
		r.touchTurnLocked(sessionValue, turn)
		r.recordTurnEventLocked(
			effects,
			sessionValue,
			turn,
			commandID,
			RuntimeEventAutomationChanged,
			automationHoldTargetOperationID(*turn),
			"",
			"",
			"",
			turn.Controls,
		)
	}
}

func waitAllowsResolution(wait Wait, resolution WaitResolution) bool {
	return slices.Contains(wait.AllowedResolutions, resolution)
}

func (r *Runtime) markTurnTerminalLocked(
	sessionValue *Session,
	turn *Turn,
	commandID CommandID,
	outcome TurnOutcome,
	effects *runtimeEffects,
) {
	if turn.State.Terminal() {
		return
	}

	r.cancelOutstandingWaitsLocked(turn, firstNonEmpty(outcome.Message, "turn reached a terminal state"))
	turn.Outcome = &outcome
	switch outcome.Kind {
	case TurnOutcomeCancelled:
		turn.State = TurnStateCancelled
	case TurnOutcomeFailed:
		turn.State = TurnStateFailed
	default:
		turn.State = TurnStateCompleted
	}

	turn.Controls.CancellationRequested = outcome.Kind == TurnOutcomeCancelled
	// One-batch controls cannot carry into a terminal response.
	automationExpired := expireOneBatchAutomationHolds(turn)
	skillID := turn.SkillState.ID
	turn.SkillState.ID = ""
	turn.SkillState.EstablishedGeneration = 0
	delete(r.continuationPreparationTemplates, turn.ID)
	for _, operation := range turn.ModelOperations {
		delete(r.preparedOperationReuses, operation.ID)
	}
	// Terminal Turns no longer need provider replay state. Compact the full
	// Session so canonical conversation text remains the only message owner.
	CompactSessionForPersistence(sessionValue)
	r.touchTurnLocked(sessionValue, turn)

	eventKind := RuntimeEventTurnCompleted
	if outcome.Kind == TurnOutcomeFailed {
		eventKind = RuntimeEventTurnFailed
	}
	if outcome.Kind == TurnOutcomeCancelled {
		eventKind = RuntimeEventTurnCancelled
	}

	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		commandID,
		eventKind,
		turn.ActiveModelOperationID,
		"",
		"",
		"",
		outcome,
	)
	if automationExpired {
		r.recordTurnEventLocked(
			effects,
			sessionValue,
			turn,
			commandID,
			RuntimeEventAutomationChanged,
			turn.ActiveModelOperationID,
			"",
			"",
			"",
			turn.Controls,
		)
	}
	r.checkpointLocked(effects, eventKind, sessionValue, turn)

	if skillID != "" {
		effects.work = append(effects.work, runtimeWork{
			Kind:      workCloseSkill,
			SessionID: sessionValue.ID,
			TurnID:    turn.ID,
			SkillID:   skillID,
		})
	}
}

func buildDriverView(turn *Turn) DriverView {
	view := DriverView{
		TurnState:              turn.State,
		ActiveModelOperationID: turn.ActiveModelOperationID,
		Controls:               jsonutil.CloneJSONInValue(turn.Controls),
		RequestedCallIDs:       append([]ToolCallID(nil), turn.RequestedToolCallIDs...),
		ContinuationRequested:  turn.ContinuationRequested,
		ToolCalls:              make([]DriverToolCallView, 0, len(turn.ToolCalls)),
	}

	for _, call := range turn.ToolCalls {
		var selected *ToolResultKind
		if result := selectedToolResult(call); result != nil {
			kind := result.Kind
			selected = &kind
		}
		view.ToolCalls = append(view.ToolCalls, DriverToolCallView{
			ID:                call.ID,
			OriginOperationID: call.OriginOperationID,
			Required:          call.Required,
			ProviderManaged:   call.ProviderManaged,
			Automatic:         call.Automatic,
			State:             call.State,
			SelectedResult:    selected,
		})
	}
	return view
}

func conversationMessageByID(messages []ConversationMessage, id MessageID) (ConversationMessage, bool) {
	for _, message := range messages {
		if message.ID == id {
			return message, true
		}
	}
	return ConversationMessage{}, false
}

func selectHistory(
	messages []ConversationMessage,
	currentID MessageID,
	selection HistorySelection,
) []ConversationMessage {
	currentIndex := -1
	for index, message := range messages {
		if message.ID == currentID {
			currentIndex = index
			break
		}
	}
	if currentIndex <= 0 {
		return nil
	}

	return selectHistoryBeforeCurrent(
		messages[:currentIndex],
		messages[currentIndex],
		selection,
	)
}

// selectHistoryBeforeCurrent applies the normal BaseSession history policy to
// a current message that is not yet appended to beforeCurrent. It is shared by
// ordinary Turn admission and prepared Workflow conversation input transfer.
func selectHistoryBeforeCurrent(
	beforeCurrent []ConversationMessage,
	current ConversationMessage,
	selection HistorySelection,
) []ConversationMessage {
	if len(beforeCurrent) == 0 {
		return nil
	}
	if selection.All {
		return cloneConversationMessages(beforeCurrent)
	}

	previousTurns := max(selection.IncludePreviousUserTurns, 0)
	targetPureUsers := previousTurns + 1
	pureUsers := 0

	if current.Role == MessageRoleUser && len(current.ToolResults) == 0 {
		pureUsers++
	}

	start := -1
	if pureUsers >= targetPureUsers {
		start = len(beforeCurrent)
	}
	for index := len(beforeCurrent) - 1; index >= 0 && start < 0; index-- {
		message := beforeCurrent[index]
		if message.Role != MessageRoleUser || len(message.ToolResults) != 0 {
			continue
		}
		pureUsers++
		if pureUsers >= targetPureUsers {
			start = index
		}
	}

	if start <= 0 {
		return cloneConversationMessages(beforeCurrent)
	}

	history := make([]ConversationMessage, 0, len(beforeCurrent))
	for _, message := range beforeCurrent[:start] {
		if message.Role == MessageRoleSystem || message.Role == MessageRoleDeveloper {
			history = append(history, cloneConversationMessage(message))
		}
	}
	history = append(
		history,
		cloneConversationMessages(beforeCurrent[start:])...,
	)
	return history
}

func hasUserInput(input UserInput) bool {
	return strings.TrimSpace(input.Text) != "" ||
		len(input.Attachments) != 0 ||
		len(input.AttachmentReferences) != 0 ||
		len(input.AppContext) != 0
}

func hasInFlightToolCalls(turn *Turn) bool {
	for _, call := range turn.ToolCalls {
		switch call.State {
		case ToolCallStateEvaluationQueued,
			ToolCallStateEvaluating,
			ToolCallStateExecutionQueued,
			ToolCallStateWaiting,
			ToolCallStateRunning:
			return true
		default:
		}
	}
	return false
}

func allRequiredCallsResolved(turn *Turn) bool {
	for _, call := range turn.ToolCalls {
		if !call.Required || call.ProviderManaged || call.ConsumedByOperationID != "" {
			continue
		}
		if call.State != ToolCallStateResolved || call.SelectedResultID == "" {
			return false
		}
	}
	return true
}

func unresolvedCallsForLatestOperation(turn *Turn) []ToolCallID {
	operationID := latestBatchOperationID(turn)
	output := make([]ToolCallID, 0)
	for _, call := range turn.ToolCalls {
		if call.OriginOperationID != operationID ||
			!call.Required ||
			call.ProviderManaged ||
			call.State == ToolCallStateResolved ||
			call.State == ToolCallStateObserved ||
			call.State == ToolCallStateCancelled {
			continue
		}
		output = append(output, call.ID)
	}
	return output
}

func latestBatchOperationID(turn *Turn) ModelOperationID {
	if turn == nil {
		return ""
	}
	for index := range slices.Backward(turn.ModelOperations) {
		operation := turn.ModelOperations[index]
		for _, call := range turn.ToolCalls {
			if call.OriginOperationID == operation.ID {
				return operation.ID
			}
		}
	}
	return ""
}

func findToolCall(turn *Turn, id ToolCallID) *ToolCall {
	for index := range turn.ToolCalls {
		if turn.ToolCalls[index].ID == id {
			return &turn.ToolCalls[index]
		}
	}
	return nil
}

func findWait(turn *Turn, id WaitID) *Wait {
	for index := range turn.Waits {
		if turn.Waits[index].ID == id {
			return &turn.Waits[index]
		}
	}
	return nil
}

func selectedToolResult(call ToolCall) *ToolResult {
	if call.SelectedResultID == "" {
		return nil
	}
	for index := range call.Results {
		if call.Results[index].ID == call.SelectedResultID {
			copyValue := call.Results[index]
			return &copyValue
		}
	}
	return nil
}

func selectToolResult(call *ToolCall, result ToolResult) {
	call.Results = append(call.Results, result)
	call.SelectedResultID = result.ID
}

func collectUnconsumedToolResults(turn *Turn) []ToolResult {
	output := make([]ToolResult, 0)
	for _, call := range turn.ToolCalls {
		if !isContinuationToolResult(call) || call.ConsumedByOperationID != "" {
			continue
		}
		if result := selectedToolResult(call); result != nil {
			output = append(output, jsonutil.CloneJSONInValue(*result))
		}
	}
	return output
}

func removeRequestedCall(turn *Turn, callID ToolCallID) {
	if len(turn.RequestedToolCallIDs) == 0 {
		return
	}
	next := make([]ToolCallID, 0, len(turn.RequestedToolCallIDs))
	for _, current := range turn.RequestedToolCallIDs {
		if current != callID {
			next = append(next, current)
		}
	}
	turn.RequestedToolCallIDs = next
}

func appendUniqueToolCallIDs(existing, incoming []ToolCallID) []ToolCallID {
	seen := make(map[ToolCallID]struct{}, len(existing)+len(incoming))
	output := make([]ToolCallID, 0, len(existing)+len(incoming))
	for _, id := range existing {
		if id == "" {
			continue
		}
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		output = append(output, id)
	}
	for _, id := range incoming {
		if id == "" {
			continue
		}
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		output = append(output, id)
	}
	return output
}

func uniqueToolCallIDs(values []ToolCallID) []ToolCallID {
	return appendUniqueToolCallIDs(nil, values)
}

func artifactReferencesEqual(left, right []ArtifactReference) bool {
	left = uniqueArtifactReferences(left)
	right = uniqueArtifactReferences(right)
	if len(left) != len(right) {
		return false
	}
	leftKeys := make(map[string]struct{}, len(left))
	for _, reference := range left {
		leftKeys[reference.RootID+"\x00"+reference.ArtifactID] = struct{}{}
	}
	for _, reference := range right {
		key := reference.RootID + "\x00" + reference.ArtifactID
		if _, found := leftKeys[key]; !found {
			return false
		}
		delete(leftKeys, key)
	}
	return len(leftKeys) == 0
}

func filterReferences(values, allowed []ArtifactReference) []ArtifactReference {
	allowedByKey := make(map[string]struct{}, len(allowed))
	for _, reference := range allowed {
		allowedByKey[reference.RootID+"\x00"+reference.ArtifactID] = struct{}{}
	}
	output := make([]ArtifactReference, 0, len(values))
	for _, reference := range values {
		if _, found := allowedByKey[reference.RootID+"\x00"+reference.ArtifactID]; found {
			output = append(output, reference)
		}
	}
	return output
}
