package session

import (
	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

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

func baseContinuationFromV2(input ContinuationInput) (basesession.Continuation, error) {
	var defaults *basesession.SessionConfiguration
	if input.Configuration != nil {
		defaults = input.Configuration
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
	var cfg *basesession.SessionConfiguration
	if input.Defaults != nil {
		cfg = input.Defaults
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
			Configuration:        op.Defaults,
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
		Configuration:          turn.Defaults,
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
		Configuration: value.Defaults,
		Transcript:    v2TranscriptMessagesFromBase(value.Conversation.Messages),
		TurnIDs:       turnIDs,
		EventSequence: value.EventSequence,
	}, nil
}
