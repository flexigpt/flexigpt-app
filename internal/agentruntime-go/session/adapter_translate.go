package session

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func baseCommandMetaFromV2(meta CommandMeta) basesession.CommandMeta {
	out := basesession.CommandMeta{
		ID: basesession.CommandID(meta.ID),
	}
	if meta.ExpectedSessionRevision != nil {
		v := basesession.Revision(*meta.ExpectedSessionRevision)
		out.ExpectedSessionRevision = &v
	}
	if meta.ExpectedRunRevision != nil {
		v := basesession.Revision(*meta.ExpectedRunRevision)
		out.ExpectedTurnRevision = &v
	}
	return out
}

func baseConfigurationFromV2(
	cfg SessionConfiguration,
) (basesession.SessionConfiguration, error) {
	withoutTools := cfg
	withoutTools.Tools = nil
	out, err := jsonutil.TranslateJSON[basesession.SessionConfiguration](withoutTools)
	if err != nil {
		return basesession.SessionConfiguration{}, err
	}

	if len(cfg.Tools) != 0 {
		out.Tools = make([]basesession.ToolOverride, 0, len(cfg.Tools))
		for _, override := range cfg.Tools {
			converted := basesession.ToolOverride{
				Key:  override.Key,
				Mode: basesession.CollectionOverrideMode(override.Mode),
			}
			if override.Value != nil {
				if override.Value.Capability.Direct != nil {
					return basesession.SessionConfiguration{}, fmt.Errorf(
						"direct capability selection %q is not supported; select a source-backed tool artifact",
						override.Value.Capability.Direct.Name,
					)
				}
				if override.Value.Capability.Artifact == nil {
					return basesession.SessionConfiguration{}, errors.New(
						"tool override requires an artifact selection",
					)
				}
				arguments, argumentErr := jsonutil.CanonicalValueFrom(
					override.Value.UserArguments,
				)
				if argumentErr != nil {
					return basesession.SessionConfiguration{}, argumentErr
				}
				art := override.Value.Capability.Artifact
				var autoExecute *bool
				if override.Value.AutoExecute != nil {
					v := *override.Value.AutoExecute
					autoExecute = &v
				}
				converted.Value = &basesession.ToolSelectionIntent{
					Key: override.Value.Key,
					Artifact: basesession.ArtifactSelection{
						RootID:           art.RootID,
						ArtifactID:       art.ArtifactID,
						ExpectedRevision: uint64(art.ExpectedRevision),
						ExpectedDigest:   art.ExpectedDigest,
					},
					AutoExecute:   autoExecute,
					UserArguments: arguments,
				}
			}
			out.Tools = append(out.Tools, converted)
		}
	}

	return out, nil
}

func v2ConfigurationFromBase(
	cfg basesession.SessionConfiguration,
) (SessionConfiguration, error) {
	withoutTools := cfg
	withoutTools.Tools = nil
	out, err := jsonutil.TranslateJSON[SessionConfiguration](withoutTools)
	if err != nil {
		return SessionConfiguration{}, err
	}

	if len(cfg.Tools) != 0 {
		out.Tools = make([]ToolOverride, 0, len(cfg.Tools))
		for _, override := range cfg.Tools {
			converted := ToolOverride{
				Key:  override.Key,
				Mode: CollectionOverrideMode(override.Mode),
			}
			if override.Value != nil {
				art := ArtifactSelection{
					RootID:           override.Value.Artifact.RootID,
					ArtifactID:       override.Value.Artifact.ArtifactID,
					ExpectedRevision: Revision(override.Value.Artifact.ExpectedRevision),
					ExpectedDigest:   override.Value.Artifact.ExpectedDigest,
				}
				var autoExecute *bool
				if override.Value.AutoExecute != nil {
					v := *override.Value.AutoExecute
					autoExecute = &v
				}
				converted.Value = &ToolSelectionIntent{
					Key: override.Value.Key,
					Capability: CapabilitySelection{
						Artifact: &art,
					},
					AutoExecute:   autoExecute,
					UserArguments: jsonutil.RawMessageFromCanonical(override.Value.UserArguments),
				}
			}
			out.Tools = append(out.Tools, converted)
		}
	}

	return out, nil
}

