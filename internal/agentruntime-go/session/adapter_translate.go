package session

import (
	"errors"
	"fmt"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func baseCommandMetaFromV2(meta CommandMeta) basesession.CommandMeta {
	out := basesession.CommandMeta{
		ID: meta.ID,
	}
	if meta.ExpectedSessionRevision != nil {
		v := (*meta.ExpectedSessionRevision)
		out.ExpectedSessionRevision = &v
	}
	if meta.ExpectedRunRevision != nil {
		v := (*meta.ExpectedRunRevision)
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
	for _, override := range cfg.Tools {
		converted := basesession.ToolOverride{
			Key:  override.Key,
			Mode: override.Mode,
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
					ExpectedRevision: art.ExpectedRevision,
					ExpectedDigest:   art.ExpectedDigest,
				},
				AutoExecute:   autoExecute,
				UserArguments: override.Value.UserArguments.Clone(),
			}
		}
		out.Tools = append(out.Tools, converted)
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
				Mode: override.Mode,
			}
			if override.Value != nil {
				art := basesession.ArtifactSelection{
					RootID:           override.Value.Artifact.RootID,
					ArtifactID:       override.Value.Artifact.ArtifactID,
					ExpectedRevision: override.Value.Artifact.ExpectedRevision,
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
					UserArguments: override.Value.UserArguments.Clone(),
				}
			}
			out.Tools = append(out.Tools, converted)
		}
	}

	return out, nil
}

