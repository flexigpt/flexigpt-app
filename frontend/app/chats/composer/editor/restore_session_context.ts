import { ensureMakeID, getUUIDv7 } from '@/lib/uuid_utils';

import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/artifact';
import type {
	MCPPromptRef,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimePromptSelection,
	MCPRuntimeResourceTemplateSelection,
} from '@/appsdk/mcps/mcp';
import type { UIMCPConversationContext, UIMCPRuntimeToolSelection } from '@/appsdk/mcps/ui_mcp';
import type { SessionArtifactSelection } from '@/appsdk/sessions/base_core';
import type { UIToolSelectionIssue, UIToolStoreChoice } from '@/appsdk/tools/ui_tool';
import { mcpAppAPI } from '@/appsdk/app/appapi';
import { CapabilityTargetForm, CapabilityTargetProvenance } from '@/appsdk/artifacts/artifact';
import {
	sessionMCPSelectionsFromOverrides,
	sessionToolOverridesFromOverrides,
} from '@/chats/workflowsession/session_configuration';
import { toolManagementAPI } from '@/managementsdk/app/managementapi';
import { uiToolStoreChoiceFromSelection } from '@/tools/tool_utils';

function artifactRef(selection: SessionArtifactSelection): ArtifactRef {
	return {
		rootID: selection.rootID,
		artifactID: selection.artifactID,
	};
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

export async function hydrateSessionToolOverrides(
	overrides: Parameters<typeof sessionToolOverridesFromOverrides>[0]
): Promise<{ choices: UIToolStoreChoice[]; issues: UIToolSelectionIssue[] }> {
	const choices: UIToolStoreChoice[] = [];
	const issues: UIToolSelectionIssue[] = [];

	for (const override of sessionToolOverridesFromOverrides(overrides)) {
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

export async function hydrateSessionMCPOverrides(
	overrides: Parameters<typeof sessionMCPSelectionsFromOverrides>[0]
): Promise<UIMCPConversationContext | undefined> {
	const selections = sessionMCPSelectionsFromOverrides(overrides);
	if (selections.length === 0) {
		return undefined;
	}

	const serverIDs = await mcpAppAPI.resolveMCPRuntimeServerIDs(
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

		const selectedTools: UIMCPRuntimeToolSelection[] = (selection.selectedTools ?? []).map(tool => ({
			server: runtimeServerID,
			toolName: tool.toolName,
			digest: tool.expectedDigest,
			approvalRule: tool.approvalRule as UIMCPRuntimeToolSelection['approvalRule'],
			executionMode: tool.executionMode as UIMCPRuntimeToolSelection['executionMode'],
		}));

		servers.push({
			server: runtimeServerID,
			artifact: {
				...selection.server,
			},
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
