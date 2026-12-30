package basesession

import "slices"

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

	for index := range session.Turns {
		if compactTurnForPersistence(&session.Turns[index]) {
			changed = true
		}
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