func baseUserInputFromV2(input UserInput) (basesession.UserInput, error) {
	return basesession.UserInput{
		MessageID:            basesession.MessageID(input.MessageID),
		MessageCreatedAt:     input.MessageCreatedAt,
		Text:                 input.Text,
		AttachmentReferences: jsonutil.CloneJSONInValue(input.Attachments),
		AppContext:           jsonutil.CloneJSONInValue(input.MCPAppContext),
		Metadata:             input.Metadata.Clone(),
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
		MCPAppContext:    jsonutil.CloneJSONInValue(input.AppContext),
		Metadata:         input.Metadata.Clone(),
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
	return basesession.Continuation{
		Revision:             input.Revision,
		ConsumedRevision:     input.ConsumedRevision,
		MessageID:            basesession.MessageID(input.MessageID),
		MessageCreatedAt:     input.MessageCreatedAt,
		Text:                 input.Text,
		AttachmentReferences: jsonutil.CloneJSONInValue(input.Attachments),
		AppContext:           jsonutil.CloneJSONInValue(input.MCPAppContext),
		Defaults:             defaults,
		Metadata:             input.Metadata.Clone(),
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
		Revision:         input.Revision,
		ConsumedRevision: input.ConsumedRevision,
		MessageID:        string(input.MessageID),
		MessageCreatedAt: input.MessageCreatedAt,
		Text:             input.Text,
		Attachments:      refs,
		MCPAppContext:    jsonutil.CloneJSONInValue(input.AppContext),
		Configuration:    cfg,
		Metadata:         input.Metadata.Clone(),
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
	toolResults, _ := jsonutil.TranslateJSON[[]basesession.ToolResult](msg.ToolResults)
	return TranscriptMessage{
		ID:                  string(msg.ID),
		CreatedAt:           msg.CreatedAt,
		Role:                msg.Role,
		Status:              msg.Status,
		Text:                msg.Text,
		Attachments:         refs,
		AttachmentsHydrated: msg.AttachmentsHydrated,
		ProtocolInputs:      jsonutil.CloneJSONInValue(msg.ProtocolInputs),
		ProtocolOutputs:     jsonutil.CloneJSONInValue(msg.ProtocolOutputs),
		ToolResults:         toolResults,
		MCPAppContext:       jsonutil.CloneJSONInValue(msg.AppContext),
		InjectedContext:     append([]string(nil), msg.InjectedContext...),
		OperationID:         msg.ModelOperationID,
		Error:               jsonutil.CloneJSONInValue(msg.Error),
		Metadata:            msg.Metadata.Clone(),
		RuntimeMetadata:     msg.RuntimeMetadata.Clone(),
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
	prep, err := jsonutil.TranslateJSON[basesession.OperationPreparation](op.Preparation)
	if err != nil {
		return ModelOperation{}, err
	}
	toolCallIDs := make([]basesession.ToolCallID, len(op.ToolCallIDs))
	copy(toolCallIDs, op.ToolCallIDs)
	return ModelOperation{
		ID:         op.ID,
		State:      op.State,
		StartedAt:  op.StartedAt,
		FinishedAt: op.FinishedAt,
		Automatic:  op.Automatic,
		Request: ModelOperationInput{
			Configuration:        cfg,
			History:              v2TranscriptMessagesFromBase(op.History),
			Current:              v2TranscriptMessageFromBase(op.Current),
			ContinuationRevision: op.ContinuationRevision,
		},
		StreamedText:      op.StreamedText,
		StreamedThinking:  op.StreamedThinking,
		ProtocolOutputs:   op.ProtocolOutputs,
		ToolCallIDs:       toolCallIDs,
		Error:             jsonutil.CloneJSONInValue(op.Error),
		Preparation:       prep,
		Usable:            op.Usable,
		Usage:             jsonutil.CloneJSONInValue(op.Usage),
		DebugDetails:      op.DebugDetails,
		DebugDetailsError: op.DebugDetailsError,
		Metadata:          op.Metadata,
		RuntimeMetadata:   op.RuntimeMetadata,
	}, nil
}

func v2AppInstanceFromBase(app basesession.AppInstance) basesession.AppInstance {
	views := make([]basesession.AppViewID, len(app.Views))
	copy(views, app.Views)
	var route *basesession.AppRoute
	if app.Route != nil {
		route = &basesession.AppRoute{
			ServerID:    app.Route.ServerID,
			ResourceURI: app.Route.ResourceURI,
			Binding: basesession.ToolBinding{
				Kind: app.Route.Binding.Kind,
				Data: app.Route.Binding.Data,
			},
		}
	}
	return basesession.AppInstance{
		ID:                app.ID,
		SessionID:         app.SessionID,
		TurnID:            app.TurnID,
		OriginOperationID: app.OriginOperationID,
		OriginToolCallID:  app.OriginToolCallID,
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
	controls, err := jsonutil.TranslateJSON[basesession.AutomationControls](turn.Controls)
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
	toolCalls, err := jsonutil.TranslateJSON[[]basesession.ToolCall](turn.ToolCalls)
	if err != nil {
		return Run{}, err
	}
	waits, err := jsonutil.TranslateJSON[[]basesession.Wait](turn.Waits)
	if err != nil {
		return Run{}, err
	}
	apps := make([]basesession.AppInstance, len(turn.Apps))
	for i := range turn.Apps {
		apps[i] = v2AppInstanceFromBase(turn.Apps[i])
	}
	requested := make([]basesession.ToolCallID, len(turn.RequestedToolCallIDs))
	copy(requested, turn.RequestedToolCallIDs)
	return Run{
		ID:                     turn.ID,
		SessionID:              turn.SessionID,
		ParentTurnID:           turn.ParentTurnID,
		RootTurnID:             turn.RootTurnID,
		Revision:               turn.Revision,
		State:                  turn.State,
		CreatedAt:              turn.CreatedAt,
		UpdatedAt:              turn.UpdatedAt,
		Driver:                 jsonutil.CloneJSONInValue(turn.Driver),
		Configuration:          cfg,
		SkillSession:           jsonutil.CloneJSONInValue(turn.SkillState),
		Controls:               controls,
		Limits:                 jsonutil.CloneJSONInValue(turn.Limits),
		Usage:                  jsonutil.CloneJSONInValue(turn.Usage),
		Continuation:           continuation,
		ModelOperations:        ops,
		ToolCalls:              toolCalls,
		WaitingRequests:        waits,
		Apps:                   apps,
		RequestedCallIDs:       requested,
		ContinuationRequested:  turn.ContinuationRequested,
		ActiveModelOperationID: turn.ActiveModelOperationID,
		Outcome:                jsonutil.CloneJSONInValue(turn.Outcome),
		EventSequence:          turn.EventSequence,
	}, nil
}

func v2SessionFromBase(value basesession.Session) (Session, error) {
	cfg, err := v2ConfigurationFromBase(value.Defaults)
	if err != nil {
		return Session{}, err
	}
	turnIDs := make([]basesession.TurnID, len(value.Turns))
	for i := range value.Turns {
		turnIDs[i] = value.Turns[i].ID
	}
	return Session{
		ID:            value.ID,
		Revision:      value.Revision,
		Title:         value.Title,
		CreatedAt:     value.CreatedAt,
		UpdatedAt:     value.UpdatedAt,
		Configuration: cfg,
		Transcript:    v2TranscriptMessagesFromBase(value.Conversation.Messages),
		TurnIDs:       turnIDs,
		EventSequence: value.EventSequence,
	}, nil
}

func v2CommandReceiptFromBase(receipt *basesession.CommandReceipt) *CommandReceipt {
	if receipt == nil {
		return nil
	}
	ops := make([]basesession.ModelOperationID, len(receipt.OperationIDs))
	copy(ops, receipt.OperationIDs)
	calls := make([]basesession.ToolCallID, len(receipt.ToolCallIDs))
	copy(calls, receipt.ToolCallIDs)
	waits := make([]basesession.WaitID, len(receipt.WaitIDs))
	copy(waits, receipt.WaitIDs)
	activeCalls := make([]basesession.ToolCallID, len(receipt.AlreadyActiveToolCallIDs))
	copy(activeCalls, receipt.AlreadyActiveToolCallIDs)
	var prepFailure *basesession.OperationPreparationFailureDetails
	if receipt.PreparationFailure != nil {
		res, _ := jsonutil.TranslateJSON[basesession.OperationResolutionSummary](receipt.PreparationFailure.Resolution)
		prepFailure = &basesession.OperationPreparationFailureDetails{
			Code:       receipt.PreparationFailure.Code,
			Message:    receipt.PreparationFailure.Message,
			Resolution: res,
		}
	}
	return &CommandReceipt{
		CommandID:                receipt.CommandID,
		Accepted:                 receipt.Accepted,
		Duplicate:                receipt.Duplicate,
		SessionID:                receipt.SessionID,
		TurnID:                   receipt.TurnID,
		SessionRevision:          receipt.SessionRevision,
		RunRevision:              receipt.TurnRevision,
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
		SessionID:     event.SessionID,
		TurnID:        event.TurnID,
		Sequence:      event.Sequence,
		RunSequence:   event.TurnSequence,
		CommandID:     event.CommandID,
		OperationID:   event.OperationID,
		ToolCallID:    event.ToolCallID,
		ToolAttemptID: event.ToolAttemptID,
		WaitID:        event.WaitID,
		Kind:          kind,
		At:            event.At,
		Data:          jsonutil.CanonicalValue(data).Clone(),
	}
}
