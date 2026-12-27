import type { ArtifactRef, ArtifactRootID, CapabilityTarget, StoreArtifact } from '@/appsdk/artifacts/spec/artifact';
import type { CacheControl, ModelParam, OutputParam, ReasoningParam } from '@/appsdk/models/spec/inference';
import type {
	DefaultModelSelection,
	ManagedModelCreateRequest,
	ManagedModelReplaceRequest,
	ManagedModelResult,
	ManagedProviderCreateRequest,
	ManagedProviderReplaceRequest,
	ManagedProviderResult,
	ModelCapabilities,
	ModelDefaults,
	ModelListItem,
	ModelOutputDefaults,
	ModelProviderListItem,
	ModelProviderView,
	ModelView,
	ProviderAPIKeyStatus,
	SaveModelSettingsRequest,
	SaveProviderSettingsRequest,
	SetProviderAPIKeyRequest,
} from '@/appsdk/models/spec/model';
import type { IModelAppAPI } from '@/appsdk/models/spec/model_app_interface';
import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { mapWithConcurrency } from '@/appsdk/app/lib/async_utils';
import { CapabilityTargetForm } from '@/appsdk/artifacts/spec/artifact';
import { mergeModelCapabilities } from '@/appsdk/models/lib/model_capability_helpers';
import { DefaultModelParams } from '@/appsdk/models/spec/inference';
import { ModelLookupScope } from '@/appsdk/models/spec/model';
import { ModelCatalogUnavailableError } from '@/appsdk/models/spec/model_catalog_error';
import { getProviderSDKType } from '@/appsdk/models/spec/provider_sdk';

import type { IModelManagementAPI } from '@/managementsdk/models/spec/model_management_interface';
import type { IModelManagementPageAPI } from '@/managementsdk/models/spec/model_management_page_interface';

import { createSharedAsyncCatalog } from '@/apis/apiutils/shared_async_catalog';
import * as modelAggregate from '@/apis/models/model_aggregate';
import * as modelStore from '@/apis/models/model_store';

import { isModelProviderRunnable, isModelRunnable } from '@/models/model_utils';

export interface ModelProviderManagementItem {
	list: ModelProviderListItem;
	view: ModelProviderView;
	apiKey: ProviderAPIKeyStatus;
}

export interface ModelManagementItem {
	list: ModelListItem;
	view: ModelView;
	provider?: ModelProviderManagementItem;
}

export interface ModelManagementSnapshot {
	providers: ModelProviderManagementItem[];
	models: ModelManagementItem[];
	defaultProvider?: ArtifactRef;
}

export interface ModelCatalog {
	options: UIModelOption[];
}

function resolveProvider(
	model: ModelManagementItem,
	providers: ModelProviderManagementItem[]
): ModelProviderManagementItem | undefined {
	const reference = model.view.document.provider;

	if (reference.scope === ModelLookupScope.Builtin) {
		return providers.find(provider => provider.list.builtIn && provider.view.document.name === reference.name);
	}

	return (
		providers.find(
			provider => provider.list.ref.rootID === model.list.ref.rootID && provider.view.document.name === reference.name
		) ?? providers.find(provider => provider.list.builtIn && provider.view.document.name === reference.name)
	);
}

function mergeDefaults(baseDefaults?: ModelDefaults, overrideDefaults?: ModelDefaults): ModelDefaults | undefined {
	if (!baseDefaults && !overrideDefaults) {
		return undefined;
	}

	return {
		...baseDefaults,
		...overrideDefaults,

		...(baseDefaults?.reasoning || overrideDefaults?.reasoning
			? {
					reasoning: {
						...baseDefaults?.reasoning,
						...overrideDefaults?.reasoning,
					},
				}
			: {}),

		...(baseDefaults?.cacheControl || overrideDefaults?.cacheControl
			? {
					cacheControl: {
						...baseDefaults?.cacheControl,
						...overrideDefaults?.cacheControl,
					} as CacheControl,
				}
			: {}),

		...(baseDefaults?.output || overrideDefaults?.output
			? {
					output: {
						...baseDefaults?.output,
						...overrideDefaults?.output,

						...(baseDefaults?.output?.format || overrideDefaults?.output?.format
							? {
									format: {
										...baseDefaults?.output?.format,
										...overrideDefaults?.output?.format,
									},
								}
							: {}),
					},
				}
			: {}),
	};
}

