import type { ArtifactRef, CapabilityTarget } from '@/spec/artifact';
import type {
	MCPPromptRef,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimePromptSelection,
	MCPRuntimeResourceTemplateSelection,
	MCPRuntimeToolSelection,
} from '@/spec/mcp';
import type { SessionActiveSkillOverride, SessionArtifactOverride, SessionToolOverride } from '@/spec/session_base';
import type { SessionArtifactSelection } from '@/spec/session_base_core';
import type { MCPServerOverride, MCPServerSelection, UIMCPConversationContext } from '@/spec/session_base_mcp';
import type { UIToolSelectionIssue, UIToolStoreChoice } from '@/spec/tool';
import { CapabilityTargetForm, CapabilityTargetProvenance } from '@/spec/artifact';
import { SessionActivityOverrideMode, SessionCollectionOverrideMode } from '@/spec/session_base_core';

import { ensureMakeID, getUUIDv7 } from '@/lib/uuid_utils';

import { mcpManagementAPI, toolManagementAPI } from '@/apis/baseapi';
import { uiToolStoreChoiceFromSelection } from '@/apis/tool_management';

function artifactRef(selection: SessionArtifactSelection): ArtifactRef {
	return {
		rootID: selection.rootID,
		artifactID: selection.artifactID,
	};
}

function artifactKey(selection: SessionArtifactSelection): string {
	return `artifact:${selection.rootID}:${selection.artifactID}`;
}

function commandChoiceID(): string {
	try {
		return getUUIDv7();
	} catch {
		return ensureMakeID();
	}
}

function rawJSONText(value: unknown): string | undefined {
	if (value === undefined || value === null) {
		return undefined;
	}

	if (typeof value === 'string') {
		try {
			JSON.parse(value);
			return value;
		} catch {
			return JSON.stringify(value);
		}
	}

	const encoded = JSON.stringify(value);
	return encoded === undefined ? undefined : encoded;
}

export function effectiveArtifactSelections(
	overrides: SessionArtifactOverride[] | undefined
): SessionArtifactSelection[] {
	const byKey = new Map<string, SessionArtifactSelection>();
	const order: string[] = [];
	let replacementStarted = false;

	const put = (selection: SessionArtifactSelection) => {
		const key = artifactKey(selection);
		if (!byKey.has(key)) {
			order.push(key);
		}
		byKey.set(key, selection);
	};

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				break;

			case SessionCollectionOverrideMode.Remove:
				byKey.delete(override.key);
				break;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				if (override.value) {
					put(override.value);
				}
				break;

			case SessionCollectionOverrideMode.Add:
				if (override.value) {
					put(override.value);
				}
				break;
		}
	}

	return order.flatMap(key => {
		const selection = byKey.get(key);
		return selection ? [selection] : [];
	});
}

export function effectiveActiveSkillSelections(
	overrides: SessionActiveSkillOverride[] | undefined
): SessionArtifactSelection[] {
	const byKey = new Map<string, SessionArtifactSelection>();

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionActivityOverrideMode.Inherit:
				break;

			case SessionActivityOverrideMode.Deactivate:
				byKey.delete(override.key);
				break;

			case SessionActivityOverrideMode.Activate:
				if (override.value) {
					byKey.set(artifactKey(override.value), override.value);
				}
				break;
		}
	}

	return [...byKey.values()];
}

function effectiveToolOverrides(overrides: SessionToolOverride[] | undefined): SessionToolOverride[] {
	const byKey = new Map<string, SessionToolOverride>();
	const order: string[] = [];
	let replacementStarted = false;

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				continue;

			case SessionCollectionOverrideMode.Remove:
				byKey.delete(override.key);
				continue;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				break;

			case SessionCollectionOverrideMode.Add:
				break;
		}

		if (!override.value) {
			continue;
		}
		if (!byKey.has(override.key)) {
			order.push(override.key);
		}
		byKey.set(override.key, override);
	}

	return order.flatMap(key => {
		const value = byKey.get(key);
		return value ? [value] : [];
	});
}