func baseAppContextUpdateFromV2(
	update AppContextUpdate,
) (basesession.AppContextUpdate, error) {
	var structured jsonutil.CanonicalValue
	if len(bytes.TrimSpace(update.StructuredContent)) != 0 {
		val, err := jsonutil.CanonicalValueFrom(update.StructuredContent)
		if err != nil {
			return basesession.AppContextUpdate{}, err
		}
		structured = val
	}
	content := make([]basesession.AppContextContent, len(update.Content))
	for i, item := range update.Content {
		content[i] = basesession.AppContextContent{
			Type:        item.Type,
			Text:        item.Text,
			URI:         item.URI,
			Name:        item.Name,
			Description: item.Description,
			MIMEType:    item.MIMEType,
			Data:        append([]byte(nil), item.Data...),
			DisplayName: item.DisplayName,
		}
	}
	return basesession.AppContextUpdate{
		AppInstanceID:          basesession.AppInstanceID(update.AppInstanceID),
		ViewID:                 basesession.AppViewID(update.ViewID),
		ServerID:               update.ServerID,
		ResourceURI:            update.ResourceURI,
		Content:                content,
		StructuredContent:      structured,
		UpdatedAt:              update.UpdatedAt,
		ServerDisplayName:      update.ServerDisplayName,
		AppDisplayName:         update.AppDisplayName,
		ContextLabel:           update.ContextLabel,
		StructuredContentLabel: update.StructuredContentLabel,
	}, nil
}

func baseAppContextUpdatesFromV2(
	updates []AppContextUpdate,
) ([]basesession.AppContextUpdate, error) {
	if len(updates) == 0 {
		return nil, nil
	}
	out := make([]basesession.AppContextUpdate, len(updates))
	for i := range updates {
		converted, err := baseAppContextUpdateFromV2(updates[i])
		if err != nil {
			return nil, err
		}
		out[i] = converted
	}
	return out, nil
}

func v2AppContextUpdateFromBase(update basesession.AppContextUpdate) AppContextUpdate {
	content := make([]AppContextContent, len(update.Content))
	for i, item := range update.Content {
		content[i] = AppContextContent{
			Type:        item.Type,
			Text:        item.Text,
			URI:         item.URI,
			Name:        item.Name,
			Description: item.Description,
			MIMEType:    item.MIMEType,
			Data:        append([]byte(nil), item.Data...),
			DisplayName: item.DisplayName,
		}
	}
	var structured json.RawMessage
	if len(update.StructuredContent) != 0 {
		structured = jsonutil.RawMessageFromCanonical(
			update.StructuredContent,
		)
	}
	return AppContextUpdate{
		AppInstanceID:          AppInstanceID(update.AppInstanceID),
		ViewID:                 AppViewID(update.ViewID),
		ServerID:               update.ServerID,
		ResourceURI:            update.ResourceURI,
		Content:                content,
		StructuredContent:      structured,
		UpdatedAt:              update.UpdatedAt,
		ServerDisplayName:      update.ServerDisplayName,
		AppDisplayName:         update.AppDisplayName,
		ContextLabel:           update.ContextLabel,
		StructuredContentLabel: update.StructuredContentLabel,
	}
}

func v2AppContextUpdatesFromBase(
	updates []basesession.AppContextUpdate,
) []AppContextUpdate {
	if len(updates) == 0 {
		return nil
	}
	out := make([]AppContextUpdate, len(updates))
	for i := range updates {
		out[i] = v2AppContextUpdateFromBase(updates[i])
	}
	return out
}

func baseUserInputFromV2(input UserInput) (basesession.UserInput, error) {
	appCtx, err := baseAppContextUpdatesFromV2(input.MCPAppContext)
	if err != nil {
		return basesession.UserInput{}, err
	}
	metadata, err := jsonutil.CanonicalValueFrom(input.Metadata)
	if err != nil {
		return basesession.UserInput{}, err
	}

	return basesession.UserInput{
		MessageID:            basesession.MessageID(input.MessageID),
		MessageCreatedAt:     input.MessageCreatedAt,
		Text:                 input.Text,
		AttachmentReferences: jsonutil.CloneJSONInValue(input.Attachments),
		AppContext:           appCtx,
		Metadata:             metadata,
	}, nil
}

