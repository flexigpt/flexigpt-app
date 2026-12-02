package sessionstorev3

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func canonicalTranslate[T any](value any) (T, error) {
	var zero T
	raw, err := jsonutil.EncodeToJSONRaw(value)
	if err != nil {
		return zero, err
	}
	canonical, err := jsonutil.Canonicalize(raw)
	if err != nil {
		return zero, err
	}
	return jsonutil.DecodeJSONRaw[T](json.RawMessage(canonical))
}

func canonicalV2Raw(value json.RawMessage) (json.RawMessage, error) {
	if len(value) == 0 {
		return nil, nil
	}
	canonical, err := jsonutil.Canonicalize(value)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(canonical), nil
}

func canonicalV2RawSlice(values []json.RawMessage) ([]json.RawMessage, error) {
	if len(values) == 0 {
		return nil, nil
	}
	output := make([]json.RawMessage, len(values))
	for index := range values {
		value, err := canonicalV2Raw(values[index])
		if err != nil {
			return nil, err
		}
		output[index] = value
	}
	return output, nil
}

func cloneV2RawSlice(value []json.RawMessage) []json.RawMessage {
	return slices.Clone(value)
}

func cloneV2Raw(value json.RawMessage) json.RawMessage {
	if len(value) == 0 {
		return nil
	}
	return append(json.RawMessage(nil), value...)
}

func (s *Store) baseSessionFromV2Checkpoint(
	ctx context.Context,
	view sessionRuntime.RuntimeCheckpointView,
	previous *BaseSession,
) (BaseSession, error) {
	defaults, err := canonicalTranslate[BaseSessionConfiguration](
		view.Session.Configuration,
	)
	if err != nil {
		return BaseSession{}, err
	}

	previousConversation := Conversation{}
	if previous != nil {
		previousConversation = previous.Conversation
	}
	conversation, err := s.baseConversationFromV2(
		ctx,
		string(view.Session.ID),
		view.Session.Transcript,
		previousConversation,
	)
	if err != nil {
		return BaseSession{}, err
	}

	output := BaseSession{
		ID:            BaseSessionID(view.Session.ID),
		Revision:      uint64(view.Session.Revision),
		Title:         view.Session.Title,
		CreatedAt:     view.Session.CreatedAt,
		UpdatedAt:     view.Session.UpdatedAt,
		Defaults:      defaults,
		Conversation:  conversation,
		EventSequence: view.Session.EventSequence,
	}
	if previous != nil {
		output.Turns = cloneBaseSession(*previous).Turns
	}
	if view.Run == nil {
		return output, nil
	}

	var previousTurn *Turn
	for index := range output.Turns {
		if string(output.Turns[index].ID) == string(view.Run.ID) {
			previousTurn = &output.Turns[index]
			break
		}
	}
	turn, err := s.baseTurnFromV2(
		ctx,
		BaseSessionID(view.Session.ID),
		*view.Run,
		previousTurn,
	)
	if err != nil {
		return BaseSession{}, err
	}
	output.Turns = mergeBaseTurns(
		output.Turns,
		[]Turn{turn},
		view.Session.RunIDs,
	)
	return output, nil
}

func mergeBaseSessions(current, incoming BaseSession) BaseSession {
	order := make([]sessionRuntime.RunID, 0, len(incoming.Turns))
	for _, turn := range incoming.Turns {
		order = append(order, sessionRuntime.RunID(turn.ID))
	}
	incoming.Turns = mergeBaseTurns(current.Turns, incoming.Turns, order)
	return incoming
}

func mergeBaseTurns(
	existing []Turn,
	incoming []Turn,
	order []sessionRuntime.RunID,
) []Turn {
	byID := make(map[TurnID]Turn, len(existing)+len(incoming))
	for _, turn := range existing {
		byID[turn.ID] = turn
	}
	for _, turn := range incoming {
		byID[turn.ID] = turn
	}

	output := make([]Turn, 0, len(byID))
	used := make(map[TurnID]struct{}, len(byID))
	appendTurn := func(id TurnID) {
		if _, found := used[id]; found {
			return
		}
		turn, found := byID[id]
		if !found {
			return
		}
		used[id] = struct{}{}
		output = append(output, turn)
	}
	for _, id := range order {
		appendTurn(TurnID(id))
	}
	for _, turn := range existing {
		appendTurn(turn.ID)
	}
	for _, turn := range incoming {
		appendTurn(turn.ID)
	}
	return output
}

