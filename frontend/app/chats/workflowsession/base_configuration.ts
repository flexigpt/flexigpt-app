import type {
	ActiveSkillOverride,
	ArtifactOverride,
	InstructionOverride,
	SessionCollectionPolicies,
	SessionCollectionPolicy,
	SessionConfiguration,
	SessionInstruction,
	SessionInvocationDefaultsOverride,
	SessionToolSelection,
	ToolOverride,
	WorkspaceSelectionOverrides,
} from '@/spec/session/base';
import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type { MCPServerOverride, MCPServerSelection } from '@/spec/session/base_mcp';
import { SessionActivityOverrideMode, SessionCollectionOverrideMode } from '@/spec/session/base_core';

/**
 * These helpers project explicitly stored Session intent for frontend restore
 * controls. They do not resolve Artifacts or determine executable behavior.
 * BaseSession and WorkflowSession remain the authorities for those decisions.
 */
export function sessionArtifactSelectionsFromOverrides(
	overrides: readonly ArtifactOverride[] | undefined
): SessionArtifactSelection[] {
	const byKey = new Map<string, SessionArtifactSelection>();
	const order: string[] = [];
	let replacementStarted = false;

	const put = (key: string, selection: SessionArtifactSelection) => {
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
					put(override.key, override.value);
				}
				break;

			case SessionCollectionOverrideMode.Add:
				if (override.value) {
					put(override.key, override.value);
				}
				break;
		}
	}

	return order.flatMap(key => {
		const selection = byKey.get(key);
		return selection ? [selection] : [];
	});
}

export function sessionActiveSkillSelectionsFromOverrides(
	overrides: readonly ActiveSkillOverride[] | undefined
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
					byKey.set(override.key, override.value);
				}
				break;
		}
	}

	return [...byKey.values()];
}