function effectiveProviderDefaults(provider: ModelProviderManagementItem): ModelDefaults | undefined {
	return mergeDefaults(provider.view.document.defaults, provider.view.settings.defaults);
}

function effectiveModelDefaults(model: ModelManagementItem): ModelDefaults | undefined {
	return mergeDefaults(model.view.document.defaults, model.view.settings.defaults);
}

function effectiveProviderCapabilities(provider: ModelProviderManagementItem): ModelCapabilities | undefined {
	return mergeModelCapabilities(provider.view.document.capabilities, provider.view.settings.capabilities);
}

function effectiveModelCapabilities(model: ModelManagementItem): ModelCapabilities | undefined {
	return mergeModelCapabilities(model.view.document.capabilities, model.view.settings.capabilities);
}

function outputParamFromDefaults(value: ModelOutputDefaults | undefined): OutputParam | undefined {
	if (!value) {
		return undefined;
	}

	const output: OutputParam = {};

	if (value.verbosity !== undefined) {
		output.verbosity = value.verbosity;
	}

	if (value.format?.kind) {
		output.format = {
			kind: value.format.kind,
			...(value.format.jsonSchema
				? {
						jsonSchemaParam: {
							name: value.format.jsonSchema.name ?? '',
							description: value.format.jsonSchema.description,
							schema: typeof value.format.jsonSchema.schema === 'boolean' ? undefined : value.format.jsonSchema.schema,
							strict: value.format.jsonSchema.strict,
						},
					}
				: {}),
		};
	}

	return output.format || output.verbosity ? output : undefined;
}

function buildModelParamFromDefaults(
	providerModelID: string,
	providerDefaults: ModelDefaults | undefined,
	modelDefaults: ModelDefaults | undefined
): ModelParam {
	let defaults = mergeDefaults(providerDefaults, modelDefaults);
	if (!defaults) {
		defaults = {};
	}

	const timeoutMS = typeof defaults.timeoutMS === 'number' ? defaults.timeoutMS : DefaultModelParams.timeout * 1000;
	const reasoning = defaults.reasoning as ReasoningParam | undefined;
	const configuredTemperature = typeof defaults.temperature === 'number' ? defaults.temperature : undefined;

	return {
		name: providerModelID,
		stream: typeof defaults.stream === 'boolean' ? defaults.stream : DefaultModelParams.stream,
		maxPromptLength:
			typeof defaults.maxPromptTokens === 'number' ? defaults.maxPromptTokens : DefaultModelParams.maxPromptLength,
		maxOutputLength:
			typeof defaults.maxOutputTokens === 'number' ? defaults.maxOutputTokens : DefaultModelParams.maxOutputLength,
		temperature: configuredTemperature ?? (reasoning === undefined ? DefaultModelParams.temperature : undefined),
		reasoning,
		systemPrompt: typeof defaults.systemPrompt === 'string' ? defaults.systemPrompt : DefaultModelParams.systemPrompt,
		timeout: Math.ceil(timeoutMS / 1000),
		cacheControl: defaults.cacheControl as CacheControl | undefined,
		outputParam: outputParamFromDefaults(defaults.output),
		stopSequences: defaults.stopSequences,
		additionalParametersRawJSON:
			defaults.adapterParameters && Object.keys(defaults.adapterParameters).length > 0
				? JSON.stringify(defaults.adapterParameters)
				: undefined,
	};
}

function modelOptionFromItem(item: ModelManagementItem): UIModelOption {
	if (!item.provider) {
		throw new Error(`Model ${item.list.name} has no resolved provider.`);
	}

	const providerDefaults = effectiveProviderDefaults(item.provider);
	const modelDefaults = effectiveModelDefaults(item);

	return {
		...buildModelParamFromDefaults(item.view.document.providerModelID, providerDefaults, modelDefaults),
		model: item.list.ref,
		provider: item.provider.list.ref,
		modelArtifactRevision: item.view.artifact.revision,
		modelDefinitionDigest: item.view.definitionDigest,
		logicalName: item.list.name,
		providerName: item.provider.view.document.name,
		providerAdapter: item.provider.view.document.adapter,
		providerSDKType: getProviderSDKType(item.provider.view.document.adapter),
		providerDisplayName: item.provider.list.displayName || item.provider.list.name,
		modelDisplayName: item.list.displayName || item.list.name,
		includePreviousMessages: 'all',
		capabilities: mergeModelCapabilities(
			effectiveProviderCapabilities(item.provider),
			effectiveModelCapabilities(item)
		),
	};
}