func (s *Store) baseConversationFromV2(
	ctx context.Context,
	sessionID string,
	messages []sessionRuntime.TranscriptMessage,
	previous Conversation,
) (Conversation, error) {
	output := Conversation{
		Messages: make([]ConversationMessage, 0, len(messages)),
	}
	for _, message := range messages {
		var previousMessage *ConversationMessage
		for index := range previous.Messages {
			if string(previous.Messages[index].ID) == message.ID {
				previousMessage = &previous.Messages[index]
				break
			}
		}
		handles := []attachmentRuntime.AttachmentHandle(nil)
		if previousMessage != nil {
			handles = previousMessage.Attachments
		}
		attachments, err := s.captureV2AttachmentHandles(
			ctx,
			sessionID,
			message.ID,
			message.CreatedAt,
			message.Attachments,
			handles,
		)
		if err != nil {
			return Conversation{}, err
		}
		toolResults, err := canonicalTranslate[[]ToolResult](message.ToolResults)
		if err != nil {
			return Conversation{}, err
		}
		appContext, err := canonicalTranslate[[]AppContext](message.MCPAppContext)
		if err != nil {
			return Conversation{}, err
		}
		errorValue, err := canonicalTranslate[*OperationError](message.Error)
		if err != nil {
			return Conversation{}, err
		}
		protocolInputs, err := canonicalV2RawSlice(message.ProtocolInputs)
		if err != nil {
			return Conversation{}, err
		}
		protocolOutputs, err := canonicalV2RawSlice(message.ProtocolOutputs)
		if err != nil {
			return Conversation{}, err
		}
		metadata, err := canonicalV2Raw(message.Metadata)
		if err != nil {
			return Conversation{}, err
		}
		runtimeMetadata, err := canonicalV2Raw(message.RuntimeMetadata)
		if err != nil {
			return Conversation{}, err
		}
		output.Messages = append(output.Messages, ConversationMessage{
			ID:                  MessageID(message.ID),
			CreatedAt:           message.CreatedAt,
			Role:                string(message.Role),
			Status:              message.Status,
			Text:                message.Text,
			Attachments:         attachments,
			AttachmentsHydrated: message.AttachmentsHydrated,
			ProtocolInputs:      protocolInputs,
			ProtocolOutputs:     protocolOutputs,
			ToolResults:         toolResults,
			AppContext:          appContext,
			InjectedContext:     append([]string(nil), message.InjectedContext...),
			ModelOperationID:    ModelOperationID(message.OperationID),
			Error:               errorValue,
			Metadata:            metadata,
			RuntimeMetadata:     runtimeMetadata,
		})
	}
	return output, nil
}

func (s *Store) captureV2AttachmentHandles(
	ctx context.Context,
	sessionID string,
	messageID string,
	createdAt time.Time,
	references []attachmentRuntime.AttachmentReference,
	existing []attachmentRuntime.AttachmentHandle,
) ([]attachmentRuntime.AttachmentHandle, error) {
	if len(references) == 0 {
		return nil, nil
	}
	output := make([]attachmentRuntime.AttachmentHandle, 0, len(references))
	for _, reference := range references {
		var reused *attachmentRuntime.AttachmentHandle
		for index := range existing {
			snapshot, err := s.LoadSnapshot(ctx, existing[index])
			if err != nil {
				return nil, err
			}
			equal, err := sameV2AttachmentReference(
				snapshot.Reference,
				reference,
			)
			if err != nil {
				return nil, err
			}
			if equal {
				handle := existing[index]
				reused = &handle
				break
			}
		}
		if reused != nil {
			output = append(output, *reused)
			continue
		}
		handle, err := s.StoreSnapshot(
			ctx,
			attachmentRuntime.AttachmentStorageOwner{
				Namespace: "session",
				ParentID:  sessionID,
				ItemID:    messageID,
				CreatedAt: createdAt.UTC(),
			},
			attachmentRuntime.AttachmentSnapshot{
				Reference: jsonutil.CloneJSONInValue(reference),
			},
		)
		if err != nil {
			return nil, err
		}
		output = append(output, handle)
	}
	return output, nil
}

