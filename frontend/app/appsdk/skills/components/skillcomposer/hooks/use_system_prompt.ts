import { useCallback, useMemo, useRef, useState } from 'react';

import { dedupeStringArray } from '@/appsdk/app/lib/compare_utils';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { ModelParam } from '@/appsdk/models/spec/inference';
import {
	ModelDefaultField,
	PREVIOUS_CONVO_SYSTEM_PROMPT_IDENTITY_KEY,
	PREVIOUS_CONVO_SYSTEM_PROMPT_PLUGINID,
} from '@/appsdk/models/spec/model';

import type { InstructionOverride, SessionConfiguration } from '@/appsdk/sessions/spec/base';
import { SessionCollectionOverrideMode } from '@/appsdk/sessions/spec/base_core';

import type { SystemInstructionSource } from '@/appsdk/skills/components/skillcomposer/prompt_utils';
import { buildEffectiveSystemPrompt } from '@/appsdk/skills/components/skillcomposer/prompt_utils';
import { retainInstructionOverrides } from '@/appsdk/skills/components/skillcomposer/retained_instruction_overrides';

interface RenderedInstructionSkillSource {
	identityKey?: string;
	displayName: string;
	prompt: string;
	skillRef: ArtifactRef;
	sourceTags?: string[];
}

export interface SystemPromptSnapshot {
	includePreference: boolean | 'auto';
	restoredPrompt: string | null;
	dynamicSources: SystemInstructionSource[];
	selectedKeys: string[];
	sessionInstructionOverrides: InstructionOverride[];
}

export interface SystemPromptController {
	modelDefaultPrompt: string;
	instructionSources: SystemInstructionSource[];
	includeModelDefault: boolean;
	includeModelDefaultPreference?: boolean;
	selectedInstructionSourceKeys: string[];
	selectedInstructionSkillRefs: ArtifactRef[];
	resolvedSystemPrompt: string;
	selectedSessionInstructionOverrides: InstructionOverride[];
	additionalSessionInstructionText: string;

	setIncludeModelDefault(next: boolean): void;
	toggleInstructionSource(identityKey: string): void;
	upsertAndSelectInstructionSource(source: SystemInstructionSource): void;
	removeInstructionSource(identityKey: string): void;
	addAndSelectInstructionSkillSource(source: RenderedInstructionSkillSource): void;

	clearSessionInstructionSources(): void;
	clearInstructionSources(): void;
	clearAllSystemPromptState(): void;
	resetForNewConversation(modelDefaultPrompt: string): void;
	restoreConversationContext(modelDefaultPrompt: string, modelParam?: ModelParam): void;
	restoreSessionConfiguration(configuration: SessionConfiguration): void;
	captureSnapshot(): SystemPromptSnapshot;
	restoreSnapshot(snapshot: SystemPromptSnapshot): void;
}

type IncludeModelDefaultPreference = boolean | 'auto';

function previousConversationPrompt(prompt: string, conversationLabel: string): SystemInstructionSource {
	return {
		identityKey: PREVIOUS_CONVO_SYSTEM_PROMPT_IDENTITY_KEY,
		sourceKind: 'restored-conversation',
		pluginID: PREVIOUS_CONVO_SYSTEM_PROMPT_PLUGINID,
		pluginDisplayName: conversationLabel,
		pluginSlug: 'conversation',
		displayName: 'Previous conversation prompt',
		sourceSlug: 'previous-conversation-prompt',
		text: prompt,
		isBuiltIn: true,
	};
}

function normalizeSkillSourceTags(sourceTags?: string[] | null): string[] {
	const seen = new Set<string>();

	for (const sourceTag of sourceTags ?? []) {
		const value = sourceTag.trim();
		if (value) {
			seen.add(value);
		}
	}

	return [...seen];
}

