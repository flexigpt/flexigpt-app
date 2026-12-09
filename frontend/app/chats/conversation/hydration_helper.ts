import type { ArtifactRef } from '@/spec/artifact';
import type { ModelParam } from '@/spec/inference';
import type { UIConversation, UIConversationMessage, UIRestorableConversationContext } from '@/spec/session_base';
import type { UIMCPAppModelContextUpdate, UIMCPConversationContext } from '@/spec/session_mcp';
import type { SkillRef } from '@/spec/skill';
import type { UIToolSelectionIssue, UIToolStoreChoice } from '@/spec/tool';
import type { WorkspaceConversationSelection } from '@/spec/workspace';
import { RoleEnum } from '@/spec/inference';
import { ToolStoreChoiceType } from '@/spec/tool';

import { generateTitle } from '@/lib/title_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import { clampActiveSkillRefsToEnabled, normalizeSkillRefs } from '@/apis/skill_management';

import { workflowSessionLabels } from '@/chats/workflowsession/workflowsession_presentation';

export function initConversation(title = workflowSessionLabels.new): UIConversation {
	return {
		schemaVersion: 'v1',
		id: getUUIDv7(),
		title: generateTitle(title).title,
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
		messages: [],
	};
}

function deriveMCPContextFromMessages(messages: UIConversationMessage[]): UIMCPConversationContext | undefined {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message.role !== RoleEnum.User) {
			continue;
		}
		return message.mcpContext;
	}
	return undefined;
}

function deriveMCPAppContextUpdatesFromMessages(
	messages: UIConversationMessage[]
): UIMCPAppModelContextUpdate[] | undefined {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message.role !== RoleEnum.User) {
			continue;
		}
		return message.mcpAppContextUpdates;
	}
	return undefined;
}

function deriveConversationToolsFromMessages(messages: UIConversationMessage[]): UIToolStoreChoice[] {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message.role !== RoleEnum.User) {
			continue;
		}
		return (message.uiToolChoices ?? []).filter(choice => choice.toolType !== ToolStoreChoiceType.WebSearch);
	}
	return [];
}

function deriveWebSearchChoiceFromMessages(messages: UIConversationMessage[]): UIToolStoreChoice[] {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message.role !== RoleEnum.User) {
			continue;
		}
		return (message.uiToolChoices ?? []).filter(choice => choice.toolType === ToolStoreChoiceType.WebSearch);
	}
	return [];
}

function deriveToolSelectionIssues(messages: UIConversationMessage[]): UIToolSelectionIssue[] {
	for (const message of messages.toReversed()) {
		if (message.role === RoleEnum.User) {
			return message.uiToolSelectionIssues ?? [];
		}
	}
	return [];
}

function deriveEnabledSkillRefsFromMessages(messages: UIConversationMessage[]): SkillRef[] {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message.role !== RoleEnum.User) {
			continue;
		}
		return message.enabledSkillRefs ?? [];
	}
	return [];
}

function deriveActiveSkillRefsFromMessages(messages: UIConversationMessage[]): SkillRef[] {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message.role !== RoleEnum.User) {
			continue;
		}
		return message.activeSkillRefs ?? [];
	}
	return [];
}

function deriveWorkspaceSelectionFromMessages(
	messages: UIConversationMessage[]
): WorkspaceConversationSelection | undefined {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message.role !== RoleEnum.User) {
			continue;
		}
		return message.workspaceSelection;
	}
	return undefined;
}

function findLastModelRef(messages: UIConversationMessage[]): ArtifactRef | undefined {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const ref = messages[i].modelRef;
		if (!ref) {
			continue;
		}
		if (!ref.rootID || !ref.artifactID) {
			continue;
		}
		return ref;
	}
	return undefined;
}

function findLastModelParam(messages: UIConversationMessage[]): ModelParam | undefined {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const modelParam = messages[i].modelParam;
		if (modelParam) {
			return modelParam;
		}
	}
	return undefined;
}

export function deriveRestorableConversationContextFromMessages(
	messages: UIConversationMessage[]
): UIRestorableConversationContext {
	const enabledSkillRefs = normalizeSkillRefs(deriveEnabledSkillRefsFromMessages(messages));
	const activeSkillRefs = clampActiveSkillRefsToEnabled(enabledSkillRefs, deriveActiveSkillRefsFromMessages(messages));
	return {
		modelRef: findLastModelRef(messages),
		modelParam: findLastModelParam(messages),
		toolChoices: deriveConversationToolsFromMessages(messages),
		webSearchChoices: deriveWebSearchChoiceFromMessages(messages),
		toolSelectionIssues: deriveToolSelectionIssues(messages),
		mcpContext: deriveMCPContextFromMessages(messages),
		mcpAppContextUpdates: deriveMCPAppContextUpdatesFromMessages(messages),
		enabledSkillRefs,
		activeSkillRefs,
		workspaceSelection: deriveWorkspaceSelectionFromMessages(messages),
	};
}
