package basesession

import (
	"slices"
	"time"
)

// CompactSessionForPersistence removes reconstructed provider request data and
// duplicate terminal-operation facts before a Session is written. Attachment
// representations remain only in AttachmentSnapshot storage. The Session keeps
// immutable handles and semantic conversation facts.
func CompactSessionForPersistence(session *Session) bool {
	if session == nil {
		return false
	}

	changed := compactConversationMessagesForPersistence(
		session.Conversation.Messages,
	)
	if session.PendingInput != nil &&
		compactUserInputForPersistence(&session.PendingInput.Input) {
		changed = true
	}

	terminalOperations := make(map[ModelOperationID]struct{})
	terminalInputMessages := make(map[MessageID]struct{})
	for index := range session.Turns {
		turn := &session.Turns[index]
		if compactTurnForPersistence(turn) {
			changed = true
		}
		if !turn.State.Terminal() {
			continue
		}
		for operationIndex := range turn.ModelOperations {
			operation := turn.ModelOperations[operationIndex]
			if operation.State.Terminal() {
				terminalOperations[operation.ID] = struct{}{}
			}
			if operation.Current.ID != "" {
				terminalInputMessages[operation.Current.ID] = struct{}{}
			}
		}
		if compactTerminalConversationMessages(
			turn.Transcript,
			terminalOperations,
			terminalInputMessages,
		) {
			changed = true
		}
	}
	if compactTerminalConversationMessages(
		session.Conversation.Messages,
		terminalOperations,
		terminalInputMessages,
	) {
		changed = true
	}
	return changed
}

// CompactConversationMessageForPersistence removes non-semantic provider input
// caches. Protocol outputs remain because they can preserve provider tool-call
// continuity for later Tool-result input.
func CompactConversationMessageForPersistence(
	message *ConversationMessage,
) bool {
	if message == nil {
		return false
	}

	changed := false
	if len(message.AttachmentReferences) != 0 {
		message.AttachmentReferences = nil
		changed = true
	}
	if len(message.ProtocolInputs) != 0 {
		message.ProtocolInputs = nil
		changed = true
	}
	if len(message.RuntimeMetadata) != 0 {
		message.RuntimeMetadata = nil
		changed = true
	}
	return changed
}

func compactConversationMessagesForPersistence(
	messages []ConversationMessage,
) bool {
	changed := false
	for index := range messages {
		if CompactConversationMessageForPersistence(&messages[index]) {
			changed = true
		}
	}
	return changed
}

func compactUserInputForPersistence(input *UserInput) bool {
	if input == nil || len(input.AttachmentReferences) == 0 {
		return false
	}
	input.AttachmentReferences = nil
	return true
}

func compactContinuationForPersistence(value *Continuation) bool {
	if value == nil || len(value.AttachmentReferences) == 0 {
		return false
	}
	value.AttachmentReferences = nil
	return true
}

func compactTurnForPersistence(turn *Turn) bool {
	if turn == nil {
		return false
	}

	changed := compactContinuationForPersistence(&turn.Continuation)
	terminalTurn := turn.State.Terminal()
	if compactConversationMessagesForPersistence(turn.Transcript) {
		changed = true
	}

	retainedCapture := retainedCapturedInvocationIndex(*turn)
	for index := range turn.ModelOperations {
		operation := &turn.ModelOperations[index]

		if CompactConversationMessageForPersistence(&operation.Current) {
			changed = true
		}
		if operation.State.Terminal() {
			if len(operation.History) != 0 {
				operation.History = nil
				changed = true
			}
			if sessionConfigurationHasPersistentData(operation.Defaults) {
				operation.Defaults = SessionConfiguration{}
				changed = true
			}
			if index != retainedCapture &&
				operation.CapturedInvocation != nil {
				operation.CapturedInvocation = nil
				changed = true
			}
			if terminalTurn &&
				compactTerminalModelOperationForPersistence(operation) {
				changed = true
			}
		} else if compactConversationMessagesForPersistence(
			operation.History,
		) {
			changed = true
		}

		if compactOperationPreparationForPersistence(
			&operation.Preparation,
		) {
			changed = true
		}
		if len(operation.DebugDetails) != 0 {
			operation.DebugDetails = nil
			changed = true
		}
		if len(operation.RuntimeMetadata) != 0 {
			operation.RuntimeMetadata = nil
			changed = true
		}
	}
	return changed
}

// compactTerminalConversationMessages removes provider replay output only
// after its owning Turn is terminal. A non-terminal Turn can still need the
// protocol representation to correlate a provider Tool result with the prior
// provider Tool call.
func compactTerminalConversationMessages(
	messages []ConversationMessage,
	terminalOperations map[ModelOperationID]struct{},
	terminalInputMessages map[MessageID]struct{},
) bool {
	changed := false
	for index := range messages {
		message := &messages[index]
		if _, found := terminalOperations[message.ModelOperationID]; found {
			if len(message.ProtocolOutputs) != 0 {
				message.ProtocolOutputs = nil
				changed = true
			}
		}

	}
	return changed
}