func v2UserInputFromBase(input basesession.UserInput) UserInput {
	refs := jsonutil.CloneJSONInValue(input.AttachmentReferences)
	if len(refs) == 0 && len(input.Attachments) != 0 {
		refs = v2AttachmentReferencesFromHandles(input.Attachments)
	}
	return UserInput{
		MessageID:        string(input.MessageID),
		MessageCreatedAt: input.MessageCreatedAt,
		Text:             input.Text,
		Attachments:      refs,
		MCPAppContext:    v2AppContextUpdatesFromBase(input.AppContext),
		Metadata:         jsonutil.RawMessageFromCanonical(input.Metadata),
	}
}

func baseContinuationFromV2(input ContinuationInput) (basesession.Continuation, error) {
	var defaults *basesession.SessionConfiguration
	if input.Configuration != nil {
		converted, err := baseConfigurationFromV2(*input.Configuration)
		if err != nil {
			return basesession.Continuation{}, err
		}
		defaults = &converted
	}
	appCtx, err := baseAppContextUpdatesFromV2(input.MCPAppContext)
	if err != nil {
		return basesession.Continuation{}, err
	}
	metadata, err := jsonutil.CanonicalValueFrom(input.Metadata)
	if err != nil {
		return basesession.Continuation{}, err
	}

	return basesession.Continuation{
		Revision:             basesession.Revision(input.Revision),
		ConsumedRevision:     basesession.Revision(input.ConsumedRevision),
		MessageID:            basesession.MessageID(input.MessageID),
		MessageCreatedAt:     input.MessageCreatedAt,
		Text:                 input.Text,
		AttachmentReferences: jsonutil.CloneJSONInValue(input.Attachments),
		AppContext:           appCtx,
		Defaults:             defaults,
		Metadata:             metadata,
		UpdatedAt:            input.UpdatedAt,
	}, nil
}

func v2ContinuationFromBase(input basesession.Continuation) (ContinuationInput, error) {
	var cfg *SessionConfiguration
	if input.Defaults != nil {
		converted, err := v2ConfigurationFromBase(*input.Defaults)
		if err != nil {
			return ContinuationInput{}, err
		}
		cfg = &converted
	}
	refs := jsonutil.CloneJSONInValue(input.AttachmentReferences)
	if len(refs) == 0 && len(input.Attachments) != 0 {
		refs = v2AttachmentReferencesFromHandles(input.Attachments)
	}
	return ContinuationInput{
		Revision:         Revision(input.Revision),
		ConsumedRevision: Revision(input.ConsumedRevision),
		MessageID:        string(input.MessageID),
		MessageCreatedAt: input.MessageCreatedAt,
		Text:             input.Text,
		Attachments:      refs,
		MCPAppContext:    v2AppContextUpdatesFromBase(input.AppContext),
		Configuration:    cfg,
		Metadata:         jsonutil.RawMessageFromCanonical(input.Metadata),
		UpdatedAt:        input.UpdatedAt,
	}, nil
}

func v2AttachmentReferencesFromHandles(
	handles []attachmentRuntime.AttachmentHandle,
) []attachmentRuntime.AttachmentReference {
	if len(handles) == 0 {
		return nil
	}
	out := make([]attachmentRuntime.AttachmentReference, len(handles))
	for i := range handles {
		h := handles[i]
		kind := attachmentRuntime.AttachmentReferenceGeneric
		switch h.Kind {
		case attachmentRuntime.AttachmentFile:
			kind = attachmentRuntime.AttachmentReferenceFile
		case attachmentRuntime.AttachmentImage:
			kind = attachmentRuntime.AttachmentReferenceImage
		case attachmentRuntime.AttachmentURL:
			kind = attachmentRuntime.AttachmentReferenceURL
		default:
		}
		out[i] = attachmentRuntime.AttachmentReference{
			Handle: &h,
			Kind:   kind,
			Label:  h.Label,
			Mode:   string(h.Mode),
		}
	}
	return out
}

