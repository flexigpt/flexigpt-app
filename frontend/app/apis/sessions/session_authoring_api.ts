import { omitManyKeys } from '@/lib/obj_utils';

import type {
	ActiveSkillOverride,
	ArtifactOverride,
	InstructionOverride,
	SessionCollectionPolicies,
	SessionConfiguration,
	SessionInstruction,
	SessionInvocationDefaultsOverride,
	SessionToolSelection,
	ToolOverride,
} from '@/appsdk/sessions/base';
import type { SessionArtifactSelection } from '@/appsdk/sessions/base_core';
import type { MCPServerOverride, MCPServerSelection } from '@/appsdk/sessions/base_mcp';
import type {
	ConfigurationEditorDiagnostic,
	DestinationConfigurationEdit,
	DestinationConfigurationEditorProjection,
	SessionConfigurationEdit,
} from '@/appsdk/sessions/session_authoring';
import type { ISessionAuthoringAppAPI } from '@/appsdk/sessions/session_authoring_app_interface';
import { SessionInvocationDefaultField } from '@/appsdk/sessions/base';
import { SessionActivityOverrideMode, SessionCollectionOverrideMode } from '@/appsdk/sessions/base_core';

function cloneValue<T>(value: T): T {
	if (typeof structuredClone === 'function') {
		try {
			return structuredClone(value);
		} catch {
			// Fall through to JSON cloning.
		}
	}

	try {
		return JSON.parse(JSON.stringify(value)) as T;
	} catch {
		return value;
	}
}

function collectionPolicyField(key: keyof SessionCollectionPolicies): SessionInvocationDefaultField | undefined {
	switch (key) {
		case 'systemInstructions':
			return SessionInvocationDefaultField.SystemInstructions;
		case 'instructionArtifacts':
			return SessionInvocationDefaultField.InstructionArtifacts;
		case 'toolSelections':
			return SessionInvocationDefaultField.ToolSelections;
		case 'skills':
			return SessionInvocationDefaultField.Skills;
		case 'activeSkills':
			return SessionInvocationDefaultField.ActiveSkills;
		case 'mcp':
			return SessionInvocationDefaultField.MCP;
		default:
			return undefined;
	}
}

function hasWorkspaceOverrides(value: SessionInvocationDefaultsOverride['workspaceOverrides']): boolean {
	return Boolean(
		value && ((value.context?.length ?? 0) > 0 || (value.skills?.length ?? 0) > 0 || (value.mcp?.length ?? 0) > 0)
	);
}

function instructionOverridesFromDefaults(
	systemInstructions: readonly SessionInstruction[] | undefined,
	instructionArtifacts: readonly SessionArtifactSelection[] | undefined
): InstructionOverride[] | undefined {
	if (systemInstructions === undefined && instructionArtifacts === undefined) {
		return undefined;
	}

	const output: InstructionOverride[] = [];
	for (const instruction of systemInstructions ?? []) {
		output.push({
			key: instruction.id,
			mode: SessionCollectionOverrideMode.Replace,
			value: {
				key: instruction.id,
				text: instruction.content,
				...(instruction.label !== undefined ? { label: instruction.label } : {}),
			},
		});
	}
	for (const artifact of instructionArtifacts ?? []) {
		const key = `${artifact.rootID}:${artifact.artifactID}`;
		output.push({
			key,
			mode: SessionCollectionOverrideMode.Replace,
			value: {
				key,
				artifact: cloneValue(artifact),
			},
		});
	}

	return output;
}

function toolOverridesFromSelections(
	selections: readonly SessionToolSelection[] | undefined
): ToolOverride[] | undefined {
	if (selections === undefined) {
		return undefined;
	}

	return selections.map((selection, index) => {
		const key = `tool:${index}:${selection.artifact.rootID}:${selection.artifact.artifactID}`;
		return {
			key,
			mode: SessionCollectionOverrideMode.Replace,
			value: {
				key,
				artifact: cloneValue(selection.artifact),
				...(selection.userArguments !== undefined ? { userArguments: cloneValue(selection.userArguments) } : {}),
				...(selection.autoExecute !== undefined ? { autoExecute: selection.autoExecute } : {}),
			},
		};
	});
}

function artifactOverridesFromSelections(
	selections: readonly SessionArtifactSelection[] | undefined
): ArtifactOverride[] | undefined {
	if (selections === undefined) {
		return undefined;
	}

	return selections.map(selection => ({
		key: `${selection.rootID}:${selection.artifactID}`,
		mode: SessionCollectionOverrideMode.Replace,
		value: cloneValue(selection),
	}));
}

function activeSkillOverridesFromSelections(
	selections: readonly SessionArtifactSelection[] | undefined
): ActiveSkillOverride[] | undefined {
	if (selections === undefined) {
		return undefined;
	}

	return selections.map(selection => ({
		key: `${selection.rootID}:${selection.artifactID}`,
		mode: SessionActivityOverrideMode.Activate,
		value: cloneValue(selection),
	}));
}

function mcpOverridesFromSelections(
	selections: readonly MCPServerSelection[] | undefined
): MCPServerOverride[] | undefined {
	if (selections === undefined) {
		return undefined;
	}

	return selections.map((selection, index) => ({
		key: selection.key ?? `mcp:${index}:${selection.server.rootID}:${selection.server.artifactID}`,
		mode: SessionCollectionOverrideMode.Replace,
		value: cloneValue(selection),
	}));
}

