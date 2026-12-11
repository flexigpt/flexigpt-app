import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import type { ReasoningLevel } from '@/spec/inference';
import type { IncludePreviousMessages } from '@/spec/model';
import type { SessionConfiguration } from '@/spec/session/base';
import type { UIRestorableConversationContext } from '@/spec/session/ui_conversation';
import type { UIModelOption } from '@/spec/session/ui_model';
import { ReasoningType } from '@/spec/inference';
import { DefaultUIModelOption, UIModelSelectionSource } from '@/spec/session/ui_model';

import { getSupportedReasoningLevels } from '@/lib/model_capability_helpers';

import type { ModelCatalogUnavailableReason } from '@/apis/model_management';
import { modelManagementAPI } from '@/apis/baseapi';
import { isModelCatalogUnavailableError, modelRefEqual } from '@/apis/model_management';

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
import { modelRequestPatchFromSessionOverrides } from '@/chats/workflowsession/model_request_patch';

function includePreviousMessagesFromSession(configuration: SessionConfiguration): IncludePreviousMessages {
	if (!configuration.history || configuration.history.all) {
		return DefaultUIModelOption.includePreviousMessages;
	}
	return Math.max(0, configuration.history.includePreviousUserTurns ?? 0);
}

function unavailableModel(ref: ArtifactRef, revision?: number, digest?: string): UIModelOption {
	return {
		...DefaultUIModelOption,
		model: { ...ref },
		modelArtifactRevision: revision,
		modelDefinitionDigest: digest,
		logicalName: 'unavailable-model',
		modelDisplayName: 'Unavailable Model',
		providerDisplayName: 'Unavailable Provider',
	};
}

export interface ComposerContextController {
	modelOptions: UIModelOption;
	selectedModel: UIModelOption;
	allOptions: UIModelOption[];
	modelOptionsLoaded: boolean;
	hasRunnableModel: boolean;
	modelCatalogUnavailableReason: ModelCatalogUnavailableReason | null;
	modelCatalogError: string | null;
	modelSelectionSource: UIModelSelectionSource;
	isHybridReasoningEnabled: boolean;
	includePreviousMessages: IncludePreviousMessages;
	handleSetSelectedModel: Dispatch<SetStateAction<UIModelOption>>;
	handleSetIsHybridReasoningEnabled: (enabled?: boolean) => void;
	setIncludePreviousMessages: Dispatch<SetStateAction<IncludePreviousMessages>>;
	setModelSelectionSource: (source: UIModelSelectionSource) => void;
	setAgentModelPreview: (
		model: UIModelOption | undefined,
		agentModelRef: ArtifactRef | undefined,
		forceAgent?: boolean
	) => void;
	useApplicationModel: () => void;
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
	const [modelCatalogUnavailableReason, setModelCatalogUnavailableReason] =
		useState<ModelCatalogUnavailableReason | null>(null);
	const [modelCatalogError, setModelCatalogError] = useState<string | null>(null);
	const [isHybridReasoningEnabled, setIsHybridReasoningEnabled] = useState(false);
	const [includePreviousMessages, setIncludePreviousMessages] = useState<IncludePreviousMessages>(
		DefaultUIModelOption.includePreviousMessages
	);
	const [modelSelectionSource, setModelSelectionSourceState] = useState(UIModelSelectionSource.Application);

	const selectedModelRef = useRef(selectedModel);
	const allOptionsRef = useRef(allOptions);
	const defaultModelRef = useRef(DefaultUIModelOption);
	const pendingRestoreRef = useRef<UIRestorableConversationContext | null>(null);
	const pendingConfigurationRef = useRef<SessionConfiguration | null>(null);
	const modelSelectionSourceRef = useRef(UIModelSelectionSource.Application);

	const setModelSelectionSource = useCallback((source: UIModelSelectionSource) => {
		modelSelectionSourceRef.current = source;
		setModelSelectionSourceState(source);
	}, []);

	const applySelectedModel = useCallback((next: UIModelOption) => {
		selectedModelRef.current = next;
		setSelectedModel(next);
		setIsHybridReasoningEnabled(isHybridReasoningModel(next));
	}, []);