export async function hydrateSessionToolOverrides(
	overrides: SessionToolOverride[] | undefined
): Promise<{ choices: UIToolStoreChoice[]; issues: UIToolSelectionIssue[] }> {
	const choices: UIToolStoreChoice[] = [];
	const issues: UIToolSelectionIssue[] = [];

	for (const override of effectiveToolOverrides(overrides)) {
		const value = override.value;
		if (!value) {
			continue;
		}

		const artifact = value.artifact;
		if (!artifact) {
			continue;
		}

		try {
			const target = await toolManagementAPI.mapToolTarget(artifactRef(artifact));
			const resolved = await toolManagementAPI.resolveToolTarget(target);
			const choice = uiToolStoreChoiceFromSelection(
				{
					choiceID: commandChoiceID(),
					target,
					autoExecute: value.autoExecute ?? false,
					userArgSchemaInstance: rawJSONText(value.userArguments),
				},
				resolved
			);

			choices.push({
				...choice,
				...(value.artifact?.expectedRevision === undefined
					? {}
					: {
							artifactRevision: value.artifact.expectedRevision,
						}),
				...(value.artifact?.expectedDigest
					? {
							definitionDigest: value.artifact.expectedDigest,
						}
					: {}),
			});
		} catch (error) {
			const target: CapabilityTarget = {
				form: CapabilityTargetForm.Artifact,
				type: 'tool',
				name: value.key || artifact.artifactID,
				provenance: CapabilityTargetProvenance.CurrentRoot,
				artifact: artifactRef(artifact),
			};

			issues.push({
				selection: {
					choiceID: commandChoiceID(),
					target,
					autoExecute: value.autoExecute ?? false,
					userArgSchemaInstance: rawJSONText(value.userArguments),
				},
				message: error instanceof Error ? error.message : 'Saved Tool selection could not be restored.',
			});
		}
	}

	return { choices, issues };
}

function effectiveMCPSelections(overrides: MCPServerOverride[] | undefined): MCPServerSelection[] {
	const byKey = new Map<string, MCPServerSelection>();
	const order: string[] = [];
	let replacementStarted = false;

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				continue;

			case SessionCollectionOverrideMode.Remove:
				byKey.delete(override.key);
				continue;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				break;

			case SessionCollectionOverrideMode.Add:
				break;
		}

		if (!override.value) {
			continue;
		}
		if (!byKey.has(override.key)) {
			order.push(override.key);
		}
		byKey.set(override.key, override.value);
	}

	return order.flatMap(key => {
		const selection = byKey.get(key);
		return selection ? [selection] : [];
	});
}

export async function hydrateSessionMCPOverrides(
	overrides: MCPServerOverride[] | undefined
): Promise<UIMCPConversationContext | undefined> {
	const selections = effectiveMCPSelections(overrides);
	if (selections.length === 0) {
		return undefined;
	}

	const serverIDs = await mcpManagementAPI.resolveMCPRuntimeServerIDs(
		selections.map(selection => artifactRef(selection.server))
	);
	const servers = [];
	const resources: MCPResourceRef[] = [];
	const resourceTemplates: MCPRuntimeResourceTemplateSelection[] = [];
	const prompts: MCPRuntimePromptSelection[] = [];

	for (const selection of selections) {
		const runtimeServerID = serverIDs.get(`${selection.server.rootID}:${selection.server.artifactID}`);
		if (!runtimeServerID) {
			throw new Error(`MCP server "${selection.server.artifactID}" could not be restored.`);
		}

		const selectedTools: MCPRuntimeToolSelection[] = (selection.selectedTools ?? []).map(tool => ({
			server: runtimeServerID,
			toolName: tool.toolName,
			digest: tool.expectedDigest,
			approvalRule: tool.approvalRule as MCPRuntimeToolSelection['approvalRule'],
			executionMode: tool.executionMode as MCPRuntimeToolSelection['executionMode'],
		}));

		servers.push({
			server: runtimeServerID,
			toolExposure: selection.toolExposure,
			selectedTools: selectedTools.length > 0 ? selectedTools : undefined,
			includeServerInstructions: selection.includeServerInstructions,
		});

		for (const resource of selection.resources ?? []) {
			resources.push({
				server: runtimeServerID,
				uri: resource.uri,
				displayName: resource.uri,
				digest: resource.expectedDigest,
			});
		}

		for (const template of selection.resourceTemplates ?? []) {
			resourceTemplates.push({
				server: runtimeServerID,
				uriTemplate: template.uriTemplate,
				displayName: template.uriTemplate,
				digest: template.expectedDigest,
				argumentValues: template.arguments,
			} satisfies MCPResourceTemplateRef & MCPRuntimeResourceTemplateSelection);
		}

		for (const prompt of selection.prompts ?? []) {
			prompts.push({
				server: runtimeServerID,
				promptName: prompt.promptName,
				displayName: prompt.promptName,
				digest: prompt.expectedDigest,
				argumentValues: prompt.arguments,
			} satisfies MCPPromptRef & MCPRuntimePromptSelection);
		}
	}

	return {
		servers,
		resources: resources.length > 0 ? resources : undefined,
		resourceTemplates: resourceTemplates.length > 0 ? resourceTemplates : undefined,
		prompts: prompts.length > 0 ? prompts : undefined,
	};
}
