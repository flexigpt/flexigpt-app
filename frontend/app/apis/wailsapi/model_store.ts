import type { ArtifactRef, ArtifactRootID, StoreArtifact } from '@/spec/artifact';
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
} from '@/spec/model';

import type { IModelStoreAPI } from '@/apis/interface';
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

export class WailsModelStoreAPI implements IModelStoreAPI {
	async listProviders(rootID?: ArtifactRootID): Promise<ModelProviderListItem[]> {
		return fromWails<ModelProviderListItem[]>(
			await ListProviders((rootID ?? '') as Parameters<typeof ListProviders>[0])
		);
	}

	async listModels(rootID?: ArtifactRootID): Promise<ModelListItem[]> {
		return fromWails<ModelListItem[]>(await ListModels((rootID ?? '') as Parameters<typeof ListModels>[0]));
	}

	async getProvider(ref: ArtifactRef): Promise<ModelProviderView> {
		return fromWails<ModelProviderView>(await GetProvider(ref as Parameters<typeof GetProvider>[0]));
	}

	async getModel(ref: ArtifactRef): Promise<ModelView> {
		return fromWails<ModelView>(await GetModel(ref as Parameters<typeof GetModel>[0]));
	}

	async getProviderAPIKeyStatus(ref: ArtifactRef): Promise<ProviderAPIKeyStatus> {
		return fromWails<ProviderAPIKeyStatus>(
			await GetProviderAPIKeyStatus(ref as Parameters<typeof GetProviderAPIKeyStatus>[0])
		);
	}

	async createModel(request: ManagedModelCreateRequest): Promise<ManagedModelResult> {
		return fromWails<ManagedModelResult>(await CreateModel(managedModelCreateRequestToWails(request)));
	}

	async updateModel(request: ManagedModelReplaceRequest): Promise<ManagedModelResult> {
		return fromWails<ManagedModelResult>(await UpdateModel(managedModelReplaceRequestToWails(request)));
	}

	async deleteModel(ref: ArtifactRef, expectedRevision: number): Promise<void> {
		await DeleteModel(ref as Parameters<typeof DeleteModel>[0], expectedRevision);
	}

	async saveModelSettings(request: SaveModelSettingsRequest): Promise<ModelView> {
		return fromWails<ModelView>(await SaveModelSettings(request as Parameters<typeof SaveModelSettings>[0]));
	}

	async resetModelSettings(
		ref: ArtifactRef,
		expectedModelRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelView> {
		return fromWails<ModelView>(
			await ResetModelSettings(
				ref as Parameters<typeof ResetModelSettings>[0],
				expectedModelRevision,
				expectedSettingsRevision
			)
		);
	}

	async setModelEnabled(ref: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact> {
		return fromWails<StoreArtifact>(
			await SetModelEnabled(ref as Parameters<typeof SetModelEnabled>[0], expectedRevision, enabled)
		);
	}
}
