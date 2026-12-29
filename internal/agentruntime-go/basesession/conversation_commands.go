package basesession

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// ConversationBoundary identifies an exact foreground conversation state.
// Epoch changes when history is replaced. Revision is local to that epoch
// and changes when messages or their provider projection change.
type ConversationBoundary struct {
	Revision  Revision  `json:"revision"`
	Epoch     Revision  `json:"epoch"`
	MessageID MessageID `json:"messageID,omitempty"`
}

type MessageProvenance struct {
	Owner       TurnOwner        `json:"owner"`
	TurnID      TurnID           `json:"turnID,omitempty"`
	OperationID ModelOperationID `json:"operationID,omitempty"`
	MessageIDs  []MessageID      `json:"messageIDs,omitempty"`
}

type PrepareConversationInputRequest struct {
	SessionID SessionID `json:"sessionID"`
	Owner     TurnOwner `json:"owner"`
	MessageID MessageID `json:"messageID"`
	Input     UserInput `json:"input"`
	// Defaults persists a complete BaseSession default configuration when the
	// prepared input is admitted.
	Defaults *SessionConfiguration `json:"defaults,omitempty"`
	// InvocationConfiguration applies only to this prepared interaction. It
	// must not change durable Session defaults.
	InvocationConfiguration *SessionConfiguration `json:"invocationConfiguration,omitempty"`
	Boundary                *ConversationBoundary `json:"boundary,omitempty"`
	ReplaceMessageID        MessageID             `json:"replaceMessageID,omitempty"`
	ConsumePendingInputID   CommandID             `json:"consumePendingInputID,omitempty"`
}

// PreparedConversationInput contains no mutable attachment source references.
// An orchestrator can retain it while durable Base admission is pending.
type PreparedConversationInput struct {
	SessionID              SessionID            `json:"sessionID"`
	Owner                  TurnOwner            `json:"owner"`
	Boundary               ConversationBoundary `json:"boundary"`
	ResultBoundary         ConversationBoundary `json:"resultBoundary"`
	Current                ConversationMessage  `json:"current"`
	Defaults               SessionConfiguration `json:"defaults"`
	PersistConfiguration   bool                 `json:"persistConfiguration"`
	ReplaceMessageID       MessageID            `json:"replaceMessageID,omitempty"`
	ConsumedPendingInputID CommandID            `json:"consumedPendingInputID,omitempty"`
}

type AdmitConversationInputCommand struct {
	Meta      CommandMeta               `json:"meta"`
	SessionID SessionID                 `json:"sessionID"`
	Prepared  PreparedConversationInput `json:"prepared"`
}

// PublishConversationCommand publishes semantic assistant messages.
// Provider protocol output remains authoritative on the source Turn.
type PublishConversationCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID SessionID             `json:"sessionID"`
	Boundary  ConversationBoundary  `json:"boundary"`
	Source    MessageProvenance     `json:"source"`
	Messages  []ConversationMessage `json:"messages"`
}

func ConversationBoundaryForSession(session Session) ConversationBoundary {
	output := ConversationBoundary{
		Revision: session.Conversation.Revision,
		Epoch:    session.Conversation.Epoch,
	}
	if count := len(session.Conversation.Messages); count != 0 {
		output.MessageID = session.Conversation.Messages[count-1].ID
	}
	return output
}

func (r *Runtime) GetConversationBoundary(
	_ context.Context,
	id SessionID,
) (ConversationBoundary, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return ConversationBoundary{}, ErrRuntimeClosed
	}
	session := r.sessions[id]
	if session == nil {
		return ConversationBoundary{}, ErrSessionNotFound
	}
	return ConversationBoundaryForSession(*session), nil
}