func v2TranscriptMessageFromBase(msg basesession.ConversationMessage) TranscriptMessage {
	refs := jsonutil.CloneJSONInValue(msg.AttachmentReferences)
	if len(refs) == 0 && len(msg.Attachments) != 0 {
		refs = v2AttachmentReferencesFromHandles(msg.Attachments)
	}
	toolResults, _ := jsonutil.TranslateJSON[[]ToolResult](msg.ToolResults)
	errVal, _ := jsonutil.TranslateJSON[*OperationError](msg.Error)
	return TranscriptMessage{
		ID:                  string(msg.ID),
		CreatedAt:           msg.CreatedAt,
		Role:                MessageRole(msg.Role),
		Status:              msg.Status,
		Text:                msg.Text,
		Attachments:         refs,
		AttachmentsHydrated: msg.AttachmentsHydrated,
		ProtocolInputs:      jsonutil.RawMessagesFromCanonical(msg.ProtocolInputs),
		ProtocolOutputs:     jsonutil.RawMessagesFromCanonical(msg.ProtocolOutputs),
		ToolResults:         toolResults,
		MCPAppContext:       v2AppContextUpdatesFromBase(msg.AppContext),
		InjectedContext:     append([]string(nil), msg.InjectedContext...),
		OperationID:         OperationID(msg.ModelOperationID),
		Error:               errVal,
		Metadata:            jsonutil.RawMessageFromCanonical(msg.Metadata),
		RuntimeMetadata:     jsonutil.RawMessageFromCanonical(msg.RuntimeMetadata),
	}
}

func v2TranscriptMessagesFromBase(msgs []basesession.ConversationMessage) []TranscriptMessage {
	if len(msgs) == 0 {
		return nil
	}
	out := make([]TranscriptMessage, len(msgs))
	for i := range msgs {
		out[i] = v2TranscriptMessageFromBase(msgs[i])
	}
	return out
}

func v2ModelOperationFromBase(op basesession.ModelOperation) (ModelOperation, error) {
	cfg, err := v2ConfigurationFromBase(op.Defaults)
	if err != nil {
		return ModelOperation{}, err
	}
	prep, err := jsonutil.TranslateJSON[OperationPreparation](op.Preparation)
	if err != nil {
		return ModelOperation{}, err
	}
	errVal, err := jsonutil.TranslateJSON[*OperationError](op.Error)
	if err != nil {
		return ModelOperation{}, err
	}
	toolCallIDs := make([]ToolCallID, len(op.ToolCallIDs))
	for i, id := range op.ToolCallIDs {
		toolCallIDs[i] = ToolCallID(id)
	}
	return ModelOperation{
		ID:         OperationID(op.ID),
		State:      OperationState(op.State),
		StartedAt:  op.StartedAt,
		FinishedAt: op.FinishedAt,
		Automatic:  op.Automatic,
		Request: ModelOperationInput{
			Configuration:        cfg,
			History:              v2TranscriptMessagesFromBase(op.History),
			Current:              v2TranscriptMessageFromBase(op.Current),
			ContinuationRevision: Revision(op.ContinuationRevision),
		},
		StreamedText:      op.StreamedText,
		StreamedThinking:  op.StreamedThinking,
		ProtocolOutputs:   jsonutil.RawMessagesFromCanonical(op.ProtocolOutputs),
		ToolCallIDs:       toolCallIDs,
		Error:             errVal,
		Preparation:       prep,
		Usable:            op.Usable,
		Usage:             jsonutil.CloneJSONInValue(op.Usage),
		DebugDetails:      jsonutil.RawMessageFromCanonical(op.DebugDetails),
		DebugDetailsError: op.DebugDetailsError,
		Metadata:          jsonutil.RawMessageFromCanonical(op.Metadata),
		RuntimeMetadata:   jsonutil.RawMessageFromCanonical(op.RuntimeMetadata),
	}, nil
}

func v2AppInstanceFromBase(app basesession.AppInstance) AppInstance {
	views := make([]AppViewID, len(app.Views))
	for i, v := range app.Views {
		views[i] = AppViewID(v)
	}
	var route *AppRoute
	if app.Route != nil {
		route = &AppRoute{
			ServerID:    app.Route.ServerID,
			ResourceURI: app.Route.ResourceURI,
			Binding: ToolBinding{
				Kind: ToolBindingKind(app.Route.Binding.Kind),
				Data: jsonutil.RawMessageFromCanonical(app.Route.Binding.Data),
			},
		}
	}
	return AppInstance{
		ID:                AppInstanceID(app.ID),
		SessionID:         SessionID(app.SessionID),
		RunID:             RunID(app.TurnID),
		OriginOperationID: OperationID(app.OriginOperationID),
		OriginToolCallID:  ToolCallID(app.OriginToolCallID),
		ServerID:          app.ServerID,
		ResourceURI:       app.ResourceURI,
		CreatedAt:         app.CreatedAt,
		Views:             views,
		Route:             route,
		UnavailableReason: app.UnavailableReason,
	}
}