function instructionSkillSource(source: RenderedInstructionSkillSource): SystemInstructionSource {
	return {
		identityKey: source.identityKey ?? `skill-instructions:${artifactRefKey(source.skillRef)}`,
		sourceKind: 'skill',
		pluginID: source.skillRef.rootID,
		pluginDisplayName: 'Skill instructions',
		pluginSlug: source.skillRef.rootID,
		displayName: source.displayName,
		sourceSlug: source.skillRef.artifactID,
		text: source.prompt,
		sourceTags: normalizeSkillSourceTags(source.sourceTags),
		isBuiltIn: false,
		skillRef: source.skillRef,
	};
}

function sessionInstructionSources(configuration: SessionConfiguration): SystemInstructionSource[] {
	const sources = new Map<string, SystemInstructionSource>();
	let replacementStarted = false;

	for (const override of configuration.instructions ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				continue;

			case SessionCollectionOverrideMode.Remove:
				sources.delete(override.key);
				continue;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					sources.clear();
					replacementStarted = true;
				}
				break;

			case SessionCollectionOverrideMode.Add:
				break;
		}

		const value = override.value;
		if (!value || (value.text === undefined && value.artifact === undefined)) {
			continue;
		}
		const text = value.text ?? '';

		sources.set(override.key, {
			identityKey: `session-instruction:${override.key}`,
			sourceKind: 'session',
			pluginID: 'session',
			pluginDisplayName: 'Session',
			pluginSlug: 'session',
			displayName: value.label?.trim() || (value.artifact ? 'Saved instruction artifact' : 'Session instructions'),
			sourceSlug: override.key,
			text,
			isBuiltIn: false,
			sessionOverride: structuredClone(override),
		});
	}

	return [...sources.values()];
}

function restoredPromptState(modelDefaultPrompt: string, modelParam?: ModelParam) {
	const restored = modelParam?.systemPrompt?.trim() ?? '';

	if (restored) {
		return {
			prompt: restored,
			includeModelDefault: false as IncludeModelDefaultPreference,
			selectedKeys: [PREVIOUS_CONVO_SYSTEM_PROMPT_IDENTITY_KEY],
		};
	}

	return {
		prompt: null,
		includeModelDefault: modelDefaultPrompt.trim() ? true : ('auto' as IncludeModelDefaultPreference),
		selectedKeys: [],
	};
}