// HistoryForPreparedConversationInput returns the exact BaseSession history
// projection that will be selected when the prepared current user message is
// admitted. WorkflowSession uses this Base-owned transfer instead of applying
// its own history policy.
func HistoryForPreparedConversationInput(
	session Session,
	input PreparedConversationInput,
) ([]ConversationMessage, error) {
	if input.SessionID != session.ID {
		return nil, errors.New(
			"prepared conversation input belongs to another session",
		)
	}
	if err := requireConversationInputBoundary(
		&session,
		input.Boundary,
		input.ReplaceMessageID,
	); err != nil {
		return nil, err
	}

	beforeCurrent := session.Conversation.Messages
	if input.ReplaceMessageID != "" {
		index := conversationMessageIndex(
			beforeCurrent,
			input.ReplaceMessageID,
		)
		if index < 0 ||
			beforeCurrent[index].Role != MessageRoleUser {
			return nil, errors.New(
				"replacement must identify a user conversation message",
			)
		}
		beforeCurrent = beforeCurrent[:index]
	}
	return selectHistoryBeforeCurrent(
		beforeCurrent,
		input.Current,
		input.Defaults.History,
	), nil
}

func requireConversationBoundary(
	session *Session,
	expected ConversationBoundary,
) error {
	if session == nil {
		return ErrSessionNotFound
	}
	current := ConversationBoundaryForSession(*session)
	if current != expected {
		return fmt.Errorf(
			"conversation boundary changed: expected revision %d epoch %d message %q; current revision %d epoch %d message %q",
			expected.Revision,
			expected.Epoch,
			expected.MessageID,
			current.Revision,
			current.Epoch,
			current.MessageID,
		)
	}
	return nil
}

// Replacement discards suffix appends and streaming changes. Only another
// replacement invalidates the branch that this input was prepared against.
func requireConversationInputBoundary(
	session *Session,
	expected ConversationBoundary,
	replaceMessageID MessageID,
) error {
	if replaceMessageID == "" {
		return requireConversationBoundary(session, expected)
	}
	if session == nil {
		return ErrSessionNotFound
	}
	if session.Conversation.Epoch != expected.Epoch {
		return fmt.Errorf(
			"conversation branch changed: expected epoch %d, current %d",
			expected.Epoch,
			session.Conversation.Epoch,
		)
	}
	return nil
}

// preparedConversationInputResultBoundary is the exact shared-conversation
// boundary after BaseSession admits a prepared user message. WorkflowSession
// uses this transferred fact for later foreground Base Turn admission.
func preparedConversationInputResultBoundary(
	input PreparedConversationInput,
) ConversationBoundary {
	result := input.Boundary
	result.Revision++
	if input.ReplaceMessageID != "" {
		result.Epoch++
		result.Revision = 1
	}
	result.MessageID = input.Current.ID
	return result
}