func sameV2AttachmentReference(
	left attachmentRuntime.AttachmentReference,
	right attachmentRuntime.AttachmentReference,
) (bool, error) {
	leftRaw, err := jsonutil.MarshalCanonicalObject(left, maximumDocumentBytes)
	if err != nil {
		return false, err
	}
	rightRaw, err := jsonutil.MarshalCanonicalObject(right, maximumDocumentBytes)
	if err != nil {
		return false, err
	}
	return bytes.Equal(leftRaw, rightRaw), nil
}

func (s *Store) baseTurnFromV2(
	ctx context.Context,
	sessionID BaseSessionID,
	value sessionRuntime.Run,
	previous *Turn,
) (Turn, error) {
	defaults, err := canonicalTranslate[BaseSessionConfiguration](
		value.Configuration,
	)
	if err != nil {
		return Turn{}, err
	}
	driver, err := canonicalTranslate[TurnDriverState](value.Driver)
	if err != nil {
		return Turn{}, err
	}
	skillState, err := canonicalTranslate[TurnSkillState](value.SkillSession)
	if err != nil {
		return Turn{}, err
	}
	controls, err := canonicalTranslate[TurnControls](value.Controls)
	if err != nil {
		return Turn{}, err
	}
	limits, err := canonicalTranslate[TurnLimits](value.Limits)
	if err != nil {
		return Turn{}, err
	}
	usage, err := canonicalTranslate[TurnUsage](value.Usage)
	if err != nil {
		return Turn{}, err
	}
	var previousContinuation *Continuation
	if previous != nil {
		previousContinuation = &previous.Continuation
	}
	continuation, err := s.baseContinuationFromV2(
		ctx,
		sessionID,
		value.Continuation,
		previousContinuation,
	)
	if err != nil {
		return Turn{}, err
	}
	modelOperations := make([]ModelOperation, 0, len(value.ModelOperations))
	for _, operation := range value.ModelOperations {
		projected, err := baseModelOperationFromV2(operation)
		if err != nil {
			return Turn{}, err
		}
		modelOperations = append(modelOperations, projected)
	}
	toolCalls, err := canonicalTranslate[[]ToolCall](value.ToolCalls)
	if err != nil {
		return Turn{}, err
	}
	waits, err := canonicalTranslate[[]Wait](value.WaitingRequests)
	if err != nil {
		return Turn{}, err
	}
	apps, err := canonicalTranslate[[]AppInstance](value.Apps)
	if err != nil {
		return Turn{}, err
	}
	outcome, err := canonicalTranslate[*TurnOutcome](value.Outcome)
	if err != nil {
		return Turn{}, err
	}
	requested := make([]ToolCallID, len(value.RequestedCallIDs))
	for index := range value.RequestedCallIDs {
		requested[index] = ToolCallID(value.RequestedCallIDs[index])
	}
	turnSessionID := BaseSessionID(value.SessionID)
	if turnSessionID == "" {
		turnSessionID = sessionID
	}
	return Turn{
		ID:                     TurnID(value.ID),
		SessionID:              turnSessionID,
		ParentTurnID:           TurnID(value.ParentRunID),
		RootTurnID:             TurnID(value.RootRunID),
		Revision:               uint64(value.Revision),
		State:                  TurnState(value.State),
		CreatedAt:              value.CreatedAt,
		UpdatedAt:              value.UpdatedAt,
		Driver:                 driver,
		Defaults:               defaults,
		SkillState:             skillState,
		Controls:               controls,
		Limits:                 limits,
		Usage:                  usage,
		Continuation:           continuation,
		ModelOperations:        modelOperations,
		ToolCalls:              toolCalls,
		Waits:                  waits,
		Apps:                   apps,
		RequestedToolCallIDs:   requested,
		ContinuationRequested:  value.ContinuationRequested,
		ActiveModelOperationID: ModelOperationID(value.ActiveModelOperationID),
		Outcome:                outcome,
		EventSequence:          value.EventSequence,
	}, nil
}