export function sessionToolOverridesFromOverrides(overrides: readonly ToolOverride[] | undefined): ToolOverride[] {
	const byKey = new Map<string, ToolOverride>();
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

export function sessionMCPSelectionsFromOverrides(
	overrides: readonly MCPServerOverride[] | undefined
): MCPServerSelection[] {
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

interface CollectionOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
}

function collectionPolicyFromOverrides(
	overrides: readonly CollectionOverride[] | undefined
): SessionCollectionPolicy | undefined {
	let mode: SessionCollectionOverrideMode | undefined;
	const removed: string[] = [];

	for (const override of overrides ?? []) {
		if (override.mode === SessionCollectionOverrideMode.Replace) {
			mode = SessionCollectionOverrideMode.Replace;
		}
		if (override.mode === SessionCollectionOverrideMode.Remove) {
			removed.push(override.key);
		}
	}

	return mode === undefined && removed.length === 0
		? undefined
		: {
				...(mode === undefined ? {} : { mode }),
				...(removed.length === 0 ? {} : { removed }),
			};
}

function activeSkillPolicyFromOverrides(
	overrides: readonly ActiveSkillOverride[] | undefined
): SessionCollectionPolicy | undefined {
	const removed = (overrides ?? [])
		.filter(override => override.mode === SessionActivityOverrideMode.Deactivate)
		.map(override => override.key);

	return removed.length === 0 ? undefined : { removed };
}

function instructionInvocationDefaults(overrides: readonly InstructionOverride[] | undefined): {
	systemInstructions: SessionInstruction[];
	instructionArtifacts: SessionArtifactSelection[];
} {
	const systemInstructions: SessionInstruction[] = [];
	const instructionArtifacts: SessionArtifactSelection[] = [];

	for (const override of overrides ?? []) {
		if (
			override.mode !== SessionCollectionOverrideMode.Add &&
			override.mode !== SessionCollectionOverrideMode.Replace
		) {
			continue;
		}

		const value = override.value;
		if (!value) {
			continue;
		}

		if (value.text !== undefined) {
			systemInstructions.push({
				id: value.key ?? override.key,
				...(value.label === undefined ? {} : { label: value.label }),
				content: value.text,
			});
		}

		if (value.artifact) {
			instructionArtifacts.push(structuredClone(value.artifact));
		}
	}

	return {
		systemInstructions,
		instructionArtifacts,
	};
}

function toolInvocationDefaults(overrides: readonly ToolOverride[] | undefined): SessionToolSelection[] {
	return sessionToolOverridesFromOverrides(overrides).flatMap(override => {
		const value = override.value;
		if (!value) {
			return [];
		}

		return [
			{
				artifact: structuredClone(value.artifact),
				...(value.userArguments === undefined ? {} : { userArguments: structuredClone(value.userArguments) }),
				...(value.autoExecute === undefined ? {} : { autoExecute: value.autoExecute }),
			},
		];
	});
}

function workspaceInvocationOverrides(configuration: SessionConfiguration): WorkspaceSelectionOverrides | undefined {
	const workspace = configuration.workspace;
	if (!workspace) {
		return undefined;
	}

	const overrides: WorkspaceSelectionOverrides = {
		...(workspace.context?.length ? { context: structuredClone(workspace.context) } : {}),
		...(workspace.skills?.length ? { skills: structuredClone(workspace.skills) } : {}),
		...(workspace.mcp?.length ? { mcp: structuredClone(workspace.mcp) } : {}),
	};

	return Object.keys(overrides).length > 0 ? overrides : undefined;
}

/**
 * Converts explicit composer intent into the destination-scoped invocation
 * contract. It does not resolve Artifacts, merge defaults, or determine
 * applicability. WorkflowSession owns those decisions at admission.
 */
export function workflowDestinationConfigurationFromSessionConfiguration(
	configuration: SessionConfiguration
): SessionInvocationDefaultsOverride | undefined {
	const instructions = instructionInvocationDefaults(configuration.instructions);
	const tools = toolInvocationDefaults(configuration.tools);
	const skills = sessionArtifactSelectionsFromOverrides(configuration.skills);
	const activeSkills = sessionActiveSkillSelectionsFromOverrides(configuration.activeSkills);
	const mcp = sessionMCPSelectionsFromOverrides(configuration.mcp);
	const collectionPolicies: SessionCollectionPolicies = {
		...(collectionPolicyFromOverrides(configuration.tools)
			? { toolSelections: collectionPolicyFromOverrides(configuration.tools) }
			: {}),
		...(collectionPolicyFromOverrides(configuration.skills)
			? { skills: collectionPolicyFromOverrides(configuration.skills) }
			: {}),
		...(activeSkillPolicyFromOverrides(configuration.activeSkills)
			? { activeSkills: activeSkillPolicyFromOverrides(configuration.activeSkills) }
			: {}),
		...(collectionPolicyFromOverrides(configuration.mcp)
			? { mcp: collectionPolicyFromOverrides(configuration.mcp) }
			: {}),
	};
	const workspaceOverrides = workspaceInvocationOverrides(configuration);

	const result: SessionInvocationDefaultsOverride = {
		...(configuration.model === undefined ? {} : { model: structuredClone(configuration.model) }),
		...(configuration.agent === undefined ? {} : { agent: structuredClone(configuration.agent) }),
		...(configuration.modelOverrides === undefined
			? {}
			: { modelOverrides: structuredClone(configuration.modelOverrides) }),
		...(configuration.workspace === undefined ? {} : { workspace: structuredClone(configuration.workspace.workspace) }),
		...(workspaceOverrides === undefined ? {} : { workspaceOverrides }),
		...(instructions.systemInstructions.length > 0 ? { systemInstructions: instructions.systemInstructions } : {}),
		...(instructions.instructionArtifacts.length > 0
			? { instructionArtifacts: instructions.instructionArtifacts }
			: {}),
		...(configuration.metadata === undefined ? {} : { metadata: structuredClone(configuration.metadata) }),
		...(configuration.history === undefined ? {} : { history: structuredClone(configuration.history) }),
		...(tools.length > 0 ? { toolSelections: tools } : {}),
		...(skills.length > 0 ? { skills } : {}),
		...(activeSkills.length > 0 ? { activeSkills } : {}),
		...(mcp.length > 0 ? { mcp: structuredClone(mcp) } : {}),
		...(Object.keys(collectionPolicies).length > 0 ? { collectionPolicies } : {}),
	};

	return Object.keys(result).length > 0 ? result : undefined;
}
