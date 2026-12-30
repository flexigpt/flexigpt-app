import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { modelAppAPI, workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { sameArtifactRef } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { ReasoningLevel } from '@/appsdk/models/spec/inference';
import type { IncludePreviousMessages } from '@/appsdk/models/spec/model';
import type { ModelCatalogUnavailableReason } from '@/appsdk/models/spec/model_catalog_error';
import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { ReasoningType } from '@/appsdk/models/spec/inference';
import { isModelCatalogUnavailableError } from '@/appsdk/models/spec/model_catalog_error';
import { DefaultUIModelOption, UIModelSelectionSource } from '@/appsdk/models/spec/ui_model';
import { getSupportedReasoningLevels } from '@/appsdk/models/lib/model_capability_helpers';
import {
	buildModelOptionsWithPreviousMessages,
	findRestorableModelOption,
	isHybridReasoningModel,
} from '@/appsdk/models/lib/model_option_helpers';
import { modelRequestPatchFromSessionOverrides } from '@/appsdk/models/lib/model_request_patch';
import {
	setHybridReasoningPreference,
	setHybridTokensPreference,
	setReasoningLevelPreference,
	setTemperaturePreference,
} from '@/appsdk/models/lib/model_request_preferences';

import type { SessionConfiguration, SessionHistorySelection } from '@/appsdk/sessions/spec/base';
import type { SessionArtifactSelection } from '@/appsdk/sessions/spec/base_core';

function includePreviousMessagesFromSession(configuration: SessionConfiguration): IncludePreviousMessages {
	if (configuration.history?.all === true) {
		return 'all';
	}
	const previousUserTurns = configuration.history?.includePreviousUserTurns;
	return previousUserTurns === undefined
		? DefaultUIModelOption.includePreviousMessages
		: Math.max(0, previousUserTurns);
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
		options.find(option => sameArtifactRef(option.model, selection)) ??
		unavailableModel(selection, selection.expectedRevision, selection.expectedDigest)
	);
}

export interface SessionModelPreferencesSnapshot {
	selectedModel: UIModelOption;
	includePreviousMessages: IncludePreviousMessages;
	modelSelectionSource: UIModelSelectionSource;
	pendingConfiguration: SessionConfiguration | null;
	modelIntentChanged: boolean;
	historyIntentChanged: boolean;
}

export interface SessionModelPreferencesController {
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
	reasoningLevelOptions: ReasoningLevel[];
	handleSetSelectedModel: Dispatch<SetStateAction<UIModelOption>>;
	handleSetIsHybridReasoningEnabled: (enabled?: boolean) => void;
	setIncludePreviousMessages: (value: IncludePreviousMessages) => void;
	setModelSelectionSource: (source: UIModelSelectionSource) => void;
	useApplicationModel: () => void;
	setTemperature: (temp?: number) => void;
	setReasoningLevel: (level?: ReasoningLevel) => void;
	setHybridTokens: (tokens?: number) => void;
	applyAdvancedModel: (updatedModel: UIModelOption) => void;
	restoreSessionConfiguration: (configuration: SessionConfiguration) => UIModelOption | null;
	resetForNewConversation: () => UIModelOption;
	captureSnapshot: () => SessionModelPreferencesSnapshot;
	restoreSnapshot: (snapshot: SessionModelPreferencesSnapshot) => void;
}