func baseModelOperationFromV2(
	value sessionRuntime.ModelOperation,
) (ModelOperation, error) {
	defaults, err := canonicalTranslate[BaseSessionConfiguration](
		value.Request.Configuration,
	)
	if err != nil {
		return ModelOperation{}, err
	}
	preparation, err := canonicalTranslate[ModelPreparation](value.Preparation)
	if err != nil {
		return ModelOperation{}, err
	}
	errorValue, err := canonicalTranslate[*OperationError](value.Error)
	if err != nil {
		return ModelOperation{}, err
	}
	protocolOutputs, err := canonicalV2RawSlice(value.ProtocolOutputs)
	if err != nil {
		return ModelOperation{}, err
	}
	debugDetails, err := canonicalV2Raw(value.DebugDetails)
	if err != nil {
		return ModelOperation{}, err
	}
	metadata, err := canonicalV2Raw(value.Metadata)
	if err != nil {
		return ModelOperation{}, err
	}
	runtimeMetadata, err := canonicalV2Raw(value.RuntimeMetadata)
	if err != nil {
		return ModelOperation{}, err
	}
	history := make([]MessageID, len(value.Request.History))
	for index := range value.Request.History {
		history[index] = MessageID(value.Request.History[index].ID)
	}
	toolCalls := make([]ToolCallID, len(value.ToolCallIDs))
	for index := range value.ToolCallIDs {
		toolCalls[index] = ToolCallID(value.ToolCallIDs[index])
	}
	return ModelOperation{
		ID:                   ModelOperationID(value.ID),
		State:                ModelOperationState(value.State),
		StartedAt:            value.StartedAt,
		FinishedAt:           value.FinishedAt,
		Automatic:            value.Automatic,
		Defaults:             defaults,
		HistoryMessageIDs:    history,
		CurrentMessageID:     MessageID(value.Request.Current.ID),
		ContinuationRevision: uint64(value.Request.ContinuationRevision),
		StreamedText:         value.StreamedText,
		StreamedThinking:     value.StreamedThinking,
		ProtocolOutputs:      protocolOutputs,
		ToolCallIDs:          toolCalls,
		Error:                errorValue,
		Preparation:          preparation,
		Usable:               value.Usable,
		Usage:                jsonutil.CloneJSONInValue(value.Usage),
		DebugDetails:         debugDetails,
		DebugDetailsError:    value.DebugDetailsError,
		Metadata:             metadata,
		RuntimeMetadata:      runtimeMetadata,
	}, nil
}

func (s *Store) baseContinuationFromV2(
	ctx context.Context,
	sessionID BaseSessionID,
	value sessionRuntime.ContinuationInput,
	previous *Continuation,
) (Continuation, error) {
	var defaults *BaseSessionConfiguration
	if value.Configuration != nil {
		converted, err := canonicalTranslate[BaseSessionConfiguration](
			*value.Configuration,
		)
		if err != nil {
			return Continuation{}, err
		}
		defaults = &converted
	}
	appContext, err := canonicalTranslate[[]AppContext](value.MCPAppContext)
	if err != nil {
		return Continuation{}, err
	}
	metadata, err := canonicalV2Raw(value.Metadata)
	if err != nil {
		return Continuation{}, err
	}
	existing := []attachmentRuntime.AttachmentHandle(nil)
	if previous != nil {
		existing = previous.Attachments
	}
	attachments, err := s.captureV2AttachmentHandles(
		ctx,
		string(sessionID),
		value.MessageID,
		value.MessageCreatedAt,
		value.Attachments,
		existing,
	)
	if err != nil {
		return Continuation{}, err
	}
	return Continuation{
		Revision:         uint64(value.Revision),
		ConsumedRevision: uint64(value.ConsumedRevision),
		MessageID:        MessageID(value.MessageID),
		MessageCreatedAt: value.MessageCreatedAt,
		Text:             value.Text,
		Attachments:      attachments,
		AppContext:       appContext,
		Defaults:         defaults,
		Metadata:         metadata,
		UpdatedAt:        value.UpdatedAt,
	}, nil
}

