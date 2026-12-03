package sessionstorev3

import (
	"context"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func projectV2SessionConfiguration(
	value basesession.SessionConfiguration,
) (sessionRuntime.SessionConfiguration, error) {
	withoutTools := value
	withoutTools.Tools = nil
	output, err := jsonutil.TranslateJSON[sessionRuntime.SessionConfiguration](
		withoutTools,
	)
	if err != nil {
		return sessionRuntime.SessionConfiguration{}, err
	}
	if len(value.Tools) != 0 {
		output.Tools = make([]sessionRuntime.ToolOverride, 0, len(value.Tools))
		for _, override := range value.Tools {
			converted := sessionRuntime.ToolOverride{
				Key:  override.Key,
				Mode: sessionRuntime.CollectionOverrideMode(override.Mode),
			}
			if override.Value != nil {
				art := sessionRuntime.ArtifactSelection{
					RootID:           override.Value.Artifact.RootID,
					ArtifactID:       override.Value.Artifact.ArtifactID,
					ExpectedRevision: sessionRuntime.Revision(override.Value.Artifact.ExpectedRevision),
					ExpectedDigest:   override.Value.Artifact.ExpectedDigest,
				}
				var autoExecute *bool
				if override.Value.AutoExecute != nil {
					v := *override.Value.AutoExecute
					autoExecute = &v
				}
				converted.Value = &sessionRuntime.ToolSelectionIntent{
					Key: override.Value.Key,
					Capability: sessionRuntime.CapabilitySelection{
						Artifact: &art,
					},
					AutoExecute:   autoExecute,
					UserArguments: jsonutil.RawMessageFromCanonical(override.Value.UserArguments),
				}
			}
			output.Tools = append(output.Tools, converted)
		}
	}
	return output, nil
}

func projectV2Session(
	ctx context.Context,
	store *Store,
	value basesession.Session,
) (sessionRuntime.Session, error) {
	defaults, err := projectV2SessionConfiguration(value.Defaults)
	if err != nil {
		return sessionRuntime.Session{}, err
	}
	messages, _, err := projectV2Conversation(ctx, store, value.Conversation)
	if err != nil {
		return sessionRuntime.Session{}, err
	}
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
	value basesession.Conversation,
) ([]sessionRuntime.TranscriptMessage, map[basesession.MessageID]sessionRuntime.TranscriptMessage, error) {
	output := make([]sessionRuntime.TranscriptMessage, 0, len(value.Messages))
	byID := make(map[basesession.MessageID]sessionRuntime.TranscriptMessage, len(value.Messages))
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
	value basesession.ConversationMessage,
) (sessionRuntime.TranscriptMessage, error) {
	attachments, err := projectV2AttachmentReferences(ctx, store, value.Attachments)
	if err != nil {
		return sessionRuntime.TranscriptMessage{}, err
	}
	toolResults, err := jsonutil.TranslateJSON[[]sessionRuntime.ToolResult](
		value.ToolResults,
	)
	if err != nil {
		return sessionRuntime.TranscriptMessage{}, err
	}
	appContext, err := jsonutil.TranslateJSON[[]sessionRuntime.AppContextUpdate](
		value.AppContext,
	)
	if err != nil {
		return sessionRuntime.TranscriptMessage{}, err
	}
	errorValue, err := jsonutil.TranslateJSON[*sessionRuntime.OperationError](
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
		ProtocolInputs:      jsonutil.RawMessagesFromCanonical(value.ProtocolInputs),
		ProtocolOutputs:     jsonutil.RawMessagesFromCanonical(value.ProtocolOutputs),
		ToolResults:         toolResults,
		MCPAppContext:       appContext,
		InjectedContext:     append([]string(nil), value.InjectedContext...),
		OperationID:         sessionRuntime.OperationID(value.ModelOperationID),
		Error:               errorValue,
		Metadata:            jsonutil.RawMessageFromCanonical(value.Metadata),
		RuntimeMetadata:     jsonutil.RawMessageFromCanonical(value.RuntimeMetadata),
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
		reference := jsonutil.CloneJSONInValue(snapshot.Reference)
		selected := handle
		if selected.Mode != "" {
			reference.Mode = string(selected.Mode)
		}
		if selected.Label != "" {
			reference.Label = selected.Label
		}
		reference.Handle = &selected
		output = append(
			output,
			reference,
		)
	}
	return output, nil
}

func projectV2Turn(
	ctx context.Context,
	store *Store,
	session basesession.Session,
	value basesession.Turn,
) (sessionRuntime.Run, error) {
	defaults, err := projectV2SessionConfiguration(value.Defaults)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	driver, err := jsonutil.TranslateJSON[sessionRuntime.DriverState](value.Driver)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	skillState, err := jsonutil.TranslateJSON[sessionRuntime.SkillSessionState](
		value.SkillState,
	)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	controls, err := jsonutil.TranslateJSON[sessionRuntime.AutomationControls](
		value.Controls,
	)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	limits, err := jsonutil.TranslateJSON[sessionRuntime.RunLimits](value.Limits)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	usage, err := jsonutil.TranslateJSON[sessionRuntime.RunUsage](value.Usage)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	continuation, err := projectV2Continuation(ctx, store, value.Continuation)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	modelOperations := make([]sessionRuntime.ModelOperation, 0, len(value.ModelOperations))
	for _, operation := range value.ModelOperations {
		projected, err := projectV2ModelOperation(ctx, store, operation)
		if err != nil {
			return sessionRuntime.Run{}, err
		}
		modelOperations = append(modelOperations, projected)
	}
	toolCalls, err := jsonutil.TranslateJSON[[]sessionRuntime.ToolCall](value.ToolCalls)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	waits, err := jsonutil.TranslateJSON[[]sessionRuntime.WaitingRequest](value.Waits)
	if err != nil {
		return sessionRuntime.Run{}, err
	}
	apps := make([]sessionRuntime.AppInstance, 0, len(value.Apps))
	for _, app := range value.Apps {
		views := make([]sessionRuntime.AppViewID, len(app.Views))
		for idx := range app.Views {
			views[idx] = sessionRuntime.AppViewID(app.Views[idx])
		}
		apps = append(apps, sessionRuntime.AppInstance{
			ID:                sessionRuntime.AppInstanceID(app.ID),
			SessionID:         sessionRuntime.SessionID(app.SessionID),
			RunID:             sessionRuntime.RunID(app.TurnID),
			OriginOperationID: sessionRuntime.OperationID(app.OriginOperationID),
			OriginToolCallID:  sessionRuntime.ToolCallID(app.OriginToolCallID),
			ServerID:          app.ServerID,
			ResourceURI:       app.ResourceURI,
			CreatedAt:         app.CreatedAt,
			Views:             views,
			UnavailableReason: app.UnavailableReason,
		})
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
	ctx context.Context,
	store *Store,
	value basesession.ModelOperation,
) (sessionRuntime.ModelOperation, error) {
	defaults, err := projectV2SessionConfiguration(value.Defaults)
	if err != nil {
		return sessionRuntime.ModelOperation{}, err
	}
	preparation, err := jsonutil.TranslateJSON[sessionRuntime.OperationPreparation](
		value.Preparation,
	)
	if err != nil {
		return sessionRuntime.ModelOperation{}, err
	}
	errorValue, err := jsonutil.TranslateJSON[*sessionRuntime.OperationError](
		value.Error,
	)
	if err != nil {
		return sessionRuntime.ModelOperation{}, err
	}
	history := make([]sessionRuntime.TranscriptMessage, 0, len(value.History))
	for _, message := range value.History {
		projected, err := projectV2ConversationMessage(ctx, store, message)
		if err != nil {
			return sessionRuntime.ModelOperation{}, err
		}
		history = append(history, projected)
	}
	current, err := projectV2ConversationMessage(ctx, store, value.Current)
	if err != nil {
		return sessionRuntime.ModelOperation{}, err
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
			Current:              current,
			ContinuationRevision: sessionRuntime.Revision(value.ContinuationRevision),
		},
		StreamedText:      value.StreamedText,
		StreamedThinking:  value.StreamedThinking,
		ProtocolOutputs:   jsonutil.RawMessagesFromCanonical(value.ProtocolOutputs),
		ToolCallIDs:       toolCalls,
		Error:             errorValue,
		Preparation:       preparation,
		Usable:            value.Usable,
		Usage:             jsonutil.CloneJSONInValue(value.Usage),
		DebugDetails:      jsonutil.RawMessageFromCanonical(value.DebugDetails),
		DebugDetailsError: value.DebugDetailsError,
		Metadata:          jsonutil.RawMessageFromCanonical(value.Metadata),
		RuntimeMetadata:   jsonutil.RawMessageFromCanonical(value.RuntimeMetadata),
	}, nil
}

func projectV2Continuation(
	ctx context.Context,
	store *Store,
	value basesession.Continuation,
) (sessionRuntime.ContinuationInput, error) {
	var defaults *sessionRuntime.SessionConfiguration
	if value.Defaults != nil {
		converted, err := projectV2SessionConfiguration(*value.Defaults)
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
	appContext, err := jsonutil.TranslateJSON[[]sessionRuntime.AppContextUpdate](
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
		Metadata:         jsonutil.RawMessageFromCanonical(value.Metadata),
		UpdatedAt:        value.UpdatedAt,
	}, nil
}

func projectV2TurnOutcome(
	value *basesession.TurnOutcome,
) (*sessionRuntime.RunOutcome, error) {
	return jsonutil.TranslateJSON[*sessionRuntime.RunOutcome](value)
}

func projectV2SessionListItem(value basesession.Session) V2SessionListItem {
	active := make([]sessionRuntime.RunID, 0)
	for _, turn := range value.Turns {
		if !turn.State.Terminal() {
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