// compactTerminalModelOperationForPersistence retains only operation identity,
// outcome metadata, and the assistant-message reference. Canonical message
// text remains in Conversation or Transcript.
func compactTerminalModelOperationForPersistence(
	operation *ModelOperation,
) bool {
	if operation == nil || !operation.State.Terminal() {
		return false
	}

	changed := false
	if operation.StreamedText != "" {
		operation.StreamedText = ""
		changed = true
	}
	if operation.StreamedThinking != "" {
		operation.StreamedThinking = ""
		changed = true
	}
	if len(operation.ProtocolOutputs) != 0 {
		operation.ProtocolOutputs = nil
		changed = true
	}
	if compactOperationCurrentToReference(&operation.Current) {
		changed = true
	}
	return changed
}

// compactOperationCurrentToReference preserves the one message identity used
// by branch replacement and retry reconstruction. The canonical conversation
// or isolated transcript owns the actual message content.
func compactOperationCurrentToReference(
	message *ConversationMessage,
) bool {
	if message == nil || message.ID == "" {
		return false
	}

	changed := false
	if message.InputOwner != nil {
		message.InputOwner = nil
		changed = true
	}
	if message.Provenance != nil {
		message.Provenance = nil
		changed = true
	}
	if !message.CreatedAt.IsZero() {
		message.CreatedAt = time.Time{}
		changed = true
	}
	if message.Role != "" {
		message.Role = ""
		changed = true
	}
	if message.Status != "" || message.Text != "" ||
		len(message.Attachments) != 0 ||
		len(message.AttachmentReferences) != 0 ||
		message.AttachmentsHydrated ||
		len(message.ProtocolInputs) != 0 ||
		len(message.ProtocolOutputs) != 0 ||
		len(message.ToolResults) != 0 ||
		len(message.AppContext) != 0 ||
		len(message.InjectedContext) != 0 ||
		message.ModelOperationID != "" ||
		message.Source != nil ||
		message.Error != nil ||
		len(message.Metadata) != 0 ||
		len(message.RuntimeMetadata) != 0 {
		id := message.ID
		*message = ConversationMessage{ID: id}
		changed = true
	}
	return changed
}

// retainedCapturedInvocationIndex keeps the one source required for an active
// continuation or an explicit Base Turn retry. Older copies are redundant.
func retainedCapturedInvocationIndex(turn Turn) int {
	if turn.State.Terminal() {
		for index := range turn.ModelOperations {
			if turn.ModelOperations[index].CapturedInvocation != nil {
				return index
			}
		}
		return -1
	}

	for index, v := range slices.Backward(turn.ModelOperations) {
		if v.CapturedInvocation != nil {
			return index
		}
	}
	return -1
}

// compactOperationPreparation removes provider request snapshots. Private is
// intentionally untouched because it is json:"-" and exists only in the live
// Runtime. Recovery re-prepares from semantic messages, immutable attachment
// handles, captured source pins, and the operation configuration.
func compactOperationPreparationForPersistence(
	preparation *OperationPreparation,
) bool {
	if preparation == nil {
		return false
	}

	changed := false
	if len(preparation.RuntimeConfiguration) != 0 {
		preparation.RuntimeConfiguration = nil
		changed = true
	}
	if len(preparation.ProviderInputs) != 0 {
		preparation.ProviderInputs = nil
		changed = true
	}
	if len(preparation.CurrentProviderInputs) != 0 {
		preparation.CurrentProviderInputs = nil
		changed = true
	}
	if len(preparation.ProviderToolChoices) != 0 {
		preparation.ProviderToolChoices = nil
		changed = true
	}
	for index := range preparation.ProviderToolProposals {
		proposal := &preparation.ProviderToolProposals[index]
		if len(proposal.Arguments) != 0 {
			proposal.Arguments = nil
			changed = true
		}
		if len(proposal.Binding.Data) != 0 {
			proposal.Binding.Data = nil
			changed = true
		}
	}
	return changed
}

func sessionConfigurationHasPersistentData(
	value SessionConfiguration,
) bool {
	return value.Agent != nil ||
		value.Workspace != nil ||
		value.Model != nil ||
		HasModelDefaultsOverride(value.ModelOverrides) ||
		len(value.Instructions) != 0 ||
		len(value.Tools) != 0 ||
		len(value.Skills) != 0 ||
		len(value.ActiveSkills) != 0 ||
		len(value.MCP) != 0 ||
		collectionPoliciesHavePersistentData(
			value.CollectionPolicies,
		) ||
		value.History.All ||
		value.History.IncludePreviousUserTurns != 0 ||
		len(value.Metadata) != 0
}

func collectionPoliciesHavePersistentData(
	value SessionCollectionPolicies,
) bool {
	for _, policy := range []CollectionPolicy{
		value.SystemInstructions,
		value.InstructionArtifacts,
		value.ToolSelections,
		value.Skills,
		value.ActiveSkills,
		value.MCP,
	} {
		if policy.Mode != "" || len(policy.Removed) != 0 {
			return true
		}
	}
	return false
}