func projectV2Session(
	ctx context.Context,
	store *Store,
	value BaseSession,
) (sessionRuntime.Session, error) {
	defaults, err := canonicalTranslate[sessionRuntime.SessionConfiguration](
		value.Defaults,
	)
	if err != nil {
		return sessionRuntime.Session{}, err
	}
	messages, byID, err := projectV2Conversation(ctx, store, value.Conversation)
	if err != nil {
		return sessionRuntime.Session{}, err
	}
	_ = byID
	runIDs := make([]sessionRuntime.RunID, len(value.Turns))
	for index := range value.Turns {
		runIDs[index] = sessionRuntime.RunID(value.Turns[index].ID)
	}
	return sessionRuntime.Session{
		ID:            sessionRuntime.SessionID(value.ID),
		Revision:      sessionRuntime.Revision(value.Revision),
		Title:         value.Title,
		CreatedAt:     value.CreatedAt,
		UpdatedAt:     value.UpdatedAt,
		Configuration: defaults,
		Transcript:    messages,
		RunIDs:        runIDs,
		EventSequence: value.EventSequence,
	}, nil
}

func projectV2Conversation(
	ctx context.Context,
	store *Store,
	value Conversation,
) ([]sessionRuntime.TranscriptMessage, map[MessageID]sessionRuntime.TranscriptMessage, error) {
	output := make([]sessionRuntime.TranscriptMessage, 0, len(value.Messages))
	byID := make(map[MessageID]sessionRuntime.TranscriptMessage, len(value.Messages))
	for _, message := range value.Messages {
		projected, err := projectV2ConversationMessage(ctx, store, message)
		if err != nil {
			return nil, nil, err
		}
		output = append(output, projected)
		byID[message.ID] = projected
	}
	return output, byID, nil
}

func projectV2ConversationMessage(
	ctx context.Context,
	store *Store,
	value ConversationMessage,
) (sessionRuntime.TranscriptMessage, error) {
	attachments, err := projectV2AttachmentReferences(ctx, store, value.Attachments)
	if err != nil {
		return sessionRuntime.TranscriptMessage{}, err
	}
	toolResults, err := canonicalTranslate[[]sessionRuntime.ToolResult](
		value.ToolResults,
	)
	if err != nil {
		return sessionRuntime.TranscriptMessage{}, err
	}
	appContext, err := canonicalTranslate[[]sessionRuntime.AppContextUpdate](
		value.AppContext,
	)
	if err != nil {
		return sessionRuntime.TranscriptMessage{}, err
	}
	errorValue, err := canonicalTranslate[*sessionRuntime.OperationError](
		value.Error,
	)
	if err != nil {
		return sessionRuntime.TranscriptMessage{}, err
	}
	return sessionRuntime.TranscriptMessage{
		ID:                  string(value.ID),
		CreatedAt:           value.CreatedAt,
		Role:                sessionRuntime.MessageRole(value.Role),
		Status:              value.Status,
		Text:                value.Text,
		Attachments:         attachments,
		AttachmentsHydrated: value.AttachmentsHydrated,
		ProtocolInputs:      cloneV2RawSlice(value.ProtocolInputs),
		ProtocolOutputs:     cloneV2RawSlice(value.ProtocolOutputs),
		ToolResults:         toolResults,
		MCPAppContext:       appContext,
		InjectedContext:     append([]string(nil), value.InjectedContext...),
		OperationID:         sessionRuntime.OperationID(value.ModelOperationID),
		Error:               errorValue,
		Metadata:            cloneV2Raw(value.Metadata),
		RuntimeMetadata:     cloneV2Raw(value.RuntimeMetadata),
	}, nil
}

func projectV2AttachmentReferences(
	ctx context.Context,
	store *Store,
	handles []attachmentRuntime.AttachmentHandle,
) ([]attachmentRuntime.AttachmentReference, error) {
	if len(handles) == 0 {
		return nil, nil
	}
	output := make([]attachmentRuntime.AttachmentReference, 0, len(handles))
	for _, handle := range handles {
		snapshot, err := store.LoadSnapshot(ctx, handle)
		if err != nil {
			return nil, err
		}
		output = append(
			output,
			jsonutil.CloneJSONInValue(snapshot.Reference),
		)
	}
	return output, nil
}