	const applyRestoredContext = useCallback(
		(context: UIRestorableConversationContext, options: UIModelOption[]) => {
			const fallback = defaultModelRef.current;
			const restored =
				context.modelRef && !findRestorableModelOption(options, context.modelRef)
					? unavailableModel(context.modelRef)
					: resolveRestoredSelectedModel(options, fallback, context.modelRef, context.modelParam);

			applySelectedModel(restored);
			setIncludePreviousMessages(restored.includePreviousMessages);
			setModelSelectionSource(context.modelRef ? UIModelSelectionSource.Session : UIModelSelectionSource.Application);
			return restored;
		},
		[applySelectedModel, setModelSelectionSource]
	);

	const applyRestoredSessionConfiguration = useCallback(
		(configuration: SessionConfiguration, options: UIModelOption[]) => {
			const resolved = configuration.model ? findRestorableModelOption(options, configuration.model) : undefined;
			const base = configuration.model
				? (resolved ??
					unavailableModel(
						configuration.model,
						configuration.model.expectedRevision,
						configuration.model.expectedDigest
					))
				: defaultModelRef.current;
			const restored: UIModelOption = {
				...base,
				requestPatch: modelRequestPatchFromSessionOverrides(configuration.modelOverrides),
			};

			applySelectedModel(restored);
			setIncludePreviousMessages(includePreviousMessagesFromSession(configuration));
			setModelSelectionSource(
				configuration.model ? UIModelSelectionSource.Session : UIModelSelectionSource.Application
			);
			return restored;
		},
		[applySelectedModel, setModelSelectionSource]
	);

	useEffect(() => {
		let stopped = false;
		void modelManagementAPI
			.getCatalog()
			.then(catalog => {
				if (stopped) {
					return;
				}
				allOptionsRef.current = catalog.options;
				defaultModelRef.current = catalog.defaultOption;
				setAllOptions(catalog.options);
				setModelOptionsLoaded(true);
				setModelCatalogUnavailableReason(null);
				setModelCatalogError(null);

				const configuration = pendingConfigurationRef.current;
				if (configuration) {
					pendingConfigurationRef.current = null;
					applyRestoredSessionConfiguration(configuration, catalog.options);
					return;
				}
				const context = pendingRestoreRef.current;
				if (context) {
					pendingRestoreRef.current = null;
					applyRestoredContext(context, catalog.options);
					return;
				}

				applySelectedModel(catalog.defaultOption);
				setIncludePreviousMessages(catalog.defaultOption.includePreviousMessages);
			})
			.catch((error: unknown) => {
				if (stopped) {
					return;
				}
				allOptionsRef.current = [];
				setAllOptions([]);
				setModelOptionsLoaded(true);
				setModelCatalogUnavailableReason(isModelCatalogUnavailableError(error) ? error.reason : null);
				setModelCatalogError(isModelCatalogUnavailableError(error) ? null : 'Model configuration could not be loaded.');
			});

		return () => {
			stopped = true;
		};
	}, [applyRestoredContext, applyRestoredSessionConfiguration, applySelectedModel]);

	const handleSetSelectedModel = useCallback(
		(update: SetStateAction<UIModelOption>) => {
			const current = selectedModelRef.current;
			const selected = typeof update === 'function' ? update(current) : update;
			applySelectedModel({
				...selected,
				requestPatch: selected.requestPatch ?? current.requestPatch,
			});
			setModelSelectionSource(UIModelSelectionSource.Session);
		},
		[applySelectedModel, setModelSelectionSource]
	);

	const useApplicationModel = useCallback(() => {
		applySelectedModel({
			...defaultModelRef.current,
			requestPatch: selectedModelRef.current.requestPatch,
		});
		setModelSelectionSource(UIModelSelectionSource.Application);
	}, [applySelectedModel, setModelSelectionSource]);

