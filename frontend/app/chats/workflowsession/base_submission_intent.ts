import { areComparableValuesEqual } from '@/appsdk/app/lib/compare_utils';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { ModelDefaultField } from '@/appsdk/models/spec/model';
import { UIModelSelectionSource } from '@/appsdk/models/spec/ui_model';

import type {
	ActiveSkillOverride,
	ArtifactOverride,
	InstructionOverride,
	ModelDefaultsOverride,
	SessionCollectionPolicies,
	SessionCollectionPolicy,
	SessionConfiguration,
	SessionHistorySelection,
	ToolOverride,
	UserInput,
} from '@/appsdk/sessions/spec/base';
import type { SessionArtifactSelection } from '@/appsdk/sessions/spec/base_core';
import type { MCPServerOverride, MCPServerSelection } from '@/appsdk/sessions/spec/base_mcp';
import {
	SessionActivityOverrideMode,
	sessionArtifactKey,
	sessionCapabilityKey,
	SessionCollectionOverrideMode,
} from '@/appsdk/sessions/spec/base_core';
import { MCPToolExposure } from '@/appsdk/sessions/spec/base_mcp';
import { sessionUserInputFromAttachments } from '@/appsdk/sessions/lib/session_attachment_input';
import {
	sessionActiveSkillSelectionsFromOverrides,
	sessionArtifactSelectionsFromOverrides,
	sessionMCPSelectionsFromOverrides,
	sessionToolOverridesFromOverrides,
} from '@/appsdk/sessions/lib/session_configuration';

import type {
	WorkspaceConversationResourceSelectionRef,
	WorkspaceRuntimePlan,
} from '@/appsdk/workspaces/spec/workspace';

import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import { toolIdentityKey } from '@/chats/composer/tools/lib/identity_utils';

export interface BaseSessionSubmissionIntent {
	configuration: SessionConfiguration;
	/**
	 * Values saved when the user elects to remember settings for the
	 * conversation. An application-default model is sent for this invocation
	 * but is not converted into a conversation-owned model choice.
	 */
	sessionDefaultsConfiguration: SessionConfiguration;
	input: UserInput;
}

function artifactSelection(ref: ArtifactRef, revision?: number, digest?: string): SessionArtifactSelection {
	return {
		rootID: ref.rootID,
		artifactID: ref.artifactID,
		...(revision === undefined ? {} : { expectedRevision: revision }),
		...(digest?.trim() ? { expectedDigest: digest } : {}),
	};
}

function historySelectionFromModel(model: UIModelOption): SessionHistorySelection | undefined {
	const includePreviousMessages = model.includePreviousMessages;

	if (includePreviousMessages === undefined) {
		return undefined;
	}

	return includePreviousMessages === 'all' ? { all: true } : { includePreviousUserTurns: includePreviousMessages };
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
		...(defaults?.adapterParameters ? { adapterParameters: structuredClone(defaults.adapterParameters) } : {}),
		...(clear.size > 0 ? { clear: [...clear] } : {}),
	};
}

function toolOverridesFromChoices(payload: EditorSubmitPayload): ToolOverride[] {
	const seen = new Set<string>();
	const overrides: ToolOverride[] = [];

	for (const choice of payload.finalToolChoices) {
		if (!choice.target.artifact) {
			throw new Error('A selected Tool has no durable Artifact identity. Remove and reselect it before sending.');
		}

		const key = toolIdentityKey(choice.target);
		if (seen.has(key)) {
			continue;
		}

		seen.add(key);
		const rawUserArguments = choice.userArgSchemaInstance?.trim();
		const userArguments = rawUserArguments ? JSON.parse(rawUserArguments) : undefined;
		overrides.push({
			key: sessionCapabilityKey(choice.target),
			mode: SessionCollectionOverrideMode.Add,
			value: {
				key,
				artifact: artifactSelection(choice.target.artifact, choice.artifactRevision, choice.definitionDigest),
				autoExecute: choice.autoExecute,
				...(userArguments === undefined ? {} : { userArguments }),
			},
		});
	}

	return overrides;
}

function artifactOverridesForWorkspace(
	baselineRefs: ArtifactRef[],
	selectedRefs: WorkspaceConversationResourceSelectionRef[] | undefined
): ArtifactOverride[] {
	const selectedByKey = new Map((selectedRefs ?? []).map(value => [artifactRefKey(value.artifact), value.artifact]));
	const baselineByKey = new Map(baselineRefs.map(ref => [artifactRefKey(ref), ref]));
	const overrides: ArtifactOverride[] = [];

	for (const [key, ref] of baselineByKey) {
		if (!selectedByKey.has(key)) {
			overrides.push({
				key: sessionArtifactKey(ref),
				mode: SessionCollectionOverrideMode.Remove,
			});
		}
	}

	for (const [key, ref] of selectedByKey) {
		if (baselineByKey.has(key)) {
			continue;
		}

		overrides.push({
			key: sessionArtifactKey(ref),
			mode: SessionCollectionOverrideMode.Add,
			value: artifactSelection(ref),
		});
	}

	return overrides;
}

