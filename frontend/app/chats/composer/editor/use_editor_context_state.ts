import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ReasoningLevel } from '@/spec/inference';
import type { IncludePreviousMessages, UIModelOption } from '@/spec/model';
import type {
	SessionConfiguration,
	SessionModelDefaultsOverride,
	UIRestorableConversationContext,
} from '@/spec/session_base';
import { ReasoningType } from '@/spec/inference';
import { DefaultUIModelOption } from '@/spec/model';
import { SessionModelDefaultField } from '@/spec/session_base';

import { getSupportedReasoningLevels } from '@/lib/model_capability_helpers';

import type { ModelCatalogUnavailableReason } from '@/apis/model_management';
import { modelManagementAPI } from '@/apis/baseapi';
import { isModelCatalogUnavailableError } from '@/apis/model_management';

import {
	buildModelOptionsWithPreviousMessages,
	findRestorableModelOption,
	isHybridReasoningModel,
	resolveRestoredSelectedModel,
} from '@/chats/composer/models/model_option_helpers';
import {
	setHybridReasoningPreference,
	setHybridTokensPreference,
	setReasoningLevelPreference,
	setTemperaturePreference,
} from '@/chats/composer/models/request_preferences';

type ComposerModelSelectionSource = 'session' | 'agent';

function requestPatchFromSessionOverrides(overrides?: SessionModelDefaultsOverride) {
	const source: SessionModelDefaultsOverride = overrides ?? {};

	const defaults = {
		...(source.stream === undefined ? {} : { stream: source.stream }),
		...(source.maxPromptTokens === undefined ? {} : { maxPromptTokens: source.maxPromptTokens }),
		...(source.maxOutputTokens === undefined ? {} : { maxOutputTokens: source.maxOutputTokens }),
		...(source.temperature === undefined ? {} : { temperature: source.temperature }),
		...(source.systemPrompt === undefined ? {} : { systemPrompt: source.systemPrompt }),
		...(source.timeoutMS === undefined ? {} : { timeoutMS: source.timeoutMS }),
		...(source.reasoning ? { reasoning: structuredClone(source.reasoning) } : {}),
		...(source.cacheControl ? { cacheControl: structuredClone(source.cacheControl) } : {}),
		...(source.output ? { output: structuredClone(source.output) } : {}),
		...(source.stopSequences ? { stopSequences: [...source.stopSequences] } : {}),
		...(source.adapterParameters ? { adapterParameters: structuredClone(source.adapterParameters) } : {}),
	};

	const knownClearFields = new Set(Object.values(SessionModelDefaultField));
	const clear = (source.clear ?? []).filter(field => knownClearFields.has(field as string as SessionModelDefaultField));

	if (Object.keys(defaults).length === 0 && clear.length === 0) {
		return undefined;
	}

	return {
		...(Object.keys(defaults).length > 0 ? { defaults } : {}),
		...(clear.length > 0 ? { clear } : {}),
	};
}

function includePreviousMessagesFromSession(configuration: SessionConfiguration): IncludePreviousMessages {
	if (configuration.history?.all) {
		return 'all';
	}

	return Math.max(0, configuration.history?.includePreviousUserTurns ?? 0);
}

export interface ComposerContextController {
	modelOptions: UIModelOption;

	selectedModel: UIModelOption;
	allOptions: UIModelOption[];
	modelOptionsLoaded: boolean;
	hasRunnableModel: boolean;
	modelCatalogUnavailableReason: ModelCatalogUnavailableReason | null;
	modelCatalogError: string | null;

	modelSelectionSource: ComposerModelSelectionSource;
	isHybridReasoningEnabled: boolean;
	includePreviousMessages: IncludePreviousMessages;

	handleSetSelectedModel: Dispatch<SetStateAction<UIModelOption>>;
	handleSetIsHybridReasoningEnabled: (enabled?: boolean) => void;
	setIncludePreviousMessages: Dispatch<SetStateAction<IncludePreviousMessages>>;
	setModelSelectionSource: (source: ComposerModelSelectionSource) => void;
	setAgentModelPreview: (model: UIModelOption | undefined, agentOwnsModel: boolean) => void;

	setTemperature(temp?: number): void;
	setReasoningLevel(level?: ReasoningLevel): void;
	setHybridTokens(tokens?: number): void;