	const setAgentModelPreview = useCallback(
		(model: UIModelOption | undefined, agentModelRef: ArtifactRef | undefined, forceAgent = false) => {
			if (modelSelectionSourceRef.current === UIModelSelectionSource.Session && !forceAgent) {
				return;
			}

			const patch = selectedModelRef.current.requestPatch;
			if (agentModelRef) {
				applySelectedModel({
					...(model ?? unavailableModel(agentModelRef)),
					requestPatch: patch,
				});
				setModelSelectionSource(UIModelSelectionSource.Agent);
				return;
			}

			if (forceAgent || modelSelectionSourceRef.current === UIModelSelectionSource.Agent) {
				applySelectedModel({
					...defaultModelRef.current,
					requestPatch: patch,
				});
			}
			setModelSelectionSource(UIModelSelectionSource.Application);
		},
		[applySelectedModel, setModelSelectionSource]
	);

	const handleSetIsHybridReasoningEnabled = useCallback(
		(enabled?: boolean) => {
			applySelectedModel({
				...selectedModelRef.current,
				requestPatch: setHybridReasoningPreference(selectedModelRef.current.requestPatch, enabled),
			});
		},
		[applySelectedModel]
	);

	const setTemperature = useCallback(
		(temperature?: number) => {
			applySelectedModel({
				...selectedModelRef.current,
				requestPatch: setTemperaturePreference(selectedModelRef.current.requestPatch, temperature),
			});
		},
		[applySelectedModel]
	);

	const setReasoningLevel = useCallback(
		(level?: ReasoningLevel) => {
			const current = selectedModelRef.current;
			if (
				current.reasoning?.type !== ReasoningType.SingleWithLevels &&
				current.requestPatch?.defaults?.reasoning?.type !== ReasoningType.SingleWithLevels
			) {
				return;
			}
			applySelectedModel({
				...current,
				requestPatch: setReasoningLevelPreference(current.requestPatch, level),
			});
		},
		[applySelectedModel]
	);

	const setHybridTokens = useCallback(
		(tokens?: number) => {
			applySelectedModel({
				...selectedModelRef.current,
				requestPatch: setHybridTokensPreference(selectedModelRef.current.requestPatch, tokens),
			});
		},
		[applySelectedModel]
	);

	const restoreConversationContext = useCallback(
		(context: UIRestorableConversationContext) => {
			pendingConfigurationRef.current = null;
			if (!modelOptionsLoaded) {
				pendingRestoreRef.current = context;
				return null;
			}
			pendingRestoreRef.current = null;
			return applyRestoredContext(context, allOptionsRef.current);
		},
		[applyRestoredContext, modelOptionsLoaded]
	);

	const restoreSessionConfiguration = useCallback(
		(configuration: SessionConfiguration) => {
			pendingRestoreRef.current = null;
			if (!modelOptionsLoaded) {
				pendingConfigurationRef.current = structuredClone(configuration);
				return null;
			}
			pendingConfigurationRef.current = null;
			return applyRestoredSessionConfiguration(configuration, allOptionsRef.current);
		},
		[applyRestoredSessionConfiguration, modelOptionsLoaded]
	);

	const resetForNewConversation = useCallback(() => {
		pendingRestoreRef.current = null;
		pendingConfigurationRef.current = null;
		const next = { ...defaultModelRef.current, requestPatch: undefined };
		applySelectedModel(next);
		setIncludePreviousMessages(next.includePreviousMessages);
		setModelSelectionSource(UIModelSelectionSource.Application);
		return next;
	}, [applySelectedModel, setModelSelectionSource]);

	const modelOptions = useMemo(
		() => buildModelOptionsWithPreviousMessages(selectedModel, includePreviousMessages),
		[includePreviousMessages, selectedModel]
	);
	const hasRunnableModel = allOptions.some(option => modelRefEqual(option.model, selectedModel.model));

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
		useApplicationModel,
		setTemperature,
		setReasoningLevel,
		setHybridTokens,
		applyAdvancedModel: applySelectedModel,
		restoreConversationContext,
		restoreSessionConfiguration,
		resetForNewConversation,
		reasoningLevelOptions: getSupportedReasoningLevels(selectedModel.capabilities),
	};
}
