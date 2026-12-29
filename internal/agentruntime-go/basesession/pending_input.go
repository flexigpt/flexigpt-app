package basesession

import (
	"context"
	"errors"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// PendingUserInput is one saved next-turn input. It has normal user-input
// meaning but has not yet been admitted as a conversation message or used for
// model execution.
//
// It is intentionally not a generic application document or UI-state store.
type PendingUserInput struct {
	CommandID CommandID `json:"commandID"`
	Input     UserInput `json:"input"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func (v PendingUserInput) Validate() error {
	if err := ValidateID(
		"pending user input command id",
		string(v.CommandID),
	); err != nil {
		return err
	}
	if v.UpdatedAt.IsZero() {
		return errors.New("pending user input update time is required")
	}
	if len(v.Input.AttachmentReferences) != 0 {
		return errors.New(
			"pending user input cannot retain attachment source references",
		)
	}
	for _, handle := range v.Input.Attachments {
		if err := handle.Validate(); err != nil {
			return err
		}
	}
	if v.Input.Source != nil {
		if err := v.Input.Source.Validate(); err != nil {
			return err
		}
	}
	if len(v.Input.Metadata) != 0 && !v.Input.Metadata.Valid() {
		return errors.New("pending user input metadata is invalid")
	}
	return nil
}

func ClonePendingUserInput(
	value *PendingUserInput,
) *PendingUserInput {
	if value == nil {
		return nil
	}
	output := jsonutil.CloneJSONInValue(*value)
	output.Input.AttachmentReferences = nil
	return &output
}

type SaveNextTurnInputCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	Input     UserInput   `json:"input"`
	Clear     bool        `json:"clear,omitempty"`
}

// SaveNextTurnInput saves or clears the next user input without creating a
// Turn, admitting a conversation message, or starting model work.
//
// The saved value is later consumed atomically by PrepareConversationInput and
// AdmitConversationInput when a caller submits with a matching command ID.
func (r *Runtime) SaveNextTurnInput(
	ctx context.Context,
	command SaveNextTurnInputCommand,
) (*CommandReceipt, error) {
	if r == nil {
		return nil, ErrRuntimeClosed
	}
	if ctx == nil {
		ctx = context.Background()
	}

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

	session := r.sessions[command.SessionID]
	if session == nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if message := expectedSessionRevisionMessage(
		session,
		command.Meta.ExpectedSessionRevision,
	); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: session.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	input := command.Input
	attachmentOwnerMessageID := MessageID(r.newID())
	attachmentOwnerCreatedAt := r.now()
	r.mu.Unlock()

	var preparationErr error
	if !command.Clear {
		input, preparationErr = r.prepareUserInputAttachments(
			ctx,
			attachmentStorageOwner(
				command.SessionID,
				attachmentOwnerMessageID,
				attachmentOwnerCreatedAt,
			),
			input,
		)
	}

	r.mu.Lock()
	if r.closed {
		delete(r.commandReservations, command.Meta.ID)
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	session = r.sessions[command.SessionID]
	if session == nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			Message:   ErrSessionNotFound.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if preparationErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			SessionRevision: session.Revision,
			Message:         preparationErr.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	if command.Clear {
		session.PendingInput = nil
	} else {
		input.MessageID = ""
		input.MessageCreatedAt = time.Time{}
		input.AttachmentReferences = nil
		session.PendingInput = &PendingUserInput{
			CommandID: command.Meta.ID,
			Input:     jsonutil.CloneJSONInValue(input),
			UpdatedAt: r.now(),
		}
	}

	r.touchSessionLocked(session)

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		SessionRevision: session.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)

	effects := runtimeEffects{}
	r.recordSessionEventLocked(
		&effects,
		session,
		command.Meta.ID,
		RuntimeEventSessionPendingInputChanged,
		PendingInputChangedEventData{
			Present:   session.PendingInput != nil,
			CommandID: command.Meta.ID,
			UpdatedAt: r.now(),
		},
	)
	r.checkpointLocked(
		&effects,
		RuntimeEventSessionPendingInputChanged,
		session,
		nil,
	)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}