export class SessionAuthoringAPI implements ISessionAuthoringAppAPI {
	applySessionEdit(original: SessionConfiguration, edit: SessionConfigurationEdit): SessionConfiguration {
		let result = cloneValue(original) as unknown as Record<string, unknown>;
		const valueRecord = edit.value as unknown as Record<string, unknown>;

		for (const field of edit.changedFields) {
			const value = valueRecord[field];
			if (value === undefined) {
				result = omitManyKeys(result, [field]);
			} else {
				result[field] = cloneValue(value);
			}
		}

		return result as unknown as SessionConfiguration;
	}

	applyDestinationEdit(
		original: SessionInvocationDefaultsOverride,
		edit: DestinationConfigurationEdit
	): SessionInvocationDefaultsOverride {
		let result = cloneValue(original) as unknown as Record<string, unknown>;
		const valueRecord = edit.value as unknown as Record<string, unknown>;
		const changed = new Set(edit.changedFields);

		for (const field of edit.changedFields) {
			const value = valueRecord[field];
			if (value === undefined) {
				result = omitManyKeys(result, [field]);
			} else {
				result[field] = cloneValue(value);
			}
		}

		const originalClear = original.clear ?? [];
		const editClear = edit.value.clear ?? [];
		const nextClear = originalClear.filter(field => !changed.has(field));
		for (const field of editClear) {
			if (changed.has(field) && !nextClear.includes(field)) {
				nextClear.push(field);
			}
		}
		if (nextClear.length > 0) {
			result.clear = nextClear;
		} else {
			delete result.clear;
		}

		if (edit.value.collectionPolicies !== undefined) {
			let nextPolicies = {
				...(result.collectionPolicies as SessionCollectionPolicies | undefined),
			} as SessionCollectionPolicies;
			const source = edit.value.collectionPolicies;

			for (const key of Object.keys(source) as Array<keyof SessionCollectionPolicies>) {
				const field = collectionPolicyField(key);
				if (!field || !changed.has(field)) {
					continue;
				}
				const policy = source[key];
				if (policy === undefined) {
					nextPolicies = omitManyKeys(nextPolicies, [key]);
				} else {
					nextPolicies[key] = cloneValue(policy);
				}
			}

			if (Object.keys(nextPolicies).length > 0) {
				result.collectionPolicies = nextPolicies;
			} else {
				delete result.collectionPolicies;
			}
		}

		return result as unknown as SessionInvocationDefaultsOverride;
	}

	projectDestinationForEditor(original: SessionInvocationDefaultsOverride): DestinationConfigurationEditorProjection {
		const display: SessionConfiguration = {};
		const unrepresented = new Set<SessionInvocationDefaultField>();
		const diagnostics: ConfigurationEditorDiagnostic[] = [];

		if (original.agent !== undefined) {
			display.agent = cloneValue(original.agent);
		}
		if (original.model !== undefined) {
			display.model = cloneValue(original.model);
		}
		if (original.modelOverrides !== undefined) {
			display.modelOverrides = cloneValue(original.modelOverrides);
		}
		if (original.workspace !== undefined) {
			display.workspace = {
				workspace: cloneValue(original.workspace),
				...(original.workspaceOverrides?.context !== undefined
					? { context: cloneValue(original.workspaceOverrides.context) }
					: {}),
				...(original.workspaceOverrides?.skills !== undefined
					? { skills: cloneValue(original.workspaceOverrides.skills) }
					: {}),
				...(original.workspaceOverrides?.mcp !== undefined ? { mcp: cloneValue(original.workspaceOverrides.mcp) } : {}),
			};
		} else if (hasWorkspaceOverrides(original.workspaceOverrides)) {
			unrepresented.add(SessionInvocationDefaultField.WorkspaceOverrides);
			diagnostics.push({
				code: 'workspace-overrides-without-workspace',
				message: 'workspaceOverrides cannot be displayed without a selected Workspace.',
				field: SessionInvocationDefaultField.WorkspaceOverrides,
			});
		}

		const instructions = instructionOverridesFromDefaults(original.systemInstructions, original.instructionArtifacts);
		if (instructions !== undefined) {
			display.instructions = instructions;
		}

		const tools = toolOverridesFromSelections(original.toolSelections);
		if (tools !== undefined) {
			display.tools = tools;
		}

		const skills = artifactOverridesFromSelections(original.skills);
		if (skills !== undefined) {
			display.skills = skills;
		}

		const activeSkills = activeSkillOverridesFromSelections(original.activeSkills);
		if (activeSkills !== undefined) {
			display.activeSkills = activeSkills;
		}

		const mcp = mcpOverridesFromSelections(original.mcp);
		if (mcp !== undefined) {
			display.mcp = mcp;
		}

		if (original.metadata !== undefined) {
			display.metadata = cloneValue(original.metadata);
		}
		if (original.history !== undefined) {
			display.history = cloneValue(original.history);
		}
		if (original.collectionPolicies !== undefined) {
			display.collectionPolicies = cloneValue(original.collectionPolicies);
		}

		for (const field of original.clear ?? []) {
			unrepresented.add(field);
			diagnostics.push({
				code: 'clear-marker',
				message: `Field ${field} has an explicit clear marker that the display projection cannot represent.`,
				field,
			});
		}

		return {
			original,
			display,
			unrepresentedFields: [...unrepresented],
			diagnostics,
		};
	}
}