func (r *Runtime) PrepareConversationInput(
	ctx context.Context,
	request PrepareConversationInputRequest,
) (PreparedConversationInput, error) {
	if err := ValidateID("message id", string(request.MessageID)); err != nil {
		return PreparedConversationInput{}, err
	}
	owner := normalizedTurnOwner(request.Owner)
	if err := validateTurnAdmission(
		owner,
		InteractionScope{},
		TurnExecutionPolicy{},
	); err != nil {
		return PreparedConversationInput{}, err
	}
	if request.Defaults != nil &&
		request.InvocationConfiguration != nil {
		return PreparedConversationInput{}, errors.New(
			"conversation input cannot persist Session defaults and use a separate invocation configuration",
		)
	}

	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return PreparedConversationInput{}, ErrRuntimeClosed
	}
	session := r.sessions[request.SessionID]
	if session == nil {
		r.mu.RUnlock()
		return PreparedConversationInput{}, ErrSessionNotFound
	}
	if active := activeConversationTurn(session); active != nil &&
		request.ReplaceMessageID == "" {
		r.mu.RUnlock()
		return PreparedConversationInput{}, errors.New(
			"an active foreground turn owns the conversation",
		)
	}
	if request.Boundary != nil {
		if err := requireConversationInputBoundary(
			session,
			*request.Boundary,
			request.ReplaceMessageID,
		); err != nil {
			r.mu.RUnlock()
			return PreparedConversationInput{}, err
		}
	}

	var pendingInput *PendingUserInput
	if request.ConsumePendingInputID != "" {
		if session.PendingInput == nil {
			r.mu.RUnlock()
			return PreparedConversationInput{}, errors.New(
				"saved next-turn input is unavailable",
			)
		}
		if session.PendingInput.CommandID != request.ConsumePendingInputID {
			r.mu.RUnlock()
			return PreparedConversationInput{}, errors.New(
				"saved next-turn input changed before submission",
			)
		}
		pendingInput = ClonePendingUserInput(session.PendingInput)
	}

	boundary := ConversationBoundaryForSession(*session)
	defaults := jsonutil.CloneJSONInValue(session.Defaults)
	persistConfiguration := request.Defaults != nil
	if request.Defaults != nil {
		defaults = *request.Defaults
	} else if request.InvocationConfiguration != nil {
		defaults = *request.InvocationConfiguration
	}
	createdAt := r.now()
	var retainedToolResults []ToolResult
	if request.ReplaceMessageID != "" {
		index := conversationMessageIndex(
			session.Conversation.Messages,
			request.ReplaceMessageID,
		)
		if index < 0 ||
			session.Conversation.Messages[index].Role != MessageRoleUser {
			r.mu.RUnlock()
			return PreparedConversationInput{}, errors.New(
				"replacement must identify a user conversation message",
			)
		}
		retainedToolResults = jsonutil.CloneJSONInValue(
			session.Conversation.Messages[index].ToolResults,
		)
	}
	r.mu.RUnlock()

	input := request.Input
	if pendingInput != nil {
		input = jsonutil.CloneJSONInValue(pendingInput.Input)
	}
	input.MessageID = request.MessageID
	input.MessageCreatedAt = createdAt
	if !hasUserInput(input) {
		return PreparedConversationInput{}, errors.New(
			"conversation input requires text, attachments, or App context",
		)
	}

	prepared, err := r.prepareSubmission(
		ctx,
		request.SessionID,
		defaults,
		input,
		"",
		persistConfiguration,
	)
	if err != nil {
		return PreparedConversationInput{}, err
	}
	current := conversationMessageForUserInput(
		prepared.Input,
		retainedToolResults,
	)
	current.InputOwner = &owner
	if err := ValidateConversationMessage(current); err != nil {
		return PreparedConversationInput{}, err
	}

	output := PreparedConversationInput{
		SessionID:              request.SessionID,
		Owner:                  owner,
		Boundary:               boundary,
		Current:                current,
		Defaults:               prepared.Defaults,
		PersistConfiguration:   prepared.PersistConfiguration,
		ReplaceMessageID:       request.ReplaceMessageID,
		ConsumedPendingInputID: request.ConsumePendingInputID,
	}
	output.ResultBoundary = preparedConversationInputResultBoundary(output)
	return output, nil
}