	applyAdvancedModel(updatedModel: UIModelOption): void;
	restoreConversationContext(context: UIRestorableConversationContext): UIModelOption | null;
	restoreSessionConfiguration(configuration: SessionConfiguration): UIModelOption | null;
	resetForNewConversation(): UIModelOption;

	reasoningLevelOptions: ReasoningLevel[];
}

export function useComposerContextState(): ComposerContextController {
	const [selectedModel, setSelectedModel] = useState(DefaultUIModelOption);
	const [allOptions, setAllOptions] = useState<UIModelOption[]>([]);
	const [modelOptionsLoaded, setModelOptionsLoaded] = useState(false);
	const [hasRunnableModel, setHasRunnableModel] = useState(false);
	const [modelCatalogUnavailableReason, setModelCatalogUnavailableReason] =
		useState<ModelCatalogUnavailableReason | null>(null);
	const [modelCatalogError, setModelCatalogError] = useState<string | null>(null);
	const [isHybridReasoningEnabled, setIsHybridReasoningEnabled] = useState(true);
	const [includePreviousMessages, setIncludePreviousMessages] = useState<IncludePreviousMessages>(
		DefaultUIModelOption.includePreviousMessages
	);
	const [modelSelectionSource, setModelSelectionSourceState] = useState<ComposerModelSelectionSource>('session');

	const selectedModelRef = useRef(selectedModel);
	const allOptionsRef = useRef(allOptions);
	const defaultModelRef = useRef(DefaultUIModelOption);
	const hybridReasoningRef = useRef(isHybridReasoningEnabled);
	const pendingRestoreRef = useRef<UIRestorableConversationContext | null>(null);
	const pendingSessionConfigurationRef = useRef<SessionConfiguration | null>(null);
	const modelSelectionSourceRef = useRef<ComposerModelSelectionSource>('session');

	const setModelSelectionSource = useCallback((source: ComposerModelSelectionSource) => {
		modelSelectionSourceRef.current = source;
		setModelSelectionSourceState(source);
	}, []);

	const applySelectedModel = useCallback(
		(
			update: SetStateAction<UIModelOption>,
			options?: {
				syncHybridReasoning?: boolean;
			}
		) => {
			const current = selectedModelRef.current;
			const next = typeof update === 'function' ? update(current) : update;
			const nextHybrid =
				options?.syncHybridReasoning === true ? isHybridReasoningModel(next) : hybridReasoningRef.current;

			selectedModelRef.current = next;
			hybridReasoningRef.current = nextHybrid;

			setSelectedModel(next);
			setIsHybridReasoningEnabled(nextHybrid);
		},
		[]
	);

	const applyRestoredContext = useCallback((context: UIRestorableConversationContext, options: UIModelOption[]) => {
		const fallback = defaultModelRef.current ?? options[0] ?? DefaultUIModelOption;
		const next = resolveRestoredSelectedModel(options, fallback, context.modelRef, context.modelParam);

		selectedModelRef.current = next;
		hybridReasoningRef.current = isHybridReasoningModel(next);

		setSelectedModel(next);
		setIsHybridReasoningEnabled(isHybridReasoningModel(next));
		setIncludePreviousMessages(next.includePreviousMessages);

		return next;
	}, []);

	const applyRestoredSessionConfiguration = useCallback(
		(configuration: SessionConfiguration, options: UIModelOption[]) => {
			const fallback = defaultModelRef.current ?? options[0] ?? DefaultUIModelOption;
			const resolved = configuration.model ? findRestorableModelOption(options, configuration.model) : undefined;
			const requestPatch = requestPatchFromSessionOverrides(configuration.modelOverrides);
			const restored = {
				...(resolved ?? fallback),
				...(requestPatch
					? {
							requestPatch,
						}
					: {}),
			} as UIModelOption;
			const reasoningCleared =
				configuration.modelOverrides?.clear?.includes(SessionModelDefaultField.Reasoning) ?? false;
			const nextHybridReasoningEnabled = isHybridReasoningModel(restored) && !reasoningCleared;

			selectedModelRef.current = restored;
			hybridReasoningRef.current = nextHybridReasoningEnabled;

			setSelectedModel(restored);
			setIsHybridReasoningEnabled(nextHybridReasoningEnabled);
			setIncludePreviousMessages(includePreviousMessagesFromSession(configuration));

			// An omitted Session model means only that there is no explicit
			// override. Agent ownership is established later by Agent resolution,
			// not inferred from the absence of configuration.model.
			setModelSelectionSource('session');

			return restored;
		},
		[setModelSelectionSource]
	);

	useEffect(() => {
		let cancelled = false;

		void modelManagementAPI
			.getCatalog()
			.then(result => {
				if (cancelled) {
					return;
				}

				const nextDefault = result.defaultOption;

				allOptionsRef.current = result.options;
				defaultModelRef.current = nextDefault;

				setAllOptions(result.options);
				setModelOptionsLoaded(true);
				setHasRunnableModel(true);
				setModelCatalogUnavailableReason(null);
				setModelCatalogError(null);

				const pendingSessionConfiguration = pendingSessionConfigurationRef.current;
				if (pendingSessionConfiguration) {
					pendingSessionConfigurationRef.current = null;
					applyRestoredSessionConfiguration(pendingSessionConfiguration, result.options);
					return;
				}

				const pendingRestore = pendingRestoreRef.current;
				if (pendingRestore) {
					pendingRestoreRef.current = null;
					applyRestoredContext(pendingRestore, result.options);
					return;
				}

				selectedModelRef.current = nextDefault;
				hybridReasoningRef.current = isHybridReasoningModel(nextDefault);

				setSelectedModel(nextDefault);
				setIsHybridReasoningEnabled(isHybridReasoningModel(nextDefault));
				setIncludePreviousMessages(nextDefault.includePreviousMessages);
			})
			.catch((error: unknown) => {
				if (!cancelled) {
					console.error('Failed to load Composer model options:', error);

					allOptionsRef.current = [];
					defaultModelRef.current = DefaultUIModelOption;
					selectedModelRef.current = DefaultUIModelOption;
					hybridReasoningRef.current = false;

					setAllOptions([]);
					setSelectedModel(DefaultUIModelOption);
					setIsHybridReasoningEnabled(false);
					setIncludePreviousMessages(DefaultUIModelOption.includePreviousMessages);
					setModelOptionsLoaded(false);
					setHasRunnableModel(false);
					setModelCatalogUnavailableReason(isModelCatalogUnavailableError(error) ? error.reason : null);
					setModelCatalogError(
						isModelCatalogUnavailableError(error) ? null : 'Model configuration could not be loaded.'
					);
				}
			});

		return () => {
			cancelled = true;
		};
	}, [applyRestoredContext, applyRestoredSessionConfiguration]);

	const handleSetSelectedModel = useCallback(
		(update: SetStateAction<UIModelOption>) => {
			setModelSelectionSource('session');
			applySelectedModel(update, {
				syncHybridReasoning: true,
			});
		},
		[applySelectedModel, setModelSelectionSource]
	);

	const handleSetIsHybridReasoningEnabled = useCallback(
		(enabled?: boolean) => {
			const fallback = isHybridReasoningModel(selectedModelRef.current);
			const next = enabled ?? fallback;

			applySelectedModel(current => ({
				...current,
				requestPatch: setHybridReasoningPreference(current.requestPatch, enabled),
			}));

			hybridReasoningRef.current = next;
			setIsHybridReasoningEnabled(next);
		},
		[applySelectedModel]
	);

	const setAgentModelPreview = useCallback(
		(model: UIModelOption | undefined, agentOwnsModel: boolean) => {
			if (model) {
				// Model identity is Agent-owned, while sparse request preferences
				// remain Session-owned. Returning to the Agent model must not
				// silently clear advanced model overrides.
				const sessionRequestPatch = selectedModelRef.current.requestPatch;
				applySelectedModel(
					{
						...model,
						...(sessionRequestPatch ? { requestPatch: structuredClone(sessionRequestPatch) } : {}),
					},
					{ syncHybridReasoning: true }
				);
			} else if (!agentOwnsModel && modelSelectionSourceRef.current === 'agent') {
				// Moving from an Agent-owned Model to an Agent with no Model must
				// not leave the previous Agent's model looking like the fallback.
				// Preserve an explicit user/session choice, but otherwise return
				// to the catalog default.
				const fallback = defaultModelRef.current ?? allOptionsRef.current[0] ?? selectedModelRef.current;
				applySelectedModel(
					{
						...fallback,
						...(selectedModelRef.current.requestPatch
							? { requestPatch: structuredClone(selectedModelRef.current.requestPatch) }
							: {}),
					},
					{ syncHybridReasoning: true }
				);
			}

			setModelSelectionSource(agentOwnsModel ? 'agent' : 'session');
		},
		[applySelectedModel, setModelSelectionSource]
	);

	const setTemperature = useCallback(
		(temperature?: number) => {
			applySelectedModel(current => ({
				...current,
				requestPatch: setTemperaturePreference(current.requestPatch, temperature),
			}));
		},
		[applySelectedModel]
	);

	const setReasoningLevel = useCallback(
		(level: ReasoningLevel) => {
			applySelectedModel(current => {
				if (current.reasoning?.type !== ReasoningType.SingleWithLevels) {
					return current;
				}

				return {
					...current,
					requestPatch: setReasoningLevelPreference(current.requestPatch, level),
				};
			});
		},
		[applySelectedModel]
	);

	const setHybridTokens = useCallback(
		(tokens?: number) => {
			applySelectedModel(current => ({
				...current,
				requestPatch: setHybridTokensPreference(current.requestPatch, tokens),
			}));
		},
		[applySelectedModel]
	);

	const applyAdvancedModel = useCallback(
		(updated: UIModelOption) => {
			applySelectedModel(updated);
		},
		[applySelectedModel]
	);

	const restoreConversationContext = useCallback(
		(context: UIRestorableConversationContext) => {
			pendingRestoreRef.current = context;
			pendingSessionConfigurationRef.current = null;

			if (!modelOptionsLoaded) {
				return null;
			}

			const selected = applyRestoredContext(context, allOptionsRef.current);
			pendingRestoreRef.current = null;
			return selected;
		},
		[applyRestoredContext, modelOptionsLoaded]
	);

	const restoreSessionConfiguration = useCallback(
		(configuration: SessionConfiguration) => {
			pendingRestoreRef.current = null;

			// See applyRestoredSessionConfiguration: do not render an Agent
			// ownership badge until the selected Agent actually resolves a Model.
			setModelSelectionSource('session');

			if (!modelOptionsLoaded) {
				pendingSessionConfigurationRef.current = configuration;
				return null;
			}

			pendingSessionConfigurationRef.current = null;
			return applyRestoredSessionConfiguration(configuration, allOptionsRef.current);
		},
		[applyRestoredSessionConfiguration, modelOptionsLoaded, setModelSelectionSource]
	);

	const resetForNewConversation = useCallback(() => {
		pendingRestoreRef.current = null;
		pendingSessionConfigurationRef.current = null;

		const next = defaultModelRef.current ?? allOptionsRef.current[0] ?? DefaultUIModelOption;
		setModelSelectionSource('session');

		selectedModelRef.current = next;
		hybridReasoningRef.current = isHybridReasoningModel(next);

		setSelectedModel(next);
		setIsHybridReasoningEnabled(isHybridReasoningModel(next));
		setIncludePreviousMessages(next.includePreviousMessages);

		return next;
	}, [setModelSelectionSource]);

	const modelOptions = useMemo(
		() => buildModelOptionsWithPreviousMessages(selectedModel, includePreviousMessages),
		[includePreviousMessages, selectedModel]
	);

	return {
		modelOptions,
		selectedModel,
		allOptions,
		modelOptionsLoaded,
		hasRunnableModel,
		modelCatalogUnavailableReason,
		modelCatalogError,
		modelSelectionSource,
		isHybridReasoningEnabled,
		includePreviousMessages,
		handleSetSelectedModel,
		handleSetIsHybridReasoningEnabled,
		setIncludePreviousMessages,
		setModelSelectionSource,
		setAgentModelPreview,
		setTemperature,
		setReasoningLevel,
		setHybridTokens,
		applyAdvancedModel,
		restoreConversationContext,
		restoreSessionConfiguration,
		resetForNewConversation,
		reasoningLevelOptions: getSupportedReasoningLevels(selectedModel.capabilities),
	};
}
