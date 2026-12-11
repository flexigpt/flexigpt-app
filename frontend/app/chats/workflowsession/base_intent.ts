import type { ArtifactRef } from '@/spec/artifact';
import type {
	ActiveSkillOverride,
	ArtifactOverride,
	InstructionOverride,
	ModelDefaultsOverride,
	SessionConfiguration,
	SessionInvocationDefaultsOverride,
	ToolOverride,
	UserInput,
} from '@/spec/session/base';
import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type { MCPAppContextUpdate, MCPServerOverride, MCPServerSelection } from '@/spec/session/base_mcp';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { WorkspaceConversationResourceSelectionRef, WorkspaceRuntimePlan } from '@/spec/workspace';
import { artifactRefKey } from '@/spec/artifact';
import { ModelDefaultField } from '@/spec/model';
import { SessionActivityOverrideMode, SessionCollectionOverrideMode } from '@/spec/session/base_core';
import { MCPToolExposure } from '@/spec/session/base_mcp';
import { UIModelSelectionSource } from '@/spec/session/ui_model';

import { mcpManagementAPI } from '@/apis/baseapi';
import { toolIdentityKey } from '@/apis/tool_management';

import type { AgentCapabilityExclusion, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import { sessionUserInputFromComposer } from '@/chats/workflowsession/base_attachment_input';
import { sessionCapabilityKey } from '@/chats/workflowsession/base_capability_key';

export interface SessionSubmissionIntent {
	defaults: SessionConfiguration;
	input: UserInput;
}

function artifactSelection(ref: ArtifactRef, revision?: number, digest?: string): SessionArtifactSelection {
	return {
		rootID: ref.rootID,
		artifactID: ref.artifactID,
		...(revision && revision > 0 ? { expectedRevision: revision } : {}),
		...(digest?.trim() ? { expectedDigest: digest } : {}),
	};
}

function cloneConfigurationValue<T>(value: T): T {
	return structuredClone(value);
}

function sameArtifactSelection(
	left: SessionArtifactSelection | undefined,
	right: SessionArtifactSelection | undefined
): boolean {
	return left?.rootID === right?.rootID && left?.artifactID === right?.artifactID;
}

function preserveArtifactSelectionPins(
	previous: SessionArtifactSelection | undefined,
	next: SessionArtifactSelection
): SessionArtifactSelection {
	if (!sameArtifactSelection(previous, next)) {
		return cloneConfigurationValue(next);
	}

	return {
		...cloneConfigurationValue(next),
		...(previous?.expectedRevision === undefined ? {} : { expectedRevision: previous.expectedRevision }),
		...(previous?.expectedDigest ? { expectedDigest: previous.expectedDigest } : {}),
	};
}

// oxlint-disable-next-line typescript/consistent-type-definitions
type CollectionOverride<T> = {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: T;
};

function mergeCollectionOverrides<T, O extends CollectionOverride<T>>(
	baseline: O[] | undefined,
	generated: O[] | undefined,
	mergeValue: (previous: T | undefined, next: T) => T,
	releasedRemoveKeys: ReadonlySet<string>
): O[] | undefined {
	if (!baseline?.length) {
		return generated?.length ? cloneConfigurationValue(generated) : undefined;
	}

	const generatedByKey = new Map<string, O>();
	for (const override of generated ?? []) {
		generatedByKey.set(override.key, override);
	}

	const emittedGeneratedKeys = new Set<string>();
	const output: O[] = [];

	for (const previous of baseline) {
		const next = generatedByKey.get(previous.key);

		if (previous.mode === SessionCollectionOverrideMode.Inherit) {
			output.push(cloneConfigurationValue(previous));
			continue;
		}

		if (previous.mode === SessionCollectionOverrideMode.Remove) {
			if (releasedRemoveKeys.has(previous.key) && !next) {
				continue;
			}

			if (next?.mode === SessionCollectionOverrideMode.Remove) {
				output.push(cloneConfigurationValue(next));
				emittedGeneratedKeys.add(next.key);
			} else {
				output.push(cloneConfigurationValue(previous));
			}
			continue;
		}

		if (previous.mode === SessionCollectionOverrideMode.Replace && previous.value === undefined) {
			output.push(cloneConfigurationValue(previous));
			continue;
		}

		if (!previous.value) {
			continue;
		}

		if (!next) {
			if (previous.mode === SessionCollectionOverrideMode.Replace) {
				output.push({
					key: previous.key,
					mode: SessionCollectionOverrideMode.Replace,
				} as O);
			}
			continue;
		}

		if (next.mode === SessionCollectionOverrideMode.Remove) {
			output.push(cloneConfigurationValue(next));
			emittedGeneratedKeys.add(next.key);
			continue;
		}

		if (next.value) {
			output.push({
				...cloneConfigurationValue(next),
				mode: previous.mode,
				value: mergeValue(previous.value, next.value),
			} as O);
			emittedGeneratedKeys.add(next.key);
			continue;
		}

		output.push(cloneConfigurationValue(next));
		emittedGeneratedKeys.add(next.key);
	}

	for (const next of generated ?? []) {
		if (!emittedGeneratedKeys.has(next.key)) {
			output.push(cloneConfigurationValue(next));
		}
	}

	return output.length > 0 ? output : undefined;
}

function mergeToolOverrideValue(
	previous: NonNullable<ToolOverride['value']> | undefined,
	next: NonNullable<ToolOverride['value']>
): NonNullable<ToolOverride['value']> {
	return {
		...cloneConfigurationValue(next),
		artifact: preserveArtifactSelectionPins(previous?.artifact, next.artifact),
	};
}

function hasArtifactToolOverride(override: ToolOverride): boolean {
	return !override.value || Boolean(override.value.artifact);
}

function preserveExpectedDigest<T extends { expectedDigest?: string }>(previous: T | undefined, next: T): T {
	if (previous?.expectedDigest === undefined) {
		return cloneConfigurationValue(next);
	}

	return {
		...cloneConfigurationValue(next),
		expectedDigest: previous.expectedDigest,
	};
}

function mergeMCPServerSelection(
	previous: MCPServerSelection | undefined,
	next: MCPServerSelection
): MCPServerSelection {
	const previousTools = new Map((previous?.selectedTools ?? []).map(value => [value.toolName, value] as const));
	const previousResources = new Map((previous?.resources ?? []).map(value => [value.uri, value] as const));
	const previousTemplates = new Map(
		(previous?.resourceTemplates ?? []).map(value => [value.uriTemplate, value] as const)
	);
	const previousPrompts = new Map((previous?.prompts ?? []).map(value => [value.promptName, value] as const));

	return {
		...cloneConfigurationValue(next),
		...(previous?.key ? { key: previous.key } : {}),
		server: preserveArtifactSelectionPins(previous?.server, next.server),
		selectedTools: next.selectedTools?.map(value => preserveExpectedDigest(previousTools.get(value.toolName), value)),
		resources: next.resources?.map(value => preserveExpectedDigest(previousResources.get(value.uri), value)),
		resourceTemplates: next.resourceTemplates?.map(value =>
			preserveExpectedDigest(previousTemplates.get(value.uriTemplate), value)
		),
		prompts: next.prompts?.map(value => preserveExpectedDigest(previousPrompts.get(value.promptName), value)),
	};
}

function mergeActiveSkillOverrides(
	baseline: ActiveSkillOverride[] | undefined,
	generated: ActiveSkillOverride[] | undefined,
	releasedRemoveKeys: ReadonlySet<string>
): ActiveSkillOverride[] | undefined {
	if (!baseline?.length) {
		return generated?.length ? cloneConfigurationValue(generated) : undefined;
	}

	const generatedByKey = new Map<string, ActiveSkillOverride>();
	for (const override of generated ?? []) {
		generatedByKey.set(override.key, override);
	}

	const emittedGeneratedKeys = new Set<string>();
	const output: ActiveSkillOverride[] = [];

	for (const previous of baseline) {
		const next = generatedByKey.get(previous.key);

		if (previous.mode === SessionActivityOverrideMode.Inherit) {
			output.push(cloneConfigurationValue(previous));
			continue;
		}

		if (previous.mode === SessionActivityOverrideMode.Deactivate) {
			if (releasedRemoveKeys.has(previous.key) && !next) {
				continue;
			}

			if (next?.mode === SessionActivityOverrideMode.Deactivate) {
				output.push(cloneConfigurationValue(next));
				emittedGeneratedKeys.add(next.key);
			} else {
				output.push(cloneConfigurationValue(previous));
			}
			continue;
		}

		if (!next) {
			continue;
		}

		if (next.mode === SessionActivityOverrideMode.Activate && next.value) {
			output.push({
				...cloneConfigurationValue(next),
				value: preserveArtifactSelectionPins(previous.value, next.value),
			});
			emittedGeneratedKeys.add(next.key);
			continue;
		}

		output.push(cloneConfigurationValue(next));
		emittedGeneratedKeys.add(next.key);
	}

	for (const next of generated ?? []) {
		if (!emittedGeneratedKeys.has(next.key)) {
			output.push(cloneConfigurationValue(next));
		}
	}

	return output.length > 0 ? output : undefined;
}

function mergeInstructionOverrides(
	baseline: InstructionOverride[] | undefined,
	generated: InstructionOverride[] | undefined,
	releasedRemoveKeys: ReadonlySet<string>
): InstructionOverride[] | undefined {
	const next = [...(generated ?? [])];
	const generatedKeys = new Set(next.map(override => override.key));

	for (const previous of baseline ?? []) {
		if (previous.value?.artifact && !generatedKeys.has(previous.key)) {
			next.push(cloneConfigurationValue(previous));
		}
	}

	return mergeCollectionOverrides<NonNullable<InstructionOverride['value']>, InstructionOverride>(
		baseline,
		next,
		(previous, current) => ({
			...cloneConfigurationValue(current),
			...(current.artifact
				? {
						artifact: preserveArtifactSelectionPins(previous?.artifact, current.artifact),
					}
				: {}),
		}),
		releasedRemoveKeys
	);
}

function mergeWorkspaceIntent(
	baseline: SessionConfiguration['workspace'],
	generated: SessionConfiguration['workspace'],
	releasedRemoveKeys: ReadonlySet<string>
): SessionConfiguration['workspace'] {
	if (!generated) {
		return undefined;
	}
	if (!baseline) {
		return cloneConfigurationValue(generated);
	}

	return {
		...cloneConfigurationValue(generated),
		workspace: preserveArtifactSelectionPins(baseline.workspace, generated.workspace),
		context: mergeCollectionOverrides<SessionArtifactSelection, ArtifactOverride>(
			baseline.context,
			generated.context,
			(previous, current) => preserveArtifactSelectionPins(previous, current),
			releasedRemoveKeys
		),
		skills: mergeCollectionOverrides<SessionArtifactSelection, ArtifactOverride>(
			baseline.skills,
			generated.skills,
			(previous, current) => preserveArtifactSelectionPins(previous, current),
			releasedRemoveKeys
		),
		mcp: mergeCollectionOverrides(baseline.mcp, generated.mcp, mergeMCPServerSelection, releasedRemoveKeys),
	};
}

function mergeSessionConfiguration(
	baseline: SessionConfiguration,
	generated: SessionConfiguration,
	payload: EditorSubmitPayload
): SessionConfiguration {
	const releasedRemoveKeys = new Set(payload.agentCapabilityInclusionKeys);
	const releasedAgentSkillActivityOverrideKeys = new Set(payload.agentSkillActivityInclusionKeys);
	const unresolvedToolKeys = new Set(
		(payload.unresolvedToolSelections ?? []).map(issue => sessionCapabilityKey(issue.selection.target))
	);
	const baselineTools = baseline.tools?.filter(hasArtifactToolOverride);
	const generatedTools = [...(generated.tools ?? [])];
	const generatedToolKeys = new Set(generatedTools.map(override => override.key));

	for (const previous of baselineTools ?? []) {
		if (previous.value && unresolvedToolKeys.has(previous.key) && !generatedToolKeys.has(previous.key)) {
			generatedTools.push(cloneConfigurationValue(previous));
		}
	}

	return {
		...cloneConfigurationValue(baseline),
		agent: generated.agent
			? payload.agentSelectionRefreshRequested
				? cloneConfigurationValue(generated.agent)
				: preserveArtifactSelectionPins(baseline.agent, generated.agent)
			: cloneConfigurationValue(baseline.agent),
		workspace:
			payload.workspaceSelection && !payload.workspacePlan && baseline.workspace
				? cloneConfigurationValue(baseline.workspace)
				: mergeWorkspaceIntent(baseline.workspace, generated.workspace, releasedRemoveKeys),
		model: generated.model ? preserveArtifactSelectionPins(baseline.model, generated.model) : undefined,
		modelOverrides: cloneConfigurationValue(generated.modelOverrides),
		instructions: mergeInstructionOverrides(baseline.instructions, generated.instructions, releasedRemoveKeys),
		tools: mergeCollectionOverrides(baselineTools, generatedTools, mergeToolOverrideValue, releasedRemoveKeys),
		skills: mergeCollectionOverrides<SessionArtifactSelection, ArtifactOverride>(
			baseline.skills,
			generated.skills,
			(previous, current) => preserveArtifactSelectionPins(previous, current),
			releasedRemoveKeys
		),
		activeSkills: mergeActiveSkillOverrides(
			baseline.activeSkills,
			generated.activeSkills,
			releasedAgentSkillActivityOverrideKeys
		),
		mcp: mergeCollectionOverrides(baseline.mcp, generated.mcp, mergeMCPServerSelection, releasedRemoveKeys),
		history: cloneConfigurationValue(generated.history),
	};
}

function nonSessionSkillKeysFromPayload(payload: EditorSubmitPayload): Set<string> {
	const keys = new Set<string>();

	for (const ref of payload.nonSessionSkillRefs ?? []) {
		if (!ref.rootID || !ref.artifactID) {
			continue;
		}
		keys.add(artifactRefKey(ref));
	}

	return keys;
}

function nonSessionSkillRemovalOverrides(keys: ReadonlySet<string>): ArtifactOverride[] {
	return [...keys].map(key => ({
		key,
		mode: SessionCollectionOverrideMode.Remove,
	}));
}
function parseOptionalJSON(raw: string | undefined, field: string): unknown {
	if (!raw?.trim()) {
		return undefined;
	}

	try {
		return JSON.parse(raw);
	} catch {
		throw new Error(`${field} must contain valid JSON.`);
	}
}

function modelOverridesFromComposer(
	model: UIModelOption,
	includeModelDefault: boolean | undefined
): ModelDefaultsOverride {
	const defaults = model.requestPatch?.defaults;
	const clear = new Set(model.requestPatch?.clear);

	if (includeModelDefault === false) {
		clear.add(ModelDefaultField.SystemPrompt);
	} else if (includeModelDefault === true) {
		clear.delete(ModelDefaultField.SystemPrompt);
	}

	return {
		...(defaults?.stream === undefined ? {} : { stream: defaults.stream }),
		...(defaults?.maxPromptTokens === undefined ? {} : { maxPromptTokens: defaults.maxPromptTokens }),
		...(defaults?.maxOutputTokens === undefined ? {} : { maxOutputTokens: defaults.maxOutputTokens }),
		...(defaults?.temperature === undefined ? {} : { temperature: defaults.temperature }),
		...(defaults?.systemPrompt === undefined ? {} : { systemPrompt: defaults.systemPrompt }),
		...(defaults?.timeoutMS === undefined ? {} : { timeoutMS: defaults.timeoutMS }),
		...(defaults?.reasoning ? { reasoning: structuredClone(defaults.reasoning) } : {}),
		...(defaults?.cacheControl ? { cacheControl: structuredClone(defaults.cacheControl) } : {}),
		...(defaults?.output ? { output: structuredClone(defaults.output) } : {}),
		...(defaults?.stopSequences ? { stopSequences: [...defaults.stopSequences] } : {}),
		...(defaults?.adapterParameters
			? {
					adapterParameters: structuredClone(defaults.adapterParameters),
				}
			: {}),
		...(clear.size > 0 ? { clear: [...clear] } : {}),
	};
}

/**
 * Builds the Model-related part of a destination-scoped invocation override.
 *
 * The Workflow backend remains responsible for compatibility, target
 * precedence, and contribution preparation. This only preserves explicit
 * Composer intent for one named destination.
 */
export function sessionInvocationModelOverrideFromComposer(
	model: UIModelOption,
	includeModelDefault: boolean | undefined
): SessionInvocationDefaultsOverride {
	const modelOverrides = modelOverridesFromComposer(model, includeModelDefault);

	return {
		...(model.model
			? {
					model: artifactSelection(model.model, model.modelArtifactRevision, model.modelDefinitionDigest),
				}
			: {}),
		...(Object.keys(modelOverrides).length > 0 ? { modelOverrides } : {}),
	};
}

function toolOverridesFromChoices(payload: EditorSubmitPayload): ToolOverride[] {
	const seen = new Set<string>();
	const overrides: ToolOverride[] = [];

	for (const choice of payload.finalToolChoices) {
		if (!choice.target?.artifact) {
			continue;
		}

		const key = toolIdentityKey(choice.target);

		if (seen.has(key)) {
			continue;
		}
		seen.add(key);

		overrides.push({
			key: sessionCapabilityKey(choice.target),
			mode: SessionCollectionOverrideMode.Add,
			value: {
				key,
				artifact: artifactSelection(choice.target.artifact, choice.artifactRevision, choice.definitionDigest),
				autoExecute: choice.autoExecute,
				userArguments: parseOptionalJSON(choice.userArgSchemaInstance, `Tool "${choice.target.name}" options`),
			},
		});
	}

	return overrides;
}

function artifactOverridesForWorkspace(
	baselineRefs: ArtifactRef[],
	selectedRefs: Array<{ artifact: ArtifactRef }> | undefined
): ArtifactOverride[] {
	const selectedByKey = new Map((selectedRefs ?? []).map(value => [artifactRefKey(value.artifact), value.artifact]));
	const baselineByKey = new Map(baselineRefs.map(ref => [artifactRefKey(ref), ref]));
	const output: ArtifactOverride[] = [];

	for (const [key] of baselineByKey) {
		if (!selectedByKey.has(key)) {
			output.push({
				key,
				mode: SessionCollectionOverrideMode.Remove,
			});
		}
	}

	for (const [key, ref] of selectedByKey) {
		if (baselineByKey.has(key)) {
			continue;
		}

		output.push({
			key,
			mode: SessionCollectionOverrideMode.Add,
			value: artifactSelection(ref),
		});
	}

	return output;
}

function mcpOverridesForWorkspace(
	baselineRefs: ArtifactRef[],
	selectedRefs: WorkspaceConversationResourceSelectionRef[] | undefined
): MCPServerOverride[] {
	const baselineByKey = new Map(baselineRefs.map(ref => [artifactRefKey(ref), ref] as const));
	const selectedByKey = new Map(
		(selectedRefs ?? []).map(selection => [artifactRefKey(selection.artifact), selection] as const)
	);
	const output: MCPServerOverride[] = [];

	for (const [key] of baselineByKey) {
		if (selectedByKey.has(key)) {
			continue;
		}

		output.push({
			key,
			mode: SessionCollectionOverrideMode.Remove,
		});
	}

	for (const [key, selection] of selectedByKey) {
		if (baselineByKey.has(key)) {
			continue;
		}

		output.push({
			key,
			mode: SessionCollectionOverrideMode.Add,
			value: {
				server: artifactSelection(selection.artifact, selection.artifactRevision, selection.definitionDigest),
				toolExposure: MCPToolExposure.None,
			},
		});
	}

	return output;
}

function workspaceSelectionFromPayload(payload: EditorSubmitPayload): SessionConfiguration['workspace'] {
	const selection = payload.workspaceSelection;

	if (!selection) {
		return undefined;
	}

	const plan: WorkspaceRuntimePlan | undefined = payload.workspacePlan;
	const baselineContexts = plan?.prompt.contributions.map(value => value.artifact) ?? [];
	const baselineSkills = plan?.skills.skills.map(value => value.artifact) ?? [];
	const baselineMCPServers = plan?.mcpServers.servers.map(value => value.artifact) ?? [];

	return {
		workspace: artifactSelection(selection.workspace, selection.workspaceRevision),
		context: artifactOverridesForWorkspace(baselineContexts, selection.contextRefs),
		skills: artifactOverridesForWorkspace(baselineSkills, selection.skillRefs),
		mcp: mcpOverridesForWorkspace(baselineMCPServers, selection.mcpRefs),
	};
}

function instructionOverridesFromPayload(payload: EditorSubmitPayload): InstructionOverride[] {
	const output = (payload.selectedSessionInstructionOverrides ?? []).map(override => structuredClone(override));
	const text = payload.additionalSessionInstructionText?.trim();

	if (!text) {
		return output;
	}

	const key = 'inline:composer-system-instructions';
	const inlineOverride: InstructionOverride = {
		key,
		mode: SessionCollectionOverrideMode.Add,
		value: {
			key,
			label: 'Composer system instructions',
			text,
		},
	};
	const existingIndex = output.findIndex(override => override.key === key);

	if (existingIndex >= 0) {
		output[existingIndex] = inlineOverride;
	} else {
		output.push(inlineOverride);
	}

	return output;
}

function emptySessionConfiguration(): SessionConfiguration {
	return {
		modelOverrides: {},
		history: {},
	};
}

function buildSessionConfiguration(
	payload: EditorSubmitPayload,
	model: UIModelOption,
	composerToolOverrides: ToolOverride[],
	skillOverrides: ReturnType<typeof skillOverridesFromPayload>,
	agentExclusions: ReturnType<typeof agentCapabilityExclusionOverrides>,
	composerMCPOverrides: MCPServerOverride[]
): SessionConfiguration {
	const configuration = emptySessionConfiguration();
	const nonSessionSkillKeys = nonSessionSkillKeysFromPayload(payload);
	const composerToolKeys = new Set(composerToolOverrides.map(override => override.key));
	const sessionSkillKeys = new Set(skillOverrides.skills.map(override => override.key));
	const nonSessionOnlySkillKeys = new Set([...nonSessionSkillKeys].filter(key => !sessionSkillKeys.has(key)));
	const nonSessionSkillRemovals = nonSessionSkillRemovalOverrides(nonSessionOnlySkillKeys);
	const instructionOverrides = instructionOverridesFromPayload(payload);
	const composerMCPKeys = new Set(composerMCPOverrides.map(override => override.key));

	configuration.agent = payload.agentSelection ?? (payload.agentRef ? artifactSelection(payload.agentRef) : undefined);
	configuration.workspace = workspaceSelectionFromPayload(payload);
	configuration.model =
		(payload.modelSelectionSource === UIModelSelectionSource.Session ||
			payload.modelSelectionSource === UIModelSelectionSource.Application) &&
		model.model
			? artifactSelection(model.model, model.modelArtifactRevision, model.modelDefinitionDigest)
			: undefined;
	configuration.modelOverrides = modelOverridesFromComposer(model, payload.includeModelDefault);
	configuration.instructions = [...instructionOverrides, ...agentExclusions.instructions];
	configuration.tools = [
		...composerToolOverrides,
		...agentExclusions.tools.filter(override => !composerToolKeys.has(override.key)),
	];
	configuration.skills = [
		...skillOverrides.skills,
		...agentExclusions.skills.filter(
			override => !sessionSkillKeys.has(override.key) && !nonSessionOnlySkillKeys.has(override.key)
		),
		...nonSessionSkillRemovals,
	];
	configuration.activeSkills = skillOverrides.active;
	configuration.mcp = [
		...composerMCPOverrides,
		...agentExclusions.mcp.filter(override => !composerMCPKeys.has(override.key)),
	];
	configuration.history = {
		all: model.includePreviousMessages === 'all',
		...(typeof model.includePreviousMessages === 'number'
			? {
					includePreviousUserTurns: Math.max(0, model.includePreviousMessages),
				}
			: {}),
	};

	return configuration;
}

export async function buildSessionSubmissionIntent(
	payload: EditorSubmitPayload,
	model: UIModelOption
): Promise<SessionSubmissionIntent> {
	const skillOverrides = skillOverridesFromPayload(payload);
	const agentExclusions = agentCapabilityExclusionOverrides(payload.agentCapabilityExclusions);
	const composerToolOverrides = toolOverridesFromChoices(payload);
	const composerMCPOverrides = await mcpOverridesFromPayload(payload);
	const generatedConfiguration = buildSessionConfiguration(
		payload,
		model,
		composerToolOverrides,
		skillOverrides,
		agentExclusions,
		composerMCPOverrides
	);
	const configuration = payload.sessionConfigurationBaseline
		? mergeSessionConfiguration(payload.sessionConfigurationBaseline, generatedConfiguration, payload)
		: generatedConfiguration;

	return {
		defaults: configuration,
		input: sessionUserInputFromComposer({
			text: payload.text,
			sourceAttachments: payload.attachments,
			existingAttachmentHandles: payload.existingAttachmentHandles,
			appContext: appContextFromPayload(payload),
		}),
	};
}

function agentCapabilityExclusionOverrides(exclusions: AgentCapabilityExclusion[] | undefined): {
	instructions: InstructionOverride[];
	tools: ToolOverride[];
	skills: ArtifactOverride[];
	mcp: MCPServerOverride[];
} {
	const instructions: InstructionOverride[] = [];
	const tools: ToolOverride[] = [];
	const skills: ArtifactOverride[] = [];
	const mcp: MCPServerOverride[] = [];

	for (const exclusion of exclusions ?? []) {
		if (!exclusion.key.trim()) {
			continue;
		}

		switch (exclusion.kind) {
			case 'instruction':
				instructions.push({
					key: exclusion.key,
					mode: SessionCollectionOverrideMode.Remove,
				});
				break;

			case 'tool':
				tools.push({
					key: exclusion.key,
					mode: SessionCollectionOverrideMode.Remove,
				});
				break;

			case 'skill':
				skills.push({ key: exclusion.key, mode: SessionCollectionOverrideMode.Remove });
				break;

			case 'mcp':
				mcp.push({ key: exclusion.key, mode: SessionCollectionOverrideMode.Remove });
				break;
		}
	}

	return { instructions, tools, skills, mcp };
}

function skillOverridesFromPayload(payload: EditorSubmitPayload) {
	const seenEnabled = new Set<string>();
	const skills: ArtifactOverride[] = [];

	for (const selection of payload.enabledSkillSelections ?? payload.enabledSkillRefs ?? []) {
		const ref = artifactSelection(
			selection,
			'expectedRevision' in selection ? (selection.expectedRevision as number | undefined) : undefined,
			'expectedDigest' in selection ? (selection.expectedDigest as string | undefined) : undefined
		);
		const key = artifactRefKey(ref);

		if (seenEnabled.has(key)) {
			continue;
		}
		seenEnabled.add(key);

		skills.push({
			key,
			mode: SessionCollectionOverrideMode.Add,
			value: ref,
		});
	}

	const activeByKey = new Map<string, ActiveSkillOverride>();

	for (const selection of payload.activeSkillSelections ?? payload.activeSkillRefs ?? []) {
		const ref = artifactSelection(
			selection,
			'expectedRevision' in selection ? (selection.expectedRevision as number | undefined) : undefined,
			'expectedDigest' in selection ? (selection.expectedDigest as string | undefined) : undefined
		);
		const key = artifactRefKey(ref);

		if (activeByKey.has(key)) {
			continue;
		}

		activeByKey.set(key, {
			key,
			mode: SessionActivityOverrideMode.Activate,
			value: ref,
		});
	}

	for (const override of payload.agentSkillActivityOverrides ?? []) {
		if (!override.key || activeByKey.has(override.key)) {
			continue;
		}

		activeByKey.set(override.key, structuredClone(override));
	}

	return {
		skills,
		active: [...activeByKey.values()],
	};
}

async function mcpOverridesFromPayload(payload: EditorSubmitPayload): Promise<MCPServerOverride[]> {
	const context = payload.mcpContext;

	if (!context?.servers.length) {
		return [];
	}

	const resourcesByServer = new Map<string, typeof context.resources>();
	for (const resource of context.resources ?? []) {
		const values = resourcesByServer.get(resource.server) ?? [];
		resourcesByServer.set(resource.server, [...values, resource]);
	}

	const templatesByServer = new Map<string, typeof context.resourceTemplates>();
	for (const template of context.resourceTemplates ?? []) {
		const values = templatesByServer.get(template.server) ?? [];
		templatesByServer.set(template.server, [...values, template]);
	}

	const promptsByServer = new Map<string, typeof context.prompts>();
	for (const prompt of context.prompts ?? []) {
		const values = promptsByServer.get(prompt.server) ?? [];
		promptsByServer.set(prompt.server, [...values, prompt]);
	}

	const overrides: MCPServerOverride[] = [];

	for (const serverSelection of context.servers) {
		const server = await mcpManagementAPI.findComposerServerByRuntimeID(serverSelection.server);

		if (!server) {
			throw new Error(`Selected MCP server "${serverSelection.server}" is no longer available.`);
		}

		const ref: ArtifactRef = server.ref;
		const selection: MCPServerSelection = {
			server: artifactSelection(ref, server.artifact.revision, server.artifact.resolvedDefinition),
			includeServerInstructions: serverSelection.includeServerInstructions,
			toolExposure: serverSelection.toolExposure,
			selectedTools: (serverSelection.selectedTools ?? []).map(tool => ({
				toolName: tool.toolName,
				expectedDigest: tool.digest,
				approvalRule: tool.approvalRule,
				executionMode: tool.executionMode,
			})),
			resources: (resourcesByServer.get(serverSelection.server) ?? []).map(resource => ({
				uri: resource.uri,
				expectedDigest: resource.digest,
			})),
			resourceTemplates: (templatesByServer.get(serverSelection.server) ?? []).map(template => ({
				uriTemplate: template.uriTemplate,
				expectedDigest: template.digest,
				arguments: template.argumentValues,
			})),
			prompts: (promptsByServer.get(serverSelection.server) ?? []).map(prompt => ({
				promptName: prompt.promptName,
				expectedDigest: prompt.digest,
				arguments: prompt.argumentValues,
			})),
		};

		overrides.push({
			key: artifactRefKey(ref),
			mode: SessionCollectionOverrideMode.Add,
			value: selection,
		});
	}

	return overrides;
}

function appContextFromPayload(payload: EditorSubmitPayload): MCPAppContextUpdate[] {
	const output: MCPAppContextUpdate[] = [];

	for (const update of payload.mcpAppContextUpdates ?? []) {
		if (
			typeof update.instanceID !== 'string' ||
			!update.instanceID.trim() ||
			typeof update.server !== 'string' ||
			!update.server.trim() ||
			typeof update.viewID !== 'string' ||
			!update.viewID.trim()
		) {
			continue;
		}

		output.push({
			appInstanceID: update.instanceID,
			viewID: update.viewID,
			serverID: update.server,
			resourceURI: update.resourceUri,
			content: update.content?.map(content => ({
				type: content.type,
				text: content.text ?? content.resource?.text,
				uri: content.uri ?? content.resource?.uri,
				name: content.name,
				description: content.description,
				mimeType: content.mimeType ?? content.resource?.mimeType,
				data: content.data ?? content.resource?.blob,
			})),
			structuredContent: update.structuredContent,
			updatedAt: update.updatedAt ?? new Date().toISOString(),
		});
	}

	return output;
}
