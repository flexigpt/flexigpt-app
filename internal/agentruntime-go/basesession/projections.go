package basesession

import (
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// snapshotConversationMessage strips provider replay data. Provider inputs
// can contain materialized attachment text or bytes and are not UI state.
func snapshotConversationMessage(value ConversationMessage) ConversationMessage {
	output := cloneConversationMessage(value)
	output.AttachmentReferences = nil
	output.ProtocolInputs = nil
	output.ProtocolOutputs = nil
	output.RuntimeMetadata = nil
	return output
}

func snapshotTurn(value Turn) Turn {
	output := CloneTurn(value)
	output.Continuation.AttachmentReferences = nil

	for index := range output.Transcript {
		output.Transcript[index] = snapshotConversationMessage(
			output.Transcript[index],
		)
	}
	for index := range output.ModelOperations {
		operation := &output.ModelOperations[index]
		for messageIndex := range operation.History {
			operation.History[messageIndex] = snapshotConversationMessage(
				operation.History[messageIndex],
			)
		}
		operation.Current = snapshotConversationMessage(operation.Current)

		operation.ProtocolOutputs = nil
		operation.DebugDetails = nil
		operation.RuntimeMetadata = nil
		operation.Preparation.RuntimeConfiguration = nil
		operation.Preparation.ProviderInputs = nil
		operation.Preparation.CurrentProviderInputs = nil
	}
	return output
}

func snapshotSession(value Session) Session {
	output := CloneSession(value)
	for index := range output.Conversation.Messages {
		output.Conversation.Messages[index] = snapshotConversationMessage(
			output.Conversation.Messages[index],
		)
	}
	if output.PendingInput != nil {
		output.PendingInput.Input.AttachmentReferences = nil
	}
	for index := range output.Turns {
		output.Turns[index] = snapshotTurn(output.Turns[index])
	}
	return output
}

func BuildConversationProjection(value Session) ConversationProjection {
	cloned := snapshotSession(value)
	return ConversationProjection{
		SchemaVersion:   SchemaVersion,
		SessionID:       cloned.ID,
		SessionRevision: cloned.Revision,
		Title:           cloned.Title,
		CreatedAt:       cloned.CreatedAt,
		UpdatedAt:       cloned.UpdatedAt,
		Messages:        cloned.Conversation.Messages,
	}
}

func BuildSessionSnapshot(value Session) SessionSnapshot {
	cloned := snapshotSession(value)
	return SessionSnapshot{
		Session:  cloned,
		Turns:    cloned.Turns,
		Sequence: cloned.EventSequence,
	}
}

func BuildTurnSnapshot(value Session, turnID TurnID) (TurnSnapshot, error) {
	for index := range value.Turns {
		if value.Turns[index].ID == turnID {
			turn := snapshotTurn(value.Turns[index])

			return TurnSnapshot{
				SessionID:            value.ID,
				SessionRevision:      value.Revision,
				SessionEventSequence: value.EventSequence,
				ConversationBoundary: ConversationBoundaryForSession(value),
				Turn:                 turn,
			}, nil
		}
	}
	return TurnSnapshot{}, ErrTurnNotFound
}

// BuildRecordedModelOperationFacts creates the narrow operation-detail
// projection used by public message inspection. It must not expose opaque
// provider payloads or execution bindings just because they are durable.
func BuildRecordedModelOperationFacts(
	value ModelOperation,
) RecordedModelOperationFacts {
	output := RecordedModelOperationFacts{
		OperationID:      value.ID,
		State:            value.State,
		StartedAt:        value.StartedAt,
		FinishedAt:       value.FinishedAt,
		Automatic:        value.Automatic,
		Usable:           value.Usable,
		PreparationState: value.Preparation.State,
		Resolution: recordedOperationResolution(
			value.Preparation.Resolution,
		),
		EffectiveSkills: jsonutil.CloneJSONInValue(
			value.Preparation.EffectiveSkills,
		),
		ActiveSkills: jsonutil.CloneJSONInValue(
			value.Preparation.ActiveSkills,
		),
		ToolChoices: recordedModelOperationToolChoices(
			value.Preparation.ProviderToolProposals,
		),
	}
	if value.Error != nil {
		errorValue := *value.Error
		output.Error = &errorValue
	}
	if value.Usage != nil {
		usage := *value.Usage
		output.Usage = &usage
	}
	if value.Preparation.ModelIdentity != nil {
		identity := *value.Preparation.ModelIdentity
		output.RuntimeModel = &identity
	}
	return output
}

// recordedOperationResolution preserves recorded selection facts but removes
// source locator paths. Locator paths are useful to setup and diagnostics, but
// they are not required to render historical chat operation details.
func recordedOperationResolution(
	value OperationResolutionSummary,
) OperationResolutionSummary {
	output := jsonutil.CloneJSONInValue(value)
	scrub := func(item *ResolutionItem) {
		if item == nil || item.Used == nil {
			return
		}
		item.Used.SourceLocation = ""
		item.Used.SourceLocations = nil
	}

	scrub(output.Agent)
	scrub(output.Workspace)
	scrub(output.Model)
	for index := range output.Instructions {
		scrub(&output.Instructions[index])
	}
	for index := range output.Tools {
		scrub(&output.Tools[index])
	}
	for index := range output.Skills {
		scrub(&output.Skills[index])
	}
	for index := range output.MCP {
		scrub(&output.MCP[index])
	}
	for index := range output.Attachments {
		scrub(&output.Attachments[index])
	}
	return output
}

func recordedModelOperationToolChoices(
	values []ToolCallProposal,
) []RecordedModelOperationToolChoice {
	if len(values) == 0 {
		return nil
	}

	output := make(
		[]RecordedModelOperationToolChoice,
		0,
		len(values),
	)
	for _, value := range values {
		output = append(output, RecordedModelOperationToolChoice{
			Name:            value.Name,
			ChoiceID:        value.ChoiceID,
			DisplayName:     value.DisplayName,
			Description:     value.Description,
			Type:            value.Type,
			Required:        value.Required,
			ProviderManaged: value.ProviderManaged,
			Automatic:       value.Automatic,
		})
	}
	return output
}

func BuildSessionListItem(value Session) SessionListItem {
	active := make([]TurnID, 0)
	for _, turn := range value.Turns {
		if !turn.State.Terminal() {
			active = append(active, turn.ID)
		}
	}
	return SessionListItem{
		ID:          value.ID,
		Revision:    value.Revision,
		Title:       value.Title,
		Owner:       NormalizeSessionOwner(value.Owner),
		CreatedAt:   value.CreatedAt,
		UpdatedAt:   value.UpdatedAt,
		TurnCount:   len(value.Turns),
		ActiveTurns: active,
	}
}

func BuildTurnListItem(value Turn) TurnListItem {
	pendingWaitCount := 0
	for _, wait := range value.Waits {
		if wait.Status == WaitStatusPending ||
			wait.Status == WaitStatusResolving {
			pendingWaitCount++
		}
	}

	var outcome *TurnOutcome
	if value.Outcome != nil {
		copyValue := *value.Outcome
		outcome = &copyValue
	}

	return TurnListItem{
		ID:               value.ID,
		SessionID:        value.SessionID,
		Revision:         value.Revision,
		State:            value.State,
		CreatedAt:        value.CreatedAt,
		UpdatedAt:        value.UpdatedAt,
		PendingWaitCount: pendingWaitCount,
		Outcome:          outcome,
	}
}
