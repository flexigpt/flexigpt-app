import type { ArtifactRef, StoreArtifact } from '@/appsdk/artifacts/spec/artifact';
import type {
	DefaultModelSelection,
	ManagedProviderCreateRequest,
	ManagedProviderReplaceRequest,
	ManagedProviderResult,
	ModelProviderView,
	ProviderAPIKeyStatus,
	SaveProviderSettingsRequest,
	SetProviderAPIKeyRequest,
} from '@/appsdk/models/spec/model';

import { artifactFromWails } from '@/apis/apiutils/list_item_projection';
import { fromWails } from '@/apis/apiutils/transport';
import {
	defaultModelSelectionFromWails,
	managedArtifactResultFromWails,
	modelProviderViewFromWails,
} from '@/apis/models/model_projection';
import {
	managedProviderCreateRequestToWails,
	managedProviderReplaceRequestToWails,
} from '@/apis/models/model_request_projection';
import {
	ClearDefaultProvider,
	ClearProviderAPIKey,
	CreateProvider,
	DeleteProvider,
	GetDefaultModel,
	GetDefaultProvider,
	ResetProviderSettings,
	SaveProviderSettings,
	SetDefaultProvider,
	SetProviderAPIKey,
	SetProviderEnabled,
	UpdateProvider,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/modelaggregatewrapper';

export async function getDefaultProvider(): Promise<ArtifactRef | undefined> {
	return fromWails<ArtifactRef | null>(await GetDefaultProvider()) ?? undefined;
}

export async function getDefaultModel(): Promise<DefaultModelSelection> {
	return defaultModelSelectionFromWails(await GetDefaultModel(), 'GetDefaultModel');
}

export async function setDefaultProvider(provider: ArtifactRef): Promise<void> {
	await SetDefaultProvider(provider as Parameters<typeof SetDefaultProvider>[0]);
}

export async function clearDefaultProvider(): Promise<void> {
	await ClearDefaultProvider();
}

export async function saveProviderSettings(request: SaveProviderSettingsRequest): Promise<ModelProviderView> {
	return modelProviderViewFromWails(
		await SaveProviderSettings(request as Parameters<typeof SaveProviderSettings>[0]),
		'SaveProviderSettings'
	);
}

export async function resetProviderSettings(
	ref: ArtifactRef,
	expectedProviderRevision: number,
	expectedSettingsRevision: number
): Promise<ModelProviderView> {
	return modelProviderViewFromWails(
		await ResetProviderSettings(
			ref as Parameters<typeof ResetProviderSettings>[0],
			expectedProviderRevision,
			expectedSettingsRevision
		),
		'ResetProviderSettings'
	);
}

export async function setProviderAPIKey(request: SetProviderAPIKeyRequest): Promise<ProviderAPIKeyStatus> {
	return fromWails<ProviderAPIKeyStatus>(await SetProviderAPIKey(request as Parameters<typeof SetProviderAPIKey>[0]));
}

export async function clearProviderAPIKey(
	ref: ArtifactRef,
	expectedProviderRevision: number,
	expectedAPIKeyRevision: number
): Promise<ProviderAPIKeyStatus> {
	return fromWails<ProviderAPIKeyStatus>(
		await ClearProviderAPIKey(
			ref as Parameters<typeof ClearProviderAPIKey>[0],
			expectedProviderRevision,
			expectedAPIKeyRevision
		)
	);
}

export async function createProvider(request: ManagedProviderCreateRequest): Promise<ManagedProviderResult> {
	return managedArtifactResultFromWails(
		fromWails<ManagedProviderResult>(await CreateProvider(managedProviderCreateRequestToWails(request))),
		'CreateProvider'
	);
}

export async function updateProvider(request: ManagedProviderReplaceRequest): Promise<ManagedProviderResult> {
	return managedArtifactResultFromWails(
		fromWails<ManagedProviderResult>(await UpdateProvider(managedProviderReplaceRequestToWails(request))),
		'UpdateProvider'
	);
}

export async function deleteProvider(ref: ArtifactRef, expectedProviderRevision: number): Promise<void> {
	await DeleteProvider(ref as Parameters<typeof DeleteProvider>[0], expectedProviderRevision);
}

export async function setProviderEnabled(
	ref: ArtifactRef,
	expectedProviderRevision: number,
	enabled: boolean
): Promise<StoreArtifact> {
	const artifact = fromWails<StoreArtifact>(
		await SetProviderEnabled(ref as Parameters<typeof SetProviderEnabled>[0], expectedProviderRevision, enabled)
	);
	artifactFromWails(artifact, 'SetProviderEnabled');
	return artifact;
}
