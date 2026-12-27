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
} from '@/appsdk/spec/sessions/base';
import type { SessionArtifactSelection } from '@/appsdk/spec/sessions/base_core';
import type { MCPServerOverride, MCPServerSelection } from '@/appsdk/spec/sessions/base_mcp';
import {
	SessionActivityOverrideMode,
	sessionArtifactKey,
	SessionCollectionOverrideMode,
} from '@/appsdk/spec/sessions/base_core';

export function sessionArtifactSelectionsFromOverrides(
	overrides: readonly ArtifactOverride[] | undefined
): SessionArtifactSelection[] {
	const byKey = new Map<string, SessionArtifactSelection>();
	const order: string[] = [];
	let replacementStarted = false;

	const put = (key: string, selection: SessionArtifactSelection) => {
		if (!order.includes(key)) {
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
		if (!order.includes(override.key)) {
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
		if (!order.includes(override.key)) {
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

function mergeCollectionPolicy(
	explicit: SessionCollectionPolicy | undefined,
	derived: SessionCollectionPolicy | undefined
): SessionCollectionPolicy | undefined {
	if (!explicit) {
		return derived;
	}
	if (!derived || explicit.mode === SessionCollectionOverrideMode.Replace) {
		return structuredClone(explicit);
	}

	const removed = [...new Set([...(explicit.removed ?? []), ...(derived.removed ?? [])])];
	return {
		...(explicit.mode === undefined
			? derived.mode === undefined
				? {}
				: { mode: derived.mode }
			: { mode: explicit.mode }),
		...(removed.length > 0 ? { removed } : {}),
	};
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

export function workflowDestinationConfigurationFromSessionConfiguration(
	configuration: SessionConfiguration
): SessionInvocationDefaultsOverride | undefined {
	const instructions = instructionInvocationDefaults(configuration.instructions);
	const tools = toolInvocationDefaults(configuration.tools);
	const skills = sessionArtifactSelectionsFromOverrides(configuration.skills);
	const activeSkills = sessionActiveSkillSelectionsFromOverrides(configuration.activeSkills);
	const mcp = sessionMCPSelectionsFromOverrides(configuration.mcp);
	const explicitPolicies = configuration.collectionPolicies;
	const systemInstructionsPolicy = mergeCollectionPolicy(
		explicitPolicies?.systemInstructions,
		collectionPolicyFromOverrides(configuration.instructions)
	);
	const instructionArtifactsPolicy = mergeCollectionPolicy(
		explicitPolicies?.instructionArtifacts,
		collectionPolicyFromOverrides(configuration.instructions)
	);
	const toolSelectionsPolicy = mergeCollectionPolicy(
		explicitPolicies?.toolSelections,
		collectionPolicyFromOverrides(configuration.tools)
	);
	const skillsPolicy = mergeCollectionPolicy(
		explicitPolicies?.skills,
		collectionPolicyFromOverrides(configuration.skills)
	);
	const activeSkillsPolicy = mergeCollectionPolicy(
		explicitPolicies?.activeSkills,
		activeSkillPolicyFromOverrides(configuration.activeSkills)
	);
	const mcpPolicy = mergeCollectionPolicy(explicitPolicies?.mcp, collectionPolicyFromOverrides(configuration.mcp));
	const collectionPolicies: SessionCollectionPolicies = {
		...(systemInstructionsPolicy ? { systemInstructions: systemInstructionsPolicy } : {}),
		...(instructionArtifactsPolicy ? { instructionArtifacts: instructionArtifactsPolicy } : {}),
		...(toolSelectionsPolicy ? { toolSelections: toolSelectionsPolicy } : {}),
		...(skillsPolicy ? { skills: skillsPolicy } : {}),
		...(activeSkillsPolicy ? { activeSkills: activeSkillsPolicy } : {}),
		...(mcpPolicy ? { mcp: mcpPolicy } : {}),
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

export function sessionConfigurationFromInvocationDefaults(
	defaults: SessionInvocationDefaultsOverride | undefined
): SessionConfiguration {
	if (!defaults) {
		return {};
	}

	const instructions: InstructionOverride[] = [
		...(defaults.systemInstructions ?? []).map(instruction => ({
			key: instruction.id,
			mode: SessionCollectionOverrideMode.Add,
			value: {
				key: instruction.id,
				label: instruction.label,
				text: instruction.content,
			},
		})),
		...(defaults.instructionArtifacts ?? []).map(artifact => ({
			key: sessionArtifactKey(artifact),
			mode: SessionCollectionOverrideMode.Add,
			value: {
				key: sessionArtifactKey(artifact),
				artifact: structuredClone(artifact),
			},
		})),
	];

	const tools: ToolOverride[] = (defaults.toolSelections ?? []).map(selection => ({
		key: sessionArtifactKey(selection.artifact),
		mode: SessionCollectionOverrideMode.Add,
		value: {
			key: sessionArtifactKey(selection.artifact),
			artifact: structuredClone(selection.artifact),
			userArguments: selection.userArguments,
			autoExecute: selection.autoExecute,
		},
	}));

	const skills: ArtifactOverride[] = (defaults.skills ?? []).map(selection => ({
		key: sessionArtifactKey(selection),
		mode: SessionCollectionOverrideMode.Add,
		value: structuredClone(selection),
	}));

	const activeSkills: ActiveSkillOverride[] = (defaults.activeSkills ?? []).map(selection => ({
		key: sessionArtifactKey(selection),
		mode: SessionActivityOverrideMode.Activate,
		value: structuredClone(selection),
	}));

	const mcp: MCPServerOverride[] = (defaults.mcp ?? []).map(selection => ({
		key: sessionArtifactKey(selection.server),
		mode: SessionCollectionOverrideMode.Add,
		value: structuredClone(selection),
	}));

	const workspace: SessionConfiguration['workspace'] = defaults.workspace
		? {
				workspace: structuredClone(defaults.workspace),
				...(defaults.workspaceOverrides?.context
					? { context: structuredClone(defaults.workspaceOverrides.context) }
					: {}),
				...(defaults.workspaceOverrides?.skills ? { skills: structuredClone(defaults.workspaceOverrides.skills) } : {}),
				...(defaults.workspaceOverrides?.mcp ? { mcp: structuredClone(defaults.workspaceOverrides.mcp) } : {}),
			}
		: undefined;

	return {
		...(defaults.agent ? { agent: structuredClone(defaults.agent) } : {}),
		...(defaults.model ? { model: structuredClone(defaults.model) } : {}),
		...(defaults.modelOverrides ? { modelOverrides: structuredClone(defaults.modelOverrides) } : {}),
		...(workspace ? { workspace } : {}),
		...(instructions.length > 0 ? { instructions } : {}),
		...(tools.length > 0 ? { tools } : {}),
		...(skills.length > 0 ? { skills } : {}),
		...(activeSkills.length > 0 ? { activeSkills } : {}),
		...(mcp.length > 0 ? { mcp } : {}),
		...(defaults.collectionPolicies ? { collectionPolicies: structuredClone(defaults.collectionPolicies) } : {}),
		...(defaults.history ? { history: structuredClone(defaults.history) } : {}),
		...(defaults.metadata === undefined ? {} : { metadata: structuredClone(defaults.metadata) }),
	};
}