func (r *Runtime) AdmitConversationInput(
	ctx context.Context,
	command AdmitConversationInputCommand,
) (*CommandReceipt, error) {
	return r.changeConversation(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		RuntimeEventConversationInputAdmitted,
		command.Prepared.ReplaceMessageID != "",
		func(session *Session, effects *runtimeEffects) (CommandReceipt, error) {
			prepared := command.Prepared
			if prepared.SessionID != command.SessionID {
				return CommandReceipt{}, errors.New(
					"prepared input belongs to another session",
				)
			}
			if prepared.ResultBoundary !=
				preparedConversationInputResultBoundary(prepared) {
				return CommandReceipt{}, errors.New(
					"prepared conversation result boundary is invalid",
				)
			}
			if err := requireConversationInputBoundary(
				session,
				prepared.Boundary,
				prepared.ReplaceMessageID,
			); err != nil {
				return CommandReceipt{}, err
			}
			owner := normalizedTurnOwner(prepared.Owner)
			if err := validateTurnAdmission(
				owner,
				InteractionScope{},
				TurnExecutionPolicy{},
			); err != nil {
				return CommandReceipt{}, err
			}

			current := prepared.Current
			if err := ValidateConversationMessage(current); err != nil {
				return CommandReceipt{}, err
			}
			if current.Role != MessageRoleUser ||
				current.ID == "" ||
				current.CreatedAt.IsZero() ||
				current.ModelOperationID != "" ||
				len(current.ProtocolInputs) != 0 ||
				len(current.ProtocolOutputs) != 0 ||
				len(current.InjectedContext) != 0 ||
				current.Provenance != nil {
				return CommandReceipt{}, errors.New(
					"prepared conversation input contains execution-owned facts",
				)
			}
			if current.InputOwner == nil ||
				normalizedTurnOwner(*current.InputOwner) != owner {
				return CommandReceipt{}, errors.New(
					"prepared conversation input owner differs from admission",
				)
			}

			consumesPendingInput := prepared.ConsumedPendingInputID != ""
			if consumesPendingInput &&
				(session.PendingInput == nil ||
					session.PendingInput.CommandID !=
						prepared.ConsumedPendingInputID) {
				return CommandReceipt{}, errors.New(
					"saved next-turn input changed before admission",
				)
			}

			replaceIndex := -1
			if prepared.ReplaceMessageID != "" {
				replaceIndex = conversationMessageIndex(
					session.Conversation.Messages,
					prepared.ReplaceMessageID,
				)
				if replaceIndex < 0 ||
					session.Conversation.Messages[replaceIndex].Role != MessageRoleUser {
					return CommandReceipt{}, errors.New(
						"replacement must identify a user conversation message",
					)
				}
			} else if conversationMessageIndex(
				session.Conversation.Messages,
				current.ID,
			) >= 0 {
				return CommandReceipt{}, errors.New(
					"conversation message identity already exists",
				)
			}
			if prepared.ReplaceMessageID == "" &&
				len(current.ToolResults) != 0 {
				return CommandReceipt{}, errors.New(
					"replacement conversation input cannot retain Tool results",
				)
			}
			if !conversationMessageHasInput(current) {
				return CommandReceipt{}, errors.New(
					"prepared conversation input is empty",
				)
			}

			if replaceIndex >= 0 {
				discardedMessages := conversationMessageIDSet(
					session.Conversation.Messages[replaceIndex:],
				)
				discardedAfter := session.Conversation.Messages[replaceIndex].CreatedAt
				replaceConversationSuffixLocked(session, replaceIndex)
				r.discardConversationBranchTurnsLocked(
					session,
					discardedMessages,
					discardedAfter,
					"",
					effects,
				)
			}
			if prepared.PersistConfiguration {
				session.Defaults = prepared.Defaults
			}
			if consumesPendingInput {
				session.PendingInput = nil
			}
			appendTurnConversationMessage(session, nil, current)
			r.touchSessionLocked(session)

			eventKind := RuntimeEventConversationInputAdmitted
			var eventData runtimeEventData = current
			if prepared.ReplaceMessageID != "" {
				eventKind = RuntimeEventConversationReplaced
				eventData = ConversationReplacementEventData{
					Message:              current,
					ReplacementMessageID: prepared.ReplaceMessageID,
				}
			}
			r.recordSessionEventLocked(
				effects,
				session,
				command.Meta.ID,
				eventKind,
				eventData,
			)
			if consumesPendingInput {
				r.recordSessionEventLocked(
					effects,
					session,
					command.Meta.ID,
					RuntimeEventSessionPendingInputChanged,
					PendingInputChangedEventData{
						Present:   false,
						CommandID: prepared.ConsumedPendingInputID,
					},
				)
			}
			return CommandReceipt{
				MessageIDs: []MessageID{current.ID},
			}, nil
		},
	)
}