function mcpOverridesForWorkspace(
	baselineRefs: ArtifactRef[],
	selectedRefs: WorkspaceConversationResourceSelectionRef[] | undefined
): MCPServerOverride[] {
	const baselineByKey = new Map(baselineRefs.map(ref => [artifactRefKey(ref), ref] as const));
	const selectedByKey = new Map(
		(selectedRefs ?? []).map(selection => [artifactRefKey(selection.artifact), selection] as const)
	);
	const overrides: MCPServerOverride[] = [];

	for (const [key, ref] of baselineByKey) {
		if (!selectedByKey.has(key)) {
			overrides.push({
				key: sessionArtifactKey(ref),
				mode: SessionCollectionOverrideMode.Remove,
			});
		}
	}

	for (const [key, selection] of selectedByKey) {
		if (baselineByKey.has(key)) {
			continue;
		}

		overrides.push({
			key: sessionArtifactKey(selection.artifact),
			mode: SessionCollectionOverrideMode.Add,
			value: {
				server: artifactSelection(selection.artifact, selection.artifactRevision, selection.definitionDigest),
				toolExposure: MCPToolExposure.None,
			},
		});
	}

	return overrides;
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
	const overrides = (payload.selectedSessionInstructionOverrides ?? []).map(override => structuredClone(override));
	const text = payload.additionalSessionInstructionText?.trim();

	if (!text) {
		return overrides;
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
	const existingIndex = overrides.findIndex(override => override.key === key);

	if (existingIndex >= 0) {
		overrides[existingIndex] = inlineOverride;
	} else {
		overrides.push(inlineOverride);
	}

	return overrides;
}

function skillOverridesFromPayload(payload: EditorSubmitPayload): {
	skills: ArtifactOverride[];
	active: ActiveSkillOverride[];
} {
	const seenEnabled = new Set<string>();
	const skills: ArtifactOverride[] = [];

	for (const selection of payload.enabledSkillSelections ?? payload.enabledSkillRefs ?? []) {
		const selected: SessionArtifactSelection = selection;
		const ref = artifactSelection(selected, selected.expectedRevision, selected.expectedDigest);
		const key = sessionArtifactKey(ref);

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
		const selected: SessionArtifactSelection = selection;
		const ref = artifactSelection(selected, selected.expectedRevision, selected.expectedDigest);
		const key = sessionArtifactKey(ref);

		if (!activeByKey.has(key)) {
			activeByKey.set(key, {
				key,
				mode: SessionActivityOverrideMode.Activate,
				value: ref,
			});
		}
	}

	return {
		skills,
		active: [...activeByKey.values()],
	};
}

function nonSessionSkillRemovalOverrides(
	payload: EditorSubmitPayload,
	skillOverrides: ArtifactOverride[]
): ArtifactOverride[] {
	const sessionSkillKeys = new Set(skillOverrides.map(override => override.key));
	const removals = new Set<string>();

	for (const ref of payload.nonSessionSkillRefs ?? []) {
		const key = sessionArtifactKey(ref);
		if (!sessionSkillKeys.has(key)) {
			removals.add(key);
		}
	}

	return [...removals].map(key => ({
		key,
		mode: SessionCollectionOverrideMode.Remove,
	}));
}

function mcpOverridesFromPayload(payload: EditorSubmitPayload): MCPServerOverride[] {
	const context = payload.mcpContext;
	if (!context?.servers.length) {
		return [];
	}

	const resourcesByServer = new Map<string, typeof context.resources>();
	for (const resource of context.resources ?? []) {
		resourcesByServer.set(resource.server, [...(resourcesByServer.get(resource.server) ?? []), resource]);
	}

	const templatesByServer = new Map<string, typeof context.resourceTemplates>();
	for (const template of context.resourceTemplates ?? []) {
		templatesByServer.set(template.server, [...(templatesByServer.get(template.server) ?? []), template]);
	}

	const promptsByServer = new Map<string, typeof context.prompts>();
	for (const prompt of context.prompts ?? []) {
		promptsByServer.set(prompt.server, [...(promptsByServer.get(prompt.server) ?? []), prompt]);
	}

	return context.servers.flatMap(serverSelection => {
		const artifact = serverSelection.artifact;
		if (!artifact) {
			throw new Error('A selected MCP server has no durable Artifact identity. Remove and reselect it before sending.');
		}

		const selection: MCPServerSelection = {
			server: structuredClone(artifact),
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

		return [
			{
				key: sessionArtifactKey(artifact),
				mode: SessionCollectionOverrideMode.Add,
				value: selection,
			},
		];
	});
}

interface CollectionIntent<T> {
	values: T[];
	replace: boolean;
}

function resolveCollectionIntent<T>(
	previous: T[] | undefined,
	current: T[],
	sameEffectiveValue: (left: T[], right: T[]) => boolean
): CollectionIntent<T> {
	if (previous === undefined) {
		return { values: current, replace: false };
	}

	if (sameEffectiveValue(previous, current)) {
		return {
			values: structuredClone(previous),
			replace: false,
		};
	}

	return {
		values: current,
		replace: true,
	};
}

function collectionPolicyFor(
	previous: SessionCollectionPolicy | undefined,
	replace: boolean
): SessionCollectionPolicy | undefined {
	return replace ? { mode: SessionCollectionOverrideMode.Replace } : previous ? structuredClone(previous) : undefined;
}

function sameArtifactOverrides(left: ArtifactOverride[], right: ArtifactOverride[]): boolean {
	return areComparableValuesEqual(
		sessionArtifactSelectionsFromOverrides(left).map(selection => ({
			rootID: selection.rootID,
			artifactID: selection.artifactID,
			expectedRevision: selection.expectedRevision,
			expectedDigest: selection.expectedDigest,
		})),
		sessionArtifactSelectionsFromOverrides(right).map(selection => ({
			rootID: selection.rootID,
			artifactID: selection.artifactID,
			expectedRevision: selection.expectedRevision,
			expectedDigest: selection.expectedDigest,
		}))
	);
}

function sameActiveSkillOverrides(left: ActiveSkillOverride[], right: ActiveSkillOverride[]): boolean {
	return areComparableValuesEqual(
		sessionActiveSkillSelectionsFromOverrides(left),
		sessionActiveSkillSelectionsFromOverrides(right)
	);
}

function sameToolOverrides(left: ToolOverride[], right: ToolOverride[]): boolean {
	return areComparableValuesEqual(
		sessionToolOverridesFromOverrides(left).map(override => override.value),
		sessionToolOverridesFromOverrides(right).map(override => override.value)
	);
}

function sameMCPOverrides(left: MCPServerOverride[], right: MCPServerOverride[]): boolean {
	return areComparableValuesEqual(sessionMCPSelectionsFromOverrides(left), sessionMCPSelectionsFromOverrides(right));
}

function preservedCollectionConfiguration(args: {
	previous?: SessionConfiguration;
	instructions: InstructionOverride[];
	tools: ToolOverride[];
	skills: ArtifactOverride[];
	activeSkills: ActiveSkillOverride[];
	mcp: MCPServerOverride[];
}): Pick<SessionConfiguration, 'instructions' | 'tools' | 'skills' | 'activeSkills' | 'mcp' | 'collectionPolicies'> {
	const previous = args.previous;
	const previousPolicies = previous?.collectionPolicies;
	const instructions = resolveCollectionIntent(previous?.instructions, args.instructions, (left, right) =>
		areComparableValuesEqual(left, right)
	);
	const tools = resolveCollectionIntent(previous?.tools, args.tools, sameToolOverrides);
	const skills = resolveCollectionIntent(previous?.skills, args.skills, sameArtifactOverrides);
	// Equal positive selections do not imply equal exclusions. For example,
	// previous=[] and current=[Remove(templateSkill)] both project to [].
	const retainedRemovals = new Set(
		skills.values.filter(item => item.mode === SessionCollectionOverrideMode.Remove).map(item => item.key)
	);
	const skillValues = [
		...skills.values,
		...args.skills.filter(
			item => item.mode === SessionCollectionOverrideMode.Remove && !retainedRemovals.has(item.key)
		),
	];
	const activeSkills = resolveCollectionIntent(previous?.activeSkills, args.activeSkills, sameActiveSkillOverrides);
	const mcp = resolveCollectionIntent(previous?.mcp, args.mcp, sameMCPOverrides);

	const systemInstructions = collectionPolicyFor(previousPolicies?.systemInstructions, instructions.replace);
	const instructionArtifacts = collectionPolicyFor(previousPolicies?.instructionArtifacts, instructions.replace);
	const toolSelections = collectionPolicyFor(previousPolicies?.toolSelections, tools.replace);
	const skillSelections = collectionPolicyFor(previousPolicies?.skills, skills.replace);
	const activeSkillSelections = collectionPolicyFor(previousPolicies?.activeSkills, activeSkills.replace);
	const mcpSelections = collectionPolicyFor(previousPolicies?.mcp, mcp.replace);
	const collectionPolicies: SessionCollectionPolicies = {
		...(systemInstructions ? { systemInstructions } : {}),
		...(instructionArtifacts ? { instructionArtifacts } : {}),
		...(toolSelections ? { toolSelections } : {}),
		...(skillSelections ? { skills: skillSelections } : {}),
		...(activeSkillSelections ? { activeSkills: activeSkillSelections } : {}),
		...(mcpSelections ? { mcp: mcpSelections } : {}),
	};

	return {
		...(args.instructions.length > 0 ||
		previous?.instructions !== undefined ||
		previousPolicies?.systemInstructions !== undefined ||
		previousPolicies?.instructionArtifacts !== undefined
			? {
					instructions: instructions.values,
				}
			: {}),
		...(args.tools.length > 0 || previous?.tools !== undefined || previousPolicies?.toolSelections !== undefined
			? {
					tools: tools.values,
				}
			: {}),
		...(args.skills.length > 0 || previous?.skills !== undefined || previousPolicies?.skills !== undefined
			? {
					skills: skillValues,
				}
			: {}),
		...(args.activeSkills.length > 0 ||
		previous?.activeSkills !== undefined ||
		previousPolicies?.activeSkills !== undefined
			? {
					activeSkills: activeSkills.values,
				}
			: {}),
		...(args.mcp.length > 0 || previous?.mcp !== undefined || previousPolicies?.mcp !== undefined
			? {
					mcp: mcp.values,
				}
			: {}),
		...(Object.keys(collectionPolicies).length > 0 ? { collectionPolicies } : {}),
	};
}

export async function buildBaseSessionSubmissionIntent(
	payload: EditorSubmitPayload,
	model: UIModelOption
): Promise<BaseSessionSubmissionIntent> {
	if (payload.unresolvedToolSelections?.length) {
		throw new Error('Resolve unavailable Tool selections before sending.');
	}
	if (payload.toolOutputs.length > 0) {
		throw new Error(
			'Carried Tool results cannot be submitted as new message input. Remove them from this draft. Runtime Tool results remain attached to their owning response.'
		);
	}
	const skillOverrides = skillOverridesFromPayload(payload);
	const modelOverrides = modelOverridesFromComposer(model, payload.includeModelDefault);
	const workspace = workspaceSelectionFromPayload(payload);
	const instructions = instructionOverridesFromPayload(payload);
	const tools = toolOverridesFromChoices(payload);
	const skills = [...skillOverrides.skills, ...nonSessionSkillRemovalOverrides(payload, skillOverrides.skills)];
	const mcp = mcpOverridesFromPayload(payload);
	const preservedCollections = preservedCollectionConfiguration({
		previous: payload.preservedConfiguration,
		instructions,
		tools,
		skills,
		activeSkills: skillOverrides.active,
		mcp,
	});
	// A non-empty Tool or MCP configuration must not make the Composer's
	// selected default history value disappear. Prefer direct Composer intent,
	// then retained Session intent, then the current model-option value.
	const history =
		payload.historySelection ?? payload.preservedConfiguration?.history ?? historySelectionFromModel(model);
	const selectedModelArtifact = model.model
		? artifactSelection(model.model, model.modelArtifactRevision, model.modelDefinitionDigest)
		: undefined;

	const configuration: SessionConfiguration = {
		...(payload.preservedConfiguration?.agent ? { agent: structuredClone(payload.preservedConfiguration.agent) } : {}),
		...(payload.preservedConfiguration?.metadata === undefined
			? {}
			: { metadata: structuredClone(payload.preservedConfiguration.metadata) }),
		...(workspace ? { workspace } : {}),
		...(selectedModelArtifact ? { model: selectedModelArtifact } : {}),
		instructions,
		tools,
		skills,
		activeSkills: skillOverrides.active,
		mcp,
		...(Object.keys(modelOverrides).length > 0 ? { modelOverrides } : {}),
		...preservedCollections,
		...(history === undefined ? {} : { history: structuredClone(history) }),
	};
	const sessionDefaultsConfiguration =
		payload.modelSelectionSource === UIModelSelectionSource.Application
			? (() => {
					const { model: _applicationModel, ...withoutApplicationModel } = configuration;
					return withoutApplicationModel;
				})()
			: configuration;
	return {
		configuration,
		sessionDefaultsConfiguration,
		input: sessionUserInputFromAttachments({
			text: payload.text,
			sourceAttachments: payload.attachments,
			existingAttachmentHandles: payload.existingAttachmentHandles,
			appContext: payload.appContext,
		}),
	};
}