export class ModelManagementAPI implements IModelAppAPI, IModelManagementAPI, IModelManagementPageAPI {
	private readonly catalog = createSharedAsyncCatalog<ModelCatalog>(() => this.loadCatalog());

	invalidateCatalog(): void {
		this.catalog.invalidate();
	}

	getCatalog(): Promise<ModelCatalog> {
		return this.catalog.load(false);
	}

	async refreshCatalog(): Promise<ModelCatalog> {
		return this.catalog.load(true);
	}

	async refreshModelCatalog(): Promise<ModelCatalog> {
		return this.catalog.load(true);
	}

	async loadSnapshot(): Promise<ModelManagementSnapshot> {
		const [providerList, modelList, defaultProvider] = await Promise.all([
			modelStore.listProviders(),
			modelStore.listModels(),
			modelAggregate.getDefaultProvider().catch(() => undefined),
		]);

		const providers = await mapWithConcurrency(providerList, 8, async list => {
			const [view, apiKey] = await Promise.all([
				modelStore.getProvider(list.ref),
				modelStore.getProviderAPIKeyStatus(list.ref),
			]);

			return {
				list,
				view,
				apiKey,
			};
		});

		const modelsWithoutProvider = await mapWithConcurrency(modelList, 8, async list => ({
			list,
			view: await modelStore.getModel(list.ref),
		}));

		const models = modelsWithoutProvider.map(model => ({
			...model,
			provider: resolveProvider(model, providers),
		}));

		return {
			providers,
			models,
			defaultProvider,
		};
	}

	listProviders(rootID?: ArtifactRootID): Promise<ModelProviderListItem[]> {
		return modelStore.listProviders(rootID);
	}

	listModels(rootID?: ArtifactRootID): Promise<ModelListItem[]> {
		return modelStore.listModels(rootID);
	}

	getProvider(ref: ArtifactRef): Promise<ModelProviderView> {
		return modelStore.getProvider(ref);
	}

	getModel(ref: ArtifactRef): Promise<ModelView> {
		return modelStore.getModel(ref);
	}

	getProviderAPIKeyStatus(ref: ArtifactRef): Promise<ProviderAPIKeyStatus> {
		return modelStore.getProviderAPIKeyStatus(ref);
	}

	getDefaultProvider(): Promise<ArtifactRef | undefined> {
		return modelAggregate.getDefaultProvider();
	}

	getDefaultModel(): Promise<DefaultModelSelection> {
		return modelAggregate.getDefaultModel();
	}

	async saveProviderSettings(request: SaveProviderSettingsRequest): Promise<ModelProviderView> {
		const value = await modelAggregate.saveProviderSettings(request);
		this.invalidateCatalog();
		return value;
	}