func v2RunFromBaseTurn(turn basesession.Turn) (Run, error) {
	cfg, err := v2ConfigurationFromBase(turn.Defaults)
	if err != nil {
		return Run{}, err
	}
	driver, err := jsonutil.TranslateJSON[DriverState](turn.Driver)
	if err != nil {
		return Run{}, err
	}
	skillState, err := jsonutil.TranslateJSON[SkillSessionState](turn.SkillState)
	if err != nil {
		return Run{}, err
	}
	controls, err := jsonutil.TranslateJSON[AutomationControls](turn.Controls)
	if err != nil {
		return Run{}, err
	}
	limits, err := jsonutil.TranslateJSON[RunLimits](turn.Limits)
	if err != nil {
		return Run{}, err
	}
	usage, err := jsonutil.TranslateJSON[RunUsage](turn.Usage)
	if err != nil {
		return Run{}, err
	}
	continuation, err := v2ContinuationFromBase(turn.Continuation)
	if err != nil {
		return Run{}, err
	}
	ops := make([]ModelOperation, 0, len(turn.ModelOperations))
	for _, op := range turn.ModelOperations {
		converted, opErr := v2ModelOperationFromBase(op)
		if opErr != nil {
			return Run{}, opErr
		}
		ops = append(ops, converted)
	}
	toolCalls, err := jsonutil.TranslateJSON[[]ToolCall](turn.ToolCalls)
	if err != nil {
		return Run{}, err
	}
	waits, err := jsonutil.TranslateJSON[[]WaitingRequest](turn.Waits)
	if err != nil {
		return Run{}, err
	}
	apps := make([]AppInstance, len(turn.Apps))
	for i := range turn.Apps {
		apps[i] = v2AppInstanceFromBase(turn.Apps[i])
	}
	outcome, err := jsonutil.TranslateJSON[*RunOutcome](turn.Outcome)
	if err != nil {
		return Run{}, err
	}
	requested := make([]ToolCallID, len(turn.RequestedToolCallIDs))
	for i, id := range turn.RequestedToolCallIDs {
		requested[i] = ToolCallID(id)
	}
	return Run{
		ID:                     RunID(turn.ID),
		SessionID:              SessionID(turn.SessionID),
		ParentRunID:            RunID(turn.ParentTurnID),
		RootRunID:              RunID(turn.RootTurnID),
		Revision:               Revision(turn.Revision),
		State:                  RunState(turn.State),
		CreatedAt:              turn.CreatedAt,
		UpdatedAt:              turn.UpdatedAt,
		Driver:                 driver,
		Configuration:          cfg,
		SkillSession:           skillState,
		Controls:               controls,
		Limits:                 limits,
		Usage:                  usage,
		Continuation:           continuation,
		ModelOperations:        ops,
		ToolCalls:              toolCalls,
		WaitingRequests:        waits,
		Apps:                   apps,
		RequestedCallIDs:       requested,
		ContinuationRequested:  turn.ContinuationRequested,
		ActiveModelOperationID: OperationID(turn.ActiveModelOperationID),
		Outcome:                outcome,
		EventSequence:          turn.EventSequence,
	}, nil
}

func v2SessionFromBase(value basesession.Session) (Session, error) {
	cfg, err := v2ConfigurationFromBase(value.Defaults)
	if err != nil {
		return Session{}, err
	}
	runIDs := make([]RunID, len(value.Turns))
	for i := range value.Turns {
		runIDs[i] = RunID(value.Turns[i].ID)
	}
	return Session{
		ID:            SessionID(value.ID),
		Revision:      Revision(value.Revision),
		Title:         value.Title,
		CreatedAt:     value.CreatedAt,
		UpdatedAt:     value.UpdatedAt,
		Configuration: cfg,
		Transcript:    v2TranscriptMessagesFromBase(value.Conversation.Messages),
		RunIDs:        runIDs,
		EventSequence: value.EventSequence,
	}, nil
}

