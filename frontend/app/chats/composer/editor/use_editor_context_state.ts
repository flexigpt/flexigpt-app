import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import type { ReasoningLevel } from '@/spec/inference';
import type { IncludePreviousMessages } from '@/spec/model';
import type { SessionConfiguration, SessionHistorySelection } from '@/spec/session/base';
import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import { ReasoningType } from '@/spec/inference';
import { DefaultUIModelOption, UIModelSelectionSource } from '@/spec/session/ui_model';

import { getSupportedReasoningLevels } from '@/lib/model_capability_helpers';

import type { ModelCatalogUnavailableReason } from '@/apis/model_catalog_error';
import { modelManagementAPI, workflowSessionManagementAPI } from '@/apis/baseapi';
import { isModelCatalogUnavailableError } from '@/apis/model_catalog_error';
import { modelRefEqual } from '@/apis/model_management';

import {
	buildModelOptionsWithPreviousMessages,
	findRestorableModelOption,
	isHybridReasoningModel,
} from '@/chats/composer/models/model_option_helpers';
import {
	setHybridReasoningPreference,
	setHybridTokensPreference,
	setReasoningLevelPreference,
	setTemperaturePreference,
} from '@/chats/composer/models/request_preferences';
import { modelRequestPatchFromSessionOverrides } from '@/models/model_request_patch';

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

function applicationDefaultModelOption(options: UIModelOption[], selection: SessionArtifactSelection): UIModelOption {
	return (
		options.find(option => modelRefEqual(option.model, selection)) ??
		unavailableModel(selection, selection.expectedRevision, selection.expectedDigest)
	);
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
	historySelection?: SessionHistorySelection;
	handleSetSelectedModel: Dispatch<SetStateAction<UIModelOption>>;
	handleSetIsHybridReasoningEnabled: (enabled?: boolean) => void;
	setIncludePreviousMessages: (value: IncludePreviousMessages) => void;
	setModelSelectionSource: (source: UIModelSelectionSource) => void;
	useApplicationModel: () => void;
	setTemperature(temp?: number): void;
	setReasoningLevel(level?: ReasoningLevel): void;
	setHybridTokens(tokens?: number): void;
	applyAdvancedModel(updatedModel: UIModelOption): void;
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
	const [includePreviousMessages, setIncludePreviousMessagesState] = useState<IncludePreviousMessages>(
		DefaultUIModelOption.includePreviousMessages
	);
	const [historySelectionExplicit, setHistorySelectionExplicit] = useState(false);
	const [modelSelectionSource, setModelSelectionSourceState] = useState(UIModelSelectionSource.Application);

	const selectedModelRef = useRef(selectedModel);
	const allOptionsRef = useRef(allOptions);
	const defaultModelRef = useRef<UIModelOption | null>(null);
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
				: (defaultModelRef.current ?? DefaultUIModelOption);
			const restored: UIModelOption = {
				...base,
				requestPatch: modelRequestPatchFromSessionOverrides(configuration.modelOverrides),
			};

			applySelectedModel(restored);
			setIncludePreviousMessagesState(includePreviousMessagesFromSession(configuration));
			setHistorySelectionExplicit(
				configuration.history?.all !== undefined || configuration.history?.includePreviousUserTurns !== undefined
			);
			setModelSelectionSource(
				configuration.model ? UIModelSelectionSource.Session : UIModelSelectionSource.Application
			);
			return restored;
		},
		[applySelectedModel, setModelSelectionSource]
	);

	useEffect(() => {
		let stopped = false;
		void (async () => {
			const [catalogResult, applicationDefaultResult] = await Promise.allSettled([
				modelManagementAPI.getCatalog(),
				workflowSessionManagementAPI.resolveApplicationDefaultModel(),
			]);

			if (stopped) {
				return;
			}

			if (catalogResult.status !== 'fulfilled') {
				allOptionsRef.current = [];
				defaultModelRef.current = null;
				setAllOptions([]);
				setModelOptionsLoaded(true);
				setModelCatalogUnavailableReason(
					isModelCatalogUnavailableError(catalogResult.reason) ? catalogResult.reason.reason : null
				);
				setModelCatalogError(
					isModelCatalogUnavailableError(catalogResult.reason) ? null : 'Model configuration could not be loaded.'
				);
				return;
			}

			const catalog = catalogResult.value;
			const applicationDefault =
				applicationDefaultResult.status === 'fulfilled'
					? applicationDefaultModelOption(catalog.options, applicationDefaultResult.value)
					: undefined;

			allOptionsRef.current = catalog.options;
			defaultModelRef.current = applicationDefault ?? null;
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

			const initialModel = applicationDefault ?? DefaultUIModelOption;
			applySelectedModel(initialModel);
			setIncludePreviousMessagesState(initialModel.includePreviousMessages);
			setHistorySelectionExplicit(false);
		})();

		return () => {
			stopped = true;
		};
	}, [applyRestoredSessionConfiguration, applySelectedModel]);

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
		const defaultModel = defaultModelRef.current ?? DefaultUIModelOption;
		applySelectedModel({
			...defaultModel,
			requestPatch: selectedModelRef.current.requestPatch,
		});
		setModelSelectionSource(UIModelSelectionSource.Application);
	}, [applySelectedModel, setModelSelectionSource]);

	const setIncludePreviousMessages = useCallback((value: IncludePreviousMessages) => {
		setIncludePreviousMessagesState(value);
		setHistorySelectionExplicit(true);
	}, []);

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

	const restoreSessionConfiguration = useCallback(
		(configuration: SessionConfiguration) => {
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
		pendingConfigurationRef.current = null;
		const next = { ...(defaultModelRef.current ?? DefaultUIModelOption), requestPatch: undefined };
		applySelectedModel(next);
		setIncludePreviousMessagesState(next.includePreviousMessages);
		setHistorySelectionExplicit(false);
		setModelSelectionSource(UIModelSelectionSource.Application);
		return next;
	}, [applySelectedModel, setModelSelectionSource]);

	const historySelection = useMemo<SessionHistorySelection | undefined>(
		() =>
			historySelectionExplicit
				? includePreviousMessages === 'all'
					? { all: true }
					: { includePreviousUserTurns: includePreviousMessages }
				: undefined,
		[historySelectionExplicit, includePreviousMessages]
	);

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
		historySelection,
		handleSetSelectedModel,
		handleSetIsHybridReasoningEnabled,
		setIncludePreviousMessages,
		setModelSelectionSource,
		useApplicationModel,
		setTemperature,
		setReasoningLevel,
		setHybridTokens,
		applyAdvancedModel: applySelectedModel,
		restoreSessionConfiguration,
		resetForNewConversation,
		reasoningLevelOptions: getSupportedReasoningLevels(selectedModel.capabilities),
	};
}