func (r *Runtime) PublishConversation(
	ctx context.Context,
	command PublishConversationCommand,
) (*CommandReceipt, error) {
	return r.changeConversation(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		RuntimeEventConversationPublished,
		false,
		func(session *Session, effects *runtimeEffects) (CommandReceipt, error) {
			if err := requireConversationBoundary(session, command.Boundary); err != nil {
				return CommandReceipt{}, err
			}
			if err := validatePublicationSource(session, command.Source); err != nil {
				return CommandReceipt{}, err
			}
			if len(command.Messages) == 0 {
				return CommandReceipt{}, errors.New(
					"publication requires at least one message",
				)
			}

			messages := command.Messages
			seen := make(map[MessageID]struct{}, len(messages))
			for index := range messages {
				message := &messages[index]
				if message.ID == "" {
					message.ID = MessageID(
						"publication:" + string(command.Meta.ID) + ":" + strconv.Itoa(index),
					)
				}
				if message.CreatedAt.IsZero() {
					message.CreatedAt = r.now()
				}
				if err := ValidateConversationMessage(*message); err != nil {
					return CommandReceipt{}, err
				}
				if message.Role != MessageRoleAssistant ||
					message.ModelOperationID != "" ||
					message.InputOwner != nil ||
					len(message.ProtocolInputs) != 0 ||
					len(message.ProtocolOutputs) != 0 ||
					len(message.ToolResults) != 0 ||
					len(message.AppContext) != 0 ||
					len(message.InjectedContext) != 0 ||
					message.Provenance != nil {
					return CommandReceipt{}, errors.New(
						"semantic publication cannot introduce provider protocol or execution state",
					)
				}
				if !conversationMessageHasInput(*message) {
					return CommandReceipt{}, errors.New(
						"publication message is empty",
					)
				}
				if _, duplicate := seen[message.ID]; duplicate ||
					conversationMessageIndex(session.Conversation.Messages, message.ID) >= 0 {
					return CommandReceipt{}, errors.New(
						"publication message identity already exists",
					)
				}
				seen[message.ID] = struct{}{}
			}

			ids := make([]MessageID, 0, len(messages))
			for index := range messages {
				message := messages[index]
				source := command.Source
				message.Provenance = &source
				if message.Status == "" {
					message.Status = string(MessageStatusCompleted)
				}
				appendTurnConversationMessage(session, nil, message)
				ids = append(ids, message.ID)
				r.recordSessionEventLocked(
					effects,
					session,
					command.Meta.ID,
					RuntimeEventConversationPublished,
					message,
				)
			}
			r.touchSessionLocked(session)
			return CommandReceipt{MessageIDs: ids}, nil
		},
	)
}