export function useSessionModelPreferencesState(): SessionModelPreferencesController {
	const [selectedModel, setSelectedModel] = useState(DefaultUIModelOption);
	const [allOptions, setAllOptions] = useState<UIModelOption[]>([]);
	const [modelOptionsLoaded, setModelOptionsLoaded] = useState(false);
	const [modelCatalogUnavailableReason, setModelCatalogUnavailableReason] =
		useState<ModelCatalogUnavailableReason | null>(null);
	const [modelCatalogError, setModelCatalogError] = useState<string | null>(null);
	const [includePreviousMessages, setIncludePreviousMessagesState] = useState<IncludePreviousMessages>(
		DefaultUIModelOption.includePreviousMessages
	);
	const [modelSelectionSource, setModelSelectionSourceState] = useState(UIModelSelectionSource.Application);

	const selectedModelRef = useRef(selectedModel);
	const allOptionsRef = useRef(allOptions);
	const defaultModelRef = useRef<UIModelOption | null>(null);
	const pendingConfigurationRef = useRef<SessionConfiguration | null>(null);
	const modelIntentChangedRef = useRef(false);
	const historyIntentChangedRef = useRef(false);

	const setModelSelectionSource = useCallback((source: UIModelSelectionSource) => {
		setModelSelectionSourceState(source);
	}, []);

	const applySelectedModel = useCallback((next: UIModelOption, recordsIntent = true) => {
		if (recordsIntent) {
			modelIntentChangedRef.current = true;
		}
		selectedModelRef.current = next;
		setSelectedModel(next);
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
				...(configuration.model
					? {
							model: {
								rootID: configuration.model.rootID,
								artifactID: configuration.model.artifactID,
							},
							modelArtifactRevision: configuration.model.expectedRevision,
							modelDefinitionDigest: configuration.model.expectedDigest,
						}
					: {}),
				requestPatch: modelRequestPatchFromSessionOverrides(configuration.modelOverrides),
			};

			applySelectedModel(restored);
			historyIntentChangedRef.current = true;
			setIncludePreviousMessagesState(includePreviousMessagesFromSession(configuration));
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
				modelAppAPI.getCatalog(),
				workflowSessionAppAPI.resolveApplicationDefaultModel(),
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
				const configuration = pendingConfigurationRef.current;
				if (configuration) {
					pendingConfigurationRef.current = null;
					applyRestoredSessionConfiguration(configuration, []);
				}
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

			if (modelIntentChangedRef.current) {
				return;
			}
			const initialModel = applicationDefault ?? DefaultUIModelOption;
			applySelectedModel(initialModel, false);
			if (!historyIntentChangedRef.current) {
				setIncludePreviousMessagesState(initialModel.includePreviousMessages);
			}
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
		historyIntentChangedRef.current = true;
		setIncludePreviousMessagesState(value);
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
			modelIntentChangedRef.current = true;
			if (!modelOptionsLoaded) {
				pendingConfigurationRef.current = structuredClone(configuration);
				return null;
			}
			pendingConfigurationRef.current = null;
			return applyRestoredSessionConfiguration(configuration, allOptionsRef.current);
		},
		[applyRestoredSessionConfiguration, modelOptionsLoaded]
	);

	const captureSnapshot = useCallback(
		(): SessionModelPreferencesSnapshot => ({
			selectedModel: structuredClone(selectedModelRef.current),
			includePreviousMessages,
			modelSelectionSource,
			pendingConfiguration: pendingConfigurationRef.current ? structuredClone(pendingConfigurationRef.current) : null,
			modelIntentChanged: modelIntentChangedRef.current,
			historyIntentChanged: historyIntentChangedRef.current,
		}),
		[includePreviousMessages, modelSelectionSource]
	);

	const restoreSnapshot = useCallback(
		(snapshot: SessionModelPreferencesSnapshot) => {
			if (snapshot.pendingConfiguration && modelOptionsLoaded) {
				pendingConfigurationRef.current = null;
				applyRestoredSessionConfiguration(snapshot.pendingConfiguration, allOptionsRef.current);
				return;
			}
			pendingConfigurationRef.current = snapshot.pendingConfiguration
				? structuredClone(snapshot.pendingConfiguration)
				: null;
			modelIntentChangedRef.current = snapshot.modelIntentChanged;
			historyIntentChangedRef.current = snapshot.historyIntentChanged;
			applySelectedModel(structuredClone(snapshot.selectedModel), false);
			setIncludePreviousMessagesState(snapshot.includePreviousMessages);
			setModelSelectionSource(snapshot.modelSelectionSource);
		},
		[applyRestoredSessionConfiguration, applySelectedModel, modelOptionsLoaded, setModelSelectionSource]
	);

	const resetForNewConversation = useCallback(() => {
		pendingConfigurationRef.current = null;
		const next = { ...(defaultModelRef.current ?? DefaultUIModelOption), requestPatch: undefined };
		modelIntentChangedRef.current = false;
		historyIntentChangedRef.current = false;
		applySelectedModel(next, false);
		setIncludePreviousMessagesState(next.includePreviousMessages);
		setModelSelectionSource(UIModelSelectionSource.Application);
		return next;
	}, [applySelectedModel, setModelSelectionSource]);

	const historySelection = useMemo<SessionHistorySelection>(
		() => (includePreviousMessages === 'all' ? { all: true } : { includePreviousUserTurns: includePreviousMessages }),
		[includePreviousMessages]
	);

	const modelOptions = useMemo(
		() => buildModelOptionsWithPreviousMessages(selectedModel, includePreviousMessages),
		[includePreviousMessages, selectedModel]
	);
	const hasRunnableModel = allOptions.some(option => sameArtifactRef(option.model, selectedModel.model));

	return {
		modelOptions,
		selectedModel,
		allOptions,
		modelOptionsLoaded,
		hasRunnableModel,
		modelCatalogUnavailableReason,
		modelCatalogError,
		modelSelectionSource,
		isHybridReasoningEnabled: isHybridReasoningModel(selectedModel),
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
		captureSnapshot,
		restoreSnapshot,
		reasoningLevelOptions: getSupportedReasoningLevels(selectedModel.capabilities),
	};
}
