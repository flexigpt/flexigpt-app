import { artifactFromWails } from '@/apis/apiutils/list_item_projection';
import { fromWails } from '@/apis/apiutils/transport';
import {
	managedArtifactResultFromWails,
	modelListItemFromWails,
	modelProviderListItemFromWails,
	modelProviderViewFromWails,
	modelViewFromWails,
} from '@/apis/models/model_projection';
import {
	managedModelCreateRequestToWails,
	managedModelReplaceRequestToWails,
} from '@/apis/models/model_request_projection';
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

import type { ArtifactRef, ArtifactRootID, StoreArtifact } from '@/appsdk/spec/artifacts/artifact';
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
} from '@/appsdk/spec/models/model';

export async function listProviders(rootID?: ArtifactRootID): Promise<ModelProviderListItem[]> {
	const providers = fromWails<ModelProviderListItem[]>(
		await ListProviders((rootID ?? '') as Parameters<typeof ListProviders>[0])
	);
	providers.forEach((provider, index) => {
		modelProviderListItemFromWails(provider, `ListProviders[${index}]`);
	});
	return providers;
}

export async function listModels(rootID?: ArtifactRootID): Promise<ModelListItem[]> {
	const models = fromWails<ModelListItem[]>(await ListModels((rootID ?? '') as Parameters<typeof ListModels>[0]));
	models.forEach((model, index) => {
		modelListItemFromWails(model, `ListModels[${index}]`);
	});
	return models;
}

export async function getProvider(ref: ArtifactRef): Promise<ModelProviderView> {
	return modelProviderViewFromWails(await GetProvider(ref as Parameters<typeof GetProvider>[0]), 'GetProvider');
}

export async function getModel(ref: ArtifactRef): Promise<ModelView> {
	return modelViewFromWails(await GetModel(ref as Parameters<typeof GetModel>[0]), 'GetModel');
}

export async function getProviderAPIKeyStatus(ref: ArtifactRef): Promise<ProviderAPIKeyStatus> {
	return fromWails<ProviderAPIKeyStatus>(
		await GetProviderAPIKeyStatus(ref as Parameters<typeof GetProviderAPIKeyStatus>[0])
	);
}

export async function createModel(request: ManagedModelCreateRequest): Promise<ManagedModelResult> {
	return managedArtifactResultFromWails(
		fromWails<ManagedModelResult>(await CreateModel(managedModelCreateRequestToWails(request))),
		'CreateModel'
	);
}

export async function updateModel(request: ManagedModelReplaceRequest): Promise<ManagedModelResult> {
	return managedArtifactResultFromWails(
		fromWails<ManagedModelResult>(await UpdateModel(managedModelReplaceRequestToWails(request))),
		'UpdateModel'
	);
}

export async function deleteModel(ref: ArtifactRef, expectedRevision: number): Promise<void> {
	await DeleteModel(ref as Parameters<typeof DeleteModel>[0], expectedRevision);
}

export async function saveModelSettings(request: SaveModelSettingsRequest): Promise<ModelView> {
	return modelViewFromWails(
		await SaveModelSettings(request as Parameters<typeof SaveModelSettings>[0]),
		'SaveModelSettings'
	);
}

export async function resetModelSettings(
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

export async function setModelEnabled(
	ref: ArtifactRef,
	expectedRevision: number,
	enabled: boolean
): Promise<StoreArtifact> {
	const artifact = fromWails<StoreArtifact>(
		await SetModelEnabled(ref as Parameters<typeof SetModelEnabled>[0], expectedRevision, enabled)
	);
	artifactFromWails(artifact, 'SetModelEnabled');
	return artifact;
}