	async resetProviderSettings(
		ref: ArtifactRef,
		expectedProviderRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelProviderView> {
		const value = await modelAggregate.resetProviderSettings(ref, expectedProviderRevision, expectedSettingsRevision);
		this.invalidateCatalog();
		return value;
	}

	async saveModelSettings(request: SaveModelSettingsRequest): Promise<ModelView> {
		const value = await modelStore.saveModelSettings(request);
		this.invalidateCatalog();
		return value;
	}

	async resetModelSettings(
		ref: ArtifactRef,
		expectedModelRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelView> {
		const value = await modelStore.resetModelSettings(ref, expectedModelRevision, expectedSettingsRevision);
		this.invalidateCatalog();
		return value;
	}

	async setDefaultProvider(provider?: ArtifactRef): Promise<void> {
		if (provider) {
			await modelAggregate.setDefaultProvider(provider);
		} else {
			await modelAggregate.clearDefaultProvider();
		}
		this.invalidateCatalog();
	}

	async createProvider(request: ManagedProviderCreateRequest): Promise<ManagedProviderResult> {
		const result = await modelAggregate.createProvider(request);
		this.invalidateCatalog();
		return result;
	}

	async updateProvider(request: ManagedProviderReplaceRequest): Promise<ManagedProviderResult> {
		const result = await modelAggregate.updateProvider(request);
		this.invalidateCatalog();
		return result;
	}

	async deleteProvider(ref: ArtifactRef, expectedProviderRevision: number): Promise<void> {
		await modelAggregate.deleteProvider(ref, expectedProviderRevision);
		this.invalidateCatalog();
	}

	async setProviderEnabled(
		ref: ArtifactRef,
		expectedProviderRevision: number,
		enabled: boolean
	): Promise<StoreArtifact> {
		const artifact = await modelAggregate.setProviderEnabled(ref, expectedProviderRevision, enabled);
		this.invalidateCatalog();
		return artifact;
	}

	async setProviderAPIKey(req: SetProviderAPIKeyRequest): Promise<ProviderAPIKeyStatus> {
		const r = await modelAggregate.setProviderAPIKey({
			provider: req.provider,
			expectedProviderRevision: req.expectedProviderRevision,
			expectedAPIKeyRevision: req.expectedAPIKeyRevision,
			apiKey: req.apiKey,
		});
		this.invalidateCatalog();
		return r;
	}

	async clearProviderAPIKey(
		ref: ArtifactRef,
		expectedProviderRevision: number,
		expectedAPIKeyRevision: number
	): Promise<ProviderAPIKeyStatus> {
		const r = await modelAggregate.clearProviderAPIKey(ref, expectedProviderRevision, expectedAPIKeyRevision);
		this.invalidateCatalog();
		return r;
	}

	async setProviderDefaultModel(provider: ModelProviderManagementItem, model: ModelManagementItem): Promise<void> {
		const settings = provider.view.settings;
		await modelAggregate.saveProviderSettings({
			provider: provider.list.ref,
			expectedProviderRevision: provider.view.artifact.revision,
			expectedSettingsRevision: settings.revision,
			connection: settings.connection,
			defaults: settings.defaults,
			capabilities: settings.capabilities,
			adapterParameters: settings.adapterParameters,
			defaultModel: {
				name: model.view.document.name,
				...(model.list.builtIn ? { scope: ModelLookupScope.Builtin } : {}),
			},
		});
		this.invalidateCatalog();
	}

	async createModel(request: ManagedModelCreateRequest): Promise<ManagedModelResult> {
		const result = await modelStore.createModel(request);
		this.invalidateCatalog();
		return result;
	}

	async updateModel(request: ManagedModelReplaceRequest): Promise<ManagedModelResult> {
		const result = await modelStore.updateModel(request);
		this.invalidateCatalog();
		return result;
	}

	async deleteModel(ref: ArtifactRef, expectedRevision: number): Promise<void> {
		await modelStore.deleteModel(ref, expectedRevision);
		this.invalidateCatalog();
	}

	async setModelEnabled(ref: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact> {
		const artifact = await modelStore.setModelEnabled(ref, expectedRevision, enabled);
		this.invalidateCatalog();
		return artifact;
	}

	/*
	 * This resolves UI display data only. It never decodes an opaque mapped
	 * target identifier and never executes a mapped target.
	 */
	async resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem> {
		if (target.type !== 'model') {
			throw new Error(`Target ${target.name} is not a model target.`);
		}
		if (target.form !== CapabilityTargetForm.Artifact || !target.artifact) {
			throw new Error(`Model target ${target.name} does not have an Artifact identity.`);
		}

		const snapshot = await this.loadSnapshot();
		const model = snapshot.models.find(
			value =>
				value.list.ref.rootID === target.artifact?.rootID && value.list.ref.artifactID === target.artifact.artifactID
		);

		if (!model) {
			throw new Error(`Model target ${target.name} is unavailable.`);
		}
		if (model.list.name !== target.name) {
			throw new Error(`Model target ${target.name} no longer matches its Artifact identity.`);
		}
		return model;
	}

	private async loadCatalog(): Promise<ModelCatalog> {
		const snapshot = await this.loadSnapshot();
		const options = snapshot.models
			.filter(isModelRunnable)
			.map(m => {
				return modelOptionFromItem(m);
			})
			.toSorted((left, right) => {
				const providerComparison = left.providerDisplayName.localeCompare(right.providerDisplayName, undefined, {
					numeric: true,
					sensitivity: 'base',
				});

				if (providerComparison !== 0) {
					return providerComparison;
				}

				return left.modelDisplayName.localeCompare(right.modelDisplayName, undefined, {
					numeric: true,
					sensitivity: 'base',
				});
			});

		if (options.length === 0) {
			const hasRunnableProvider = snapshot.providers.some(isModelProviderRunnable);
			throw new ModelCatalogUnavailableError(hasRunnableProvider ? 'no-runnable-model' : 'no-runnable-provider');
		}

		return {
			options,
		};
	}
}