export function useSystemPrompt(args: {
	modelDefaultPrompt: string;
	modelOptionsLoaded: boolean;
	conversationLabel?: string;
}): SystemPromptController {
	const { modelDefaultPrompt, modelOptionsLoaded, conversationLabel = 'Conversation' } = args;

	const [includePreference, setIncludePreference] = useState<IncludeModelDefaultPreference>('auto');
	const [restoredPrompt, setRestoredPrompt] = useState<string | null>(null);
	const [dynamicSources, setDynamicSources] = useState<SystemInstructionSource[]>([]);
	const [rawSelectedKeys, setRawSelectedKeys] = useState<string[]>([]);
	const [sessionInstructionOverrides, setSessionInstructionOverrides] = useState<InstructionOverride[]>([]);
	const selectedKeysRef = useRef<string[]>([]);

	const includeModelDefault =
		includePreference === 'auto' ? modelOptionsLoaded && Boolean(modelDefaultPrompt.trim()) : includePreference;

	const sources = useMemo(() => {
		const restored = restoredPrompt?.trim()
			? previousConversationPrompt(restoredPrompt.trim(), conversationLabel)
			: null;
		return restored ? [restored, ...dynamicSources] : dynamicSources;
	}, [conversationLabel, dynamicSources, restoredPrompt]);

	const sourceByKey = useMemo(() => new Map(sources.map(source => [source.identityKey, source] as const)), [sources]);

	const selectedInstructionSourceKeys = useMemo(
		() => rawSelectedKeys.filter(key => sourceByKey.has(key)),
		[rawSelectedKeys, sourceByKey]
	);

	const selectedInstructionSkillRefs = useMemo(() => {
		const selected = new Set(selectedInstructionSourceKeys);
		const seen = new Set<string>();
		const refs: ArtifactRef[] = [];

		for (const source of sources) {
			if (source.sourceKind !== 'skill' || !source.skillRef || !selected.has(source.identityKey)) {
				continue;
			}

			const key = artifactRefKey(source.skillRef);
			if (!seen.has(key)) {
				seen.add(key);
				refs.push({ rootID: source.skillRef.rootID, artifactID: source.skillRef.artifactID });
			}
		}
		return refs;
	}, [selectedInstructionSourceKeys, sources]);

	const selectedSessionInstructionOverrides = useMemo(() => {
		const selectedKeys = new Set(selectedInstructionSourceKeys);
		const deselectedKeys = new Set(
			sources.flatMap(source =>
				source.sourceKind === 'session' && source.sessionOverride && !selectedKeys.has(source.identityKey)
					? [source.sessionOverride.key]
					: []
			)
		);
		return retainInstructionOverrides(sessionInstructionOverrides, deselectedKeys);
	}, [selectedInstructionSourceKeys, sessionInstructionOverrides, sources]);

	const nonSessionInstructionSourcesByKey = useMemo(
		() =>
			new Map(sources.filter(source => source.sourceKind !== 'session').map(source => [source.identityKey, source])),
		[sources]
	);

	const resolvedSystemPrompt = useMemo(
		() =>
			buildEffectiveSystemPrompt({
				modelDefaultPrompt,
				includeModelDefault,
				selectedInstructionSourceKeys,
				instructionSourcesByKey: sourceByKey,
			}),
		[includeModelDefault, modelDefaultPrompt, selectedInstructionSourceKeys, sourceByKey]
	);

	const additionalSessionInstructionText = useMemo(
		() =>
			buildEffectiveSystemPrompt({
				modelDefaultPrompt: '',
				includeModelDefault: false,
				selectedInstructionSourceKeys: selectedInstructionSourceKeys.filter(key =>
					nonSessionInstructionSourcesByKey.has(key)
				),
				instructionSourcesByKey: nonSessionInstructionSourcesByKey,
			}),
		[nonSessionInstructionSourcesByKey, selectedInstructionSourceKeys]
	);

	const setSelectedKeys = useCallback((next: string[]) => {
		const deduped = dedupeStringArray(next);
		selectedKeysRef.current = deduped;
		setRawSelectedKeys(deduped);
	}, []);

	const setIncludeModelDefault = useCallback((next: boolean) => {
		setIncludePreference(next);
	}, []);

	const toggleInstructionSource = useCallback(
		(identityKey: string) => {
			const previous = selectedKeysRef.current;
			setSelectedKeys(
				previous.includes(identityKey) ? previous.filter(key => key !== identityKey) : [...previous, identityKey]
			);
		},
		[setSelectedKeys]
	);

	const upsertAndSelectInstructionSource = useCallback(
		(source: SystemInstructionSource) => {
			if (source.sourceKind === 'session' && source.sessionOverride) {
				const override = structuredClone(source.sessionOverride);
				setSessionInstructionOverrides(previous => [...previous.filter(item => item.key !== override.key), override]);
			}
			setDynamicSources(previous => {
				const byKey = new Map([
					...previous.map(item => [item.identityKey, item] as const),
					[source.identityKey, source] as const,
				]);
				return [...byKey.values()];
			});

			setSelectedKeys([...selectedKeysRef.current, source.identityKey]);
		},
		[setSelectedKeys]
	);

	const removeInstructionSource = useCallback(
		(identityKey: string) => {
			setDynamicSources(previous => previous.filter(source => source.identityKey !== identityKey));
			setSelectedKeys(selectedKeysRef.current.filter(key => key !== identityKey));
		},
		[setSelectedKeys]
	);

	const addAndSelectInstructionSkillSource = useCallback(
		(source: RenderedInstructionSkillSource) => {
			upsertAndSelectInstructionSource(instructionSkillSource(source));
		},
		[upsertAndSelectInstructionSource]
	);

	const clearSessionInstructionSources = useCallback(() => {
		const retained = selectedKeysRef.current.filter(key => {
			const source = sourceByKey.get(key);
			return source?.sourceKind === 'restored-conversation';
		});
		setSelectedKeys(retained);
	}, [setSelectedKeys, sourceByKey]);

	const clearInstructionSources = useCallback(() => {
		clearSessionInstructionSources();
	}, [clearSessionInstructionSources]);

	const clearAllSystemPromptState = useCallback(() => {
		setDynamicSources([]);
		setSessionInstructionOverrides([]);
		setRestoredPrompt(null);
		setIncludePreference(false);
		setSelectedKeys([]);
	}, [setSelectedKeys]);

	const resetForNewConversation = useCallback(
		(nextModelDefaultPrompt: string) => {
			setDynamicSources([]);
			setSessionInstructionOverrides([]);
			setRestoredPrompt(null);
			setIncludePreference(nextModelDefaultPrompt.trim() ? true : 'auto');
			setSelectedKeys([]);
		},
		[setSelectedKeys]
	);

	const restoreConversationContext = useCallback(
		(nextModelDefaultPrompt: string, modelParam?: ModelParam) => {
			const restored = restoredPromptState(nextModelDefaultPrompt, modelParam);

			setDynamicSources([]);
			setSessionInstructionOverrides([]);
			setRestoredPrompt(restored.prompt);
			setIncludePreference(restored.includeModelDefault);
			setSelectedKeys(restored.selectedKeys);
		},
		[setSelectedKeys]
	);

	const restoreSessionConfiguration = useCallback(
		(configuration: SessionConfiguration) => {
			const clearModelDefault = configuration.modelOverrides?.clear?.includes(ModelDefaultField.SystemPrompt);
			const s = sessionInstructionSources(configuration);

			setRestoredPrompt(null);
			setIncludePreference(clearModelDefault ? false : 'auto');
			setDynamicSources(s);
			setSessionInstructionOverrides(structuredClone(configuration.instructions ?? []));
			setSelectedKeys(s.map(source => source.identityKey));
		},
		[setSelectedKeys]
	);

	const captureSnapshot = useCallback(
		(): SystemPromptSnapshot => ({
			includePreference,
			restoredPrompt,
			dynamicSources: structuredClone(dynamicSources),
			selectedKeys: [...selectedKeysRef.current],
			sessionInstructionOverrides: structuredClone(sessionInstructionOverrides),
		}),
		[dynamicSources, includePreference, restoredPrompt, sessionInstructionOverrides]
	);

	const restoreSnapshot = useCallback(
		(snapshot: SystemPromptSnapshot) => {
			setIncludePreference(snapshot.includePreference);
			setRestoredPrompt(snapshot.restoredPrompt);
			setDynamicSources(structuredClone(snapshot.dynamicSources));
			setSessionInstructionOverrides(structuredClone(snapshot.sessionInstructionOverrides));
			setSelectedKeys(snapshot.selectedKeys);
		},
		[setSelectedKeys]
	);

	return {
		modelDefaultPrompt,
		instructionSources: sources,
		includeModelDefault,
		includeModelDefaultPreference: includePreference === 'auto' ? undefined : includePreference,
		selectedInstructionSourceKeys,
		selectedInstructionSkillRefs,
		resolvedSystemPrompt,
		selectedSessionInstructionOverrides,
		additionalSessionInstructionText,
		setIncludeModelDefault,
		toggleInstructionSource,
		upsertAndSelectInstructionSource,
		removeInstructionSource,
		addAndSelectInstructionSkillSource,
		clearSessionInstructionSources,
		clearInstructionSources,
		clearAllSystemPromptState,
		resetForNewConversation,
		restoreConversationContext,
		restoreSessionConfiguration,
		captureSnapshot,
		restoreSnapshot,
	};
}