func v2CommandReceiptFromBase(receipt *basesession.CommandReceipt) *CommandReceipt {
	if receipt == nil {
		return nil
	}
	ops := make([]OperationID, len(receipt.OperationIDs))
	for i, id := range receipt.OperationIDs {
		ops[i] = OperationID(id)
	}
	calls := make([]ToolCallID, len(receipt.ToolCallIDs))
	for i, id := range receipt.ToolCallIDs {
		calls[i] = ToolCallID(id)
	}
	waits := make([]WaitID, len(receipt.WaitIDs))
	for i, id := range receipt.WaitIDs {
		waits[i] = WaitID(id)
	}
	activeCalls := make([]ToolCallID, len(receipt.AlreadyActiveToolCallIDs))
	for i, id := range receipt.AlreadyActiveToolCallIDs {
		activeCalls[i] = ToolCallID(id)
	}
	var prepFailure *OperationPreparationFailureDetails
	if receipt.PreparationFailure != nil {
		res, _ := jsonutil.TranslateJSON[OperationResolutionSummary](receipt.PreparationFailure.Resolution)
		prepFailure = &OperationPreparationFailureDetails{
			Code:       receipt.PreparationFailure.Code,
			Message:    receipt.PreparationFailure.Message,
			Resolution: res,
		}
	}
	return &CommandReceipt{
		CommandID:                CommandID(receipt.CommandID),
		Accepted:                 receipt.Accepted,
		Duplicate:                receipt.Duplicate,
		SessionID:                SessionID(receipt.SessionID),
		RunID:                    RunID(receipt.TurnID),
		SessionRevision:          Revision(receipt.SessionRevision),
		RunRevision:              Revision(receipt.TurnRevision),
		OperationIDs:             ops,
		ToolCallIDs:              calls,
		WaitIDs:                  waits,
		AlreadyActiveToolCallIDs: activeCalls,
		StarterText:              receipt.StarterText,
		Message:                  receipt.Message,
		PreparationFailure:       prepFailure,
	}
}

func v2RuntimeEventFromBase(event basesession.RuntimeEvent) RuntimeEvent {
	kind := RuntimeEventKind(event.Kind)
	switch event.Kind {
	case basesession.RuntimeEventTurnAccepted:
		kind = RuntimeEventRunAccepted
	case basesession.RuntimeEventTurnStateChanged:
		kind = RuntimeEventRunStateChanged
	case basesession.RuntimeEventTurnCompleted:
		kind = RuntimeEventRunCompleted
	case basesession.RuntimeEventTurnFailed:
		kind = RuntimeEventRunFailed
	case basesession.RuntimeEventTurnCancelled:
		kind = RuntimeEventRunCancelled
	default:
	}

	data := jsonutil.CloneRaw(event.Data)
	switch event.Kind {
	case basesession.RuntimeEventSessionCreated:
		var baseSess basesession.Session
		if err := jsonutil.DecodeCanonicalInto(event.Data, &baseSess); err == nil {
			if v2Sess, err := v2SessionFromBase(baseSess); err == nil {
				if raw, err := jsonutil.EncodeCanonical(v2Sess); err == nil {
					data = raw
				}
			}
		}
	case basesession.RuntimeEventSessionConfigurationChanged:
		var baseCfg basesession.SessionConfiguration
		if err := jsonutil.DecodeCanonicalInto(event.Data, &baseCfg); err == nil {
			if v2Cfg, err := v2ConfigurationFromBase(baseCfg); err == nil {
				if raw, err := jsonutil.EncodeCanonical(v2Cfg); err == nil {
					data = raw
				}
			}
		}
	case basesession.RuntimeEventAppInstanceCreated:
		var appData basesession.AppInstanceEventData
		if err := jsonutil.DecodeCanonicalInto(event.Data, &appData); err == nil {
			if raw, err := jsonutil.EncodeCanonical(AppInstanceEventData{
				AppInstance: v2AppInstanceFromBase(appData.AppInstance),
			}); err == nil {
				data = raw
			}
		}
	default:
	}

	return RuntimeEvent{
		SessionID:     SessionID(event.SessionID),
		RunID:         RunID(event.TurnID),
		Sequence:      event.Sequence,
		RunSequence:   event.TurnSequence,
		CommandID:     CommandID(event.CommandID),
		OperationID:   OperationID(event.OperationID),
		ToolCallID:    ToolCallID(event.ToolCallID),
		ToolAttemptID: ToolAttemptID(event.ToolAttemptID),
		WaitID:        WaitID(event.WaitID),
		Kind:          kind,
		At:            event.At,
		Data:          data,
	}
}
