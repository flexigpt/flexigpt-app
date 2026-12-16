import { artifactFromWails } from '@/apis/wailsapi/list_item_projection';
import {
	managedArtifactResultFromWails,
	modelListItemFromWails,
	modelProviderListItemFromWails,
	modelProviderViewFromWails,
	modelViewFromWails,
} from '@/apis/wailsapi/model_projection';
import {
	managedModelCreateRequestToWails,
	managedModelReplaceRequestToWails,
} from '@/apis/wailsapi/model_request_projection';
import { fromWails } from '@/apis/wailsapi/transport';
import {
	CreateModel,
	DeleteModel,
	GetModel,
	GetProvider,
	GetProviderAPIKeyStatus,
	ListModels,
	ListProviders,
	ResetModelSettings,
	SaveModelSettings,
	SetModelEnabled,
	UpdateModel,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/modelstorewrapper';

import type { ArtifactRef, ArtifactRootID, StoreArtifact } from '@/appsdk/artifacts/artifact';
import type {
	ManagedModelCreateRequest,
	ManagedModelReplaceRequest,
	ManagedModelResult,
	ModelListItem,
	ModelProviderListItem,
	ModelProviderView,
	ModelView,
	ProviderAPIKeyStatus,
	SaveModelSettingsRequest,
} from '@/appsdk/models/model';
import type { IModelStoreAPI } from '@/appsdk/models/old_model_app_interface';

export class WailsModelStoreAPI implements IModelStoreAPI {
	async listProviders(rootID?: ArtifactRootID): Promise<ModelProviderListItem[]> {
		const providers = fromWails<ModelProviderListItem[]>(
			await ListProviders((rootID ?? '') as Parameters<typeof ListProviders>[0])
		);
		providers.forEach((provider, index) => {
			modelProviderListItemFromWails(provider, `ListProviders[${index}]`);
		});
		return providers;
	}

	async listModels(rootID?: ArtifactRootID): Promise<ModelListItem[]> {
		const models = fromWails<ModelListItem[]>(await ListModels((rootID ?? '') as Parameters<typeof ListModels>[0]));
		models.forEach((model, index) => {
			modelListItemFromWails(model, `ListModels[${index}]`);
		});
		return models;
	}

	async getProvider(ref: ArtifactRef): Promise<ModelProviderView> {
		return modelProviderViewFromWails(await GetProvider(ref as Parameters<typeof GetProvider>[0]), 'GetProvider');
	}

	async getModel(ref: ArtifactRef): Promise<ModelView> {
		return modelViewFromWails(await GetModel(ref as Parameters<typeof GetModel>[0]), 'GetModel');
	}

	async getProviderAPIKeyStatus(ref: ArtifactRef): Promise<ProviderAPIKeyStatus> {
		return fromWails<ProviderAPIKeyStatus>(
			await GetProviderAPIKeyStatus(ref as Parameters<typeof GetProviderAPIKeyStatus>[0])
		);
	}

	async createModel(request: ManagedModelCreateRequest): Promise<ManagedModelResult> {
		return managedArtifactResultFromWails(
			fromWails<ManagedModelResult>(await CreateModel(managedModelCreateRequestToWails(request))),
			'CreateModel'
		);
	}

	async updateModel(request: ManagedModelReplaceRequest): Promise<ManagedModelResult> {
		return managedArtifactResultFromWails(
			fromWails<ManagedModelResult>(await UpdateModel(managedModelReplaceRequestToWails(request))),
			'UpdateModel'
		);
	}

	async deleteModel(ref: ArtifactRef, expectedRevision: number): Promise<void> {
		await DeleteModel(ref as Parameters<typeof DeleteModel>[0], expectedRevision);
	}

	async saveModelSettings(request: SaveModelSettingsRequest): Promise<ModelView> {
		return modelViewFromWails(
			await SaveModelSettings(request as Parameters<typeof SaveModelSettings>[0]),
			'SaveModelSettings'
		);
	}

	async resetModelSettings(
		ref: ArtifactRef,
		expectedModelRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelView> {
		return modelViewFromWails(
			await ResetModelSettings(
				ref as Parameters<typeof ResetModelSettings>[0],
				expectedModelRevision,
				expectedSettingsRevision
			),
			'ResetModelSettings'
		);
	}

	async setModelEnabled(ref: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact> {
		const artifact = fromWails<StoreArtifact>(
			await SetModelEnabled(ref as Parameters<typeof SetModelEnabled>[0], expectedRevision, enabled)
		);
		artifactFromWails(artifact, 'SetModelEnabled');
		return artifact;
	}
}