func projectV2Turn(
	ctx context.Context,
	store *Store,
	session BaseSession,
	value Turn,
) (sessionRuntime.Run, error) {
	defaults, err := canonicalTranslate[sessionRuntime.SessionConfiguration](
		value.Defaults,
	)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	driver, err := canonicalTranslate[sessionRuntime.DriverState](value.Driver)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	skillState, err := canonicalTranslate[sessionRuntime.SkillSessionState](
		value.SkillState,
	)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	controls, err := canonicalTranslate[sessionRuntime.AutomationControls](
		value.Controls,
	)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	limits, err := canonicalTranslate[sessionRuntime.RunLimits](value.Limits)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	usage, err := canonicalTranslate[sessionRuntime.RunUsage](value.Usage)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	_, messages, err := projectV2Conversation(ctx, store, session.Conversation)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	continuation, err := projectV2Continuation(ctx, store, value.Continuation)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	modelOperations := make([]sessionRuntime.ModelOperation, 0, len(value.ModelOperations))
	for _, operation := range value.ModelOperations {
		projected, err := projectV2ModelOperation(operation, messages)
		if err != nil {
			return sessionRuntime.Run{}, err
		}
		modelOperations = append(modelOperations, projected)
	}
	toolCalls, err := canonicalTranslate[[]sessionRuntime.ToolCall](value.ToolCalls)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	waits, err := canonicalTranslate[[]sessionRuntime.WaitingRequest](value.Waits)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	apps, err := canonicalTranslate[[]sessionRuntime.AppInstance](value.Apps)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	outcome, err := projectV2TurnOutcome(value.Outcome)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	requested := make([]sessionRuntime.ToolCallID, len(value.RequestedToolCallIDs))
	for index := range value.RequestedToolCallIDs {
		requested[index] = sessionRuntime.ToolCallID(value.RequestedToolCallIDs[index])
	}
	return sessionRuntime.Run{
		ID:                     sessionRuntime.RunID(value.ID),
		SessionID:              sessionRuntime.SessionID(session.ID),
		ParentRunID:            sessionRuntime.RunID(value.ParentTurnID),
		RootRunID:              sessionRuntime.RunID(value.RootTurnID),
		Revision:               sessionRuntime.Revision(value.Revision),
		State:                  sessionRuntime.RunState(value.State),
		CreatedAt:              value.CreatedAt,
		UpdatedAt:              value.UpdatedAt,
		Driver:                 driver,
		Configuration:          defaults,
		SkillSession:           skillState,
		Controls:               controls,
		Limits:                 limits,
		Usage:                  usage,
		Continuation:           continuation,
		ModelOperations:        modelOperations,
		ToolCalls:              toolCalls,
		WaitingRequests:        waits,
		Apps:                   apps,
		RequestedCallIDs:       requested,
		ContinuationRequested:  value.ContinuationRequested,
		ActiveModelOperationID: sessionRuntime.OperationID(value.ActiveModelOperationID),
		Outcome:                outcome,
		EventSequence:          value.EventSequence,
	}, nil
}