// mutate validates before changing Session or effects.
func (r *Runtime) changeConversation(
	ctx context.Context,
	meta CommandMeta,
	sessionID SessionID,
	payload any,
	reason RuntimeEventKind,
	allowActiveConversationTurn bool,
	mutate func(*Session, *runtimeEffects) (CommandReceipt, error),
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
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
	session := r.sessions[sessionID]
	reject := func(message string) (*CommandReceipt, error) {
		receipt := r.rejectReceiptLocked(meta, fingerprint, CommandReceipt{
			CommandID: meta.ID,
			SessionID: sessionID,
			Message:   message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if session == nil {
		return reject(ErrSessionNotFound.Error())
	}
	if message := expectedSessionRevisionMessage(session, meta.ExpectedSessionRevision); message != "" {
		return reject(message)
	}
	if activeConversationTurn(session) != nil &&
		!allowActiveConversationTurn {
		return reject("an active foreground turn owns the conversation")
	}

	effects := runtimeEffects{}
	receipt, err := mutate(session, &effects)
	if err != nil {
		return reject(err.Error())
	}
	receipt.CommandID = meta.ID
	receipt.Accepted = true
	receipt.SessionID = sessionID
	receipt.SessionRevision = session.Revision
	receipt.ConversationRevision = session.Conversation.Revision
	receipt.ConversationEpoch = session.Conversation.Epoch
	r.finishCommandLocked(meta, fingerprint, receipt)
	r.checkpointLocked(&effects, reason, session, nil)
	r.mu.Unlock()
	return &receipt, r.flushEffects(ctx, effects)
}

func validatePublicationSource(session *Session, source MessageProvenance) error {
	owner := normalizedTurnOwner(source.Owner)
	if err := validateTurnAdmission(
		owner,
		InteractionScope{},
		TurnExecutionPolicy{},
	); err != nil {
		return err
	}
	if source.TurnID == "" {
		if source.OperationID != "" || len(source.MessageIDs) != 0 {
			return errors.New("publication source details require a source turn")
		}
		return nil
	}
	turn := findTurn(session, source.TurnID)
	if turn == nil {
		return ErrTurnNotFound
	}
	if normalizedTurnOwner(turn.Owner) != owner {
		return errors.New("publication source owner differs from its turn")
	}
	if !turn.State.Terminal() {
		return errors.New("semantic publication requires a terminal source turn")
	}
	if source.OperationID != "" && findModelOperation(turn, source.OperationID) == nil {
		return errors.New("publication source operation was not found")
	}
	messages := turnConversationMessages(session, turn)
	for _, id := range source.MessageIDs {
		if _, found := conversationMessageByID(messages, id); !found {
			return errors.New("publication source message was not found")
		}
	}
	return nil
}

func conversationMessageIndex(messages []ConversationMessage, id MessageID) int {
	for index := range messages {
		if messages[index].ID == id {
			return index
		}
	}
	return -1
}

// replaceConversationSuffixLocked removes the edited message and all later
// messages. The caller immediately appends the replacement message, normally
// with the same MessageID. Epoch identifies this as a new conversation branch.
func replaceConversationSuffixLocked(
	session *Session,
	index int,
) {
	if session == nil ||
		index < 0 ||
		index >= len(session.Conversation.Messages) {
		return
	}

	session.Conversation.Messages = append(
		[]ConversationMessage(nil),
		session.Conversation.Messages[:index]...,
	)
	session.Conversation.Epoch++
	session.Conversation.Revision = 0
}

func conversationMessageHasInput(message ConversationMessage) bool {
	return strings.TrimSpace(message.Text) != "" ||
		len(message.Attachments) != 0 ||
		len(message.AppContext) != 0 ||
		len(message.ToolResults) != 0
}

func conversationMessageForUserInput(
	input UserInput,
	results []ToolResult,
) ConversationMessage {
	return ConversationMessage{
		ID:                   input.MessageID,
		CreatedAt:            input.MessageCreatedAt,
		Role:                 MessageRoleUser,
		Status:               string(MessageStatusAccepted),
		Text:                 input.Text,
		Attachments:          input.Attachments,
		AttachmentReferences: input.AttachmentReferences,
		ToolResults:          results,
		Source:               input.Source,
		AppContext:           input.AppContext,
		Metadata:             input.Metadata,
	}
}

// ValidateConversationMessage validates durable shared message values.
// Attachment source references are never part of a durable message boundary.
func ValidateConversationMessage(message ConversationMessage) error {
	if message.ID != "" {
		if err := ValidateID("message id", string(message.ID)); err != nil {
			return err
		}
	}
	switch message.Role {
	case MessageRoleSystem, MessageRoleDeveloper, MessageRoleUser,
		MessageRoleAssistant, MessageRoleTool:
	default:
		return errors.New("conversation message role is invalid")
	}
	if len(message.AttachmentReferences) != 0 {
		return errors.New("durable messages cannot retain attachment source references")
	}
	for _, handle := range message.Attachments {
		if err := handle.Validate(); err != nil {
			return err
		}
	}
	if message.Source != nil {
		if err := message.Source.Validate(); err != nil {
			return err
		}
	}
	for _, value := range []jsonutil.CanonicalValue{
		message.Metadata,
		message.RuntimeMetadata,
	} {
		if !value.Valid() {
			return errors.New("conversation message metadata is invalid")
		}
	}
	for _, values := range [][]jsonutil.CanonicalValue{
		message.ProtocolInputs,
		message.ProtocolOutputs,
	} {
		for _, value := range values {
			if len(value) == 0 || !value.Valid() {
				return errors.New("conversation message protocol value is invalid")
			}
		}
	}
	return nil
}

func ValidateTurnLimits(limits *TurnLimits) error {
	_, err := normalizeTurnLimits(limits)
	return err
}

// duplicateCommandResult re-establishes durable receipt visibility before
// returning an accepted duplicate. It also drains previously blocked effects.
func (r *Runtime) duplicateCommandResult(
	ctx context.Context,
	previous CommandReceipt,
) (*CommandReceipt, error) {
	previous.Duplicate = true
	if !previous.Accepted {
		return &previous, nil
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}
	effects := runtimeEffects{}
	if session := r.sessions[previous.SessionID]; session != nil {
		r.checkpointLocked(
			&effects,
			RuntimeEventSessionConfigurationChanged,
			session,
			nil,
		)
	} else if _, retired := r.retiredSessionIDs[previous.SessionID]; retired {
		effects.deletedSessions = append(effects.deletedSessions, SessionTombstone{
			SessionID: previous.SessionID,
			DeletedAt: r.now(),
			Commands:  r.commandRecordsForSessionLocked(previous.SessionID),
		})
	} else {
		r.mu.Unlock()
		return nil, ErrSessionNotFound
	}
	r.mu.Unlock()

	return &previous, r.flushEffects(ctx, effects)
}
