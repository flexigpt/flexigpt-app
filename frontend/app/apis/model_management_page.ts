import { mapWithConcurrency } from '@/lib/async_utils';

import type { IModelAppAPI } from '@/appsdk/models/model_app_interface';
import type {
	IModelManagementAPI,
	ModelManagementItem,
	ModelProviderManagementItem,
} from '@/appsdk/models/model_management_interface';
import type { IModelManagementPageAPI, ModelManagementSnapshot } from '@/appsdk/models/model_management_page_interface';
import { ArtifactState, CapabilityTargetForm } from '@/appsdk/artifacts/artifact';
import { ModelAuthenticationMode, ModelLookupScope } from '@/appsdk/models/model';

/**
 * Builds Model management page projections from the domain APIs.
 */
export class ModelManagementPageProjection implements IModelManagementPageAPI {
	constructor(
		private readonly management: IModelManagementAPI,
		private readonly app: IModelAppAPI
	) {}

	refreshModelCatalog() {
		return this.app.refreshCatalog();
	}

	async loadSnapshot(): Promise<ModelManagementSnapshot> {
		const [providerList, modelList, defaultProvider] = await Promise.all([
			this.management.listProviders(),
			this.management.listModels(),
			this.management.getDefaultProvider(),
		]);

		const providers = await mapWithConcurrency(providerList, 8, async list => ({
			list,
			view: await this.management.getProvider(list.ref),
			apiKey: await this.management.getProviderAPIKeyStatus(list.ref),
		}));

		const modelsWithoutProvider = await mapWithConcurrency(modelList, 8, async list => ({
			list,
			view: await this.management.getModel(list.ref),
		}));

		return {
			providers,
			models: modelsWithoutProvider.map(model => ({
				...model,
				provider: resolveProvider(model, providers),
			})),
			defaultProvider,
		};
	}

	async resolveMappedModelTarget(target: Parameters<IModelManagementPageAPI['resolveMappedModelTarget']>[0]) {
		if (target.type !== 'model') {
			throw new Error(`Target ${target.name} is not a Model target.`);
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
}

function resolveProvider(
	model: Pick<ModelManagementItem, 'list' | 'view'>,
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

/**
 * Retained for page consumers that need a local runnable-state check.
 */
export function isModelProviderRunnable(provider: ModelProviderManagementItem): boolean {
	if (provider.list.state !== ArtifactState.Available || !provider.list.enabled) {
		return false;
	}

	const authentication = provider.view.document.authentication?.mode ?? ModelAuthenticationMode.APIKeyHeader;
	return authentication === ModelAuthenticationMode.None || provider.apiKey.configured;
}

export function isModelRunnable(model: ModelManagementItem): boolean {
	return (
		model.list.state === ArtifactState.Available &&
		model.list.enabled &&
		model.provider !== undefined &&
		isModelProviderRunnable(model.provider)
	);
}