func projectV2ModelOperation(
	value ModelOperation,
	messages map[MessageID]sessionRuntime.TranscriptMessage,
) (sessionRuntime.ModelOperation, error) {
	defaults, err := canonicalTranslate[sessionRuntime.SessionConfiguration](
		value.Defaults,
	)
	if err != nil {
		return sessionRuntime.ModelOperation{}, err
	}
	preparation, err := canonicalTranslate[sessionRuntime.OperationPreparation](
		value.Preparation,
	)
	if err != nil {
		return sessionRuntime.ModelOperation{}, err
	}
	errorValue, err := canonicalTranslate[*sessionRuntime.OperationError](
		value.Error,
	)
	if err != nil {
		return sessionRuntime.ModelOperation{}, err
	}
	history := make([]sessionRuntime.TranscriptMessage, 0, len(value.HistoryMessageIDs))
	for _, id := range value.HistoryMessageIDs {
		message, found := messages[id]
		if !found {
			return sessionRuntime.ModelOperation{}, fmt.Errorf(
				"%w: model operation history message %q is unavailable",
				ErrInvalidDocument,
				id,
			)
		}
		history = append(history, jsonutil.CloneJSONInValue(message))
	}
	current, found := messages[value.CurrentMessageID]
	if !found {
		return sessionRuntime.ModelOperation{}, fmt.Errorf(
			"%w: model operation current message %q is unavailable",
			ErrInvalidDocument,
			value.CurrentMessageID,
		)
	}
	toolCalls := make([]sessionRuntime.ToolCallID, len(value.ToolCallIDs))
	for index := range value.ToolCallIDs {
		toolCalls[index] = sessionRuntime.ToolCallID(value.ToolCallIDs[index])
	}
	return sessionRuntime.ModelOperation{
		ID:         sessionRuntime.OperationID(value.ID),
		State:      sessionRuntime.OperationState(value.State),
		StartedAt:  value.StartedAt,
		FinishedAt: value.FinishedAt,
		Automatic:  value.Automatic,
		Request: sessionRuntime.ModelOperationInput{
			Configuration:        defaults,
			History:              history,
			Current:              jsonutil.CloneJSONInValue(current),
			ContinuationRevision: sessionRuntime.Revision(value.ContinuationRevision),
		},
		StreamedText:      value.StreamedText,
		StreamedThinking:  value.StreamedThinking,
		ProtocolOutputs:   cloneV2RawSlice(value.ProtocolOutputs),
		ToolCallIDs:       toolCalls,
		Error:             errorValue,
		Preparation:       preparation,
		Usable:            value.Usable,
		Usage:             jsonutil.CloneJSONInValue(value.Usage),
		DebugDetails:      cloneV2Raw(value.DebugDetails),
		DebugDetailsError: value.DebugDetailsError,
		Metadata:          cloneV2Raw(value.Metadata),
		RuntimeMetadata:   cloneV2Raw(value.RuntimeMetadata),
	}, nil
}

func projectV2Continuation(
	ctx context.Context,
	store *Store,
	value Continuation,
) (sessionRuntime.ContinuationInput, error) {
	var defaults *sessionRuntime.SessionConfiguration
	if value.Defaults != nil {
		converted, err := canonicalTranslate[sessionRuntime.SessionConfiguration](
			*value.Defaults,
		)
		if err != nil {
			return sessionRuntime.ContinuationInput{}, err
		}
		defaults = &converted
	}
	attachments, err := projectV2AttachmentReferences(
		ctx,
		store,
		value.Attachments,
	)
	if err != nil {
		return sessionRuntime.ContinuationInput{}, err
	}
	appContext, err := canonicalTranslate[[]sessionRuntime.AppContextUpdate](
		value.AppContext,
	)
	if err != nil {
		return sessionRuntime.ContinuationInput{}, err
	}
	return sessionRuntime.ContinuationInput{
		Revision:         sessionRuntime.Revision(value.Revision),
		ConsumedRevision: sessionRuntime.Revision(value.ConsumedRevision),
		MessageID:        string(value.MessageID),
		MessageCreatedAt: value.MessageCreatedAt,
		Text:             value.Text,
		Attachments:      attachments,
		MCPAppContext:    appContext,
		Configuration:    defaults,
		Metadata:         cloneV2Raw(value.Metadata),
		UpdatedAt:        value.UpdatedAt,
	}, nil
}

func projectV2TurnOutcome(
	value *TurnOutcome,
) (*sessionRuntime.RunOutcome, error) {
	return canonicalTranslate[*sessionRuntime.RunOutcome](value)
}

func projectV2SessionListItem(value BaseSession) V2SessionListItem {
	active := make([]sessionRuntime.RunID, 0)
	for _, turn := range value.Turns {
		if !turnTerminal(turn.State) {
			active = append(active, sessionRuntime.RunID(turn.ID))
		}
	}
	return V2SessionListItem{
		ID:           sessionRuntime.SessionID(value.ID),
		Revision:     sessionRuntime.Revision(value.Revision),
		Title:        value.Title,
		CreatedAt:    value.CreatedAt,
		ModifiedAt:   value.UpdatedAt,
		RunCount:     len(value.Turns),
		ActiveRunIDs: active,
	}
}
