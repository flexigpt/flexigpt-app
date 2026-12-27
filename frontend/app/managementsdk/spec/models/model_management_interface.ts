import type { ArtifactRef, ArtifactRootID, CapabilityTarget, StoreArtifact } from '@/appsdk/artifacts/spec/artifact';
import type {
	DefaultModelSelection,
	ManagedModelCreateRequest,
	ManagedModelReplaceRequest,
	ManagedModelResult,
	ManagedProviderCreateRequest,
	ManagedProviderReplaceRequest,
	ManagedProviderResult,
	ModelListItem,
	ModelProviderListItem,
	ModelProviderView,
	ModelView,
	ProviderAPIKeyStatus,
	SaveModelSettingsRequest,
	SaveProviderSettingsRequest,
	SetProviderAPIKeyRequest,
} from '@/appsdk/models/spec/model';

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

/**
 * Manages Providers, Models, credentials, settings, and default selections.
 */
export interface IModelManagementAPI {
	listProviders(rootID?: ArtifactRootID): Promise<ModelProviderListItem[]>;

	listModels(rootID?: ArtifactRootID): Promise<ModelListItem[]>;

	getProvider(provider: ArtifactRef): Promise<ModelProviderView>;

	getModel(model: ArtifactRef): Promise<ModelView>;

	getProviderAPIKeyStatus(provider: ArtifactRef): Promise<ProviderAPIKeyStatus>;

	getDefaultProvider(): Promise<ArtifactRef | undefined>;

	getDefaultModel(): Promise<DefaultModelSelection>;

	setDefaultProvider(provider?: ArtifactRef): Promise<void>;

	createProvider(request: ManagedProviderCreateRequest): Promise<ManagedProviderResult>;

	updateProvider(request: ManagedProviderReplaceRequest): Promise<ManagedProviderResult>;

	deleteProvider(provider: ArtifactRef, expectedProviderRevision: number): Promise<void>;

	setProviderEnabled(provider: ArtifactRef, expectedProviderRevision: number, enabled: boolean): Promise<StoreArtifact>;

	saveProviderSettings(request: SaveProviderSettingsRequest): Promise<ModelProviderView>;

	resetProviderSettings(
		provider: ArtifactRef,
		expectedProviderRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelProviderView>;

	setProviderAPIKey(request: SetProviderAPIKeyRequest): Promise<ProviderAPIKeyStatus>;

	clearProviderAPIKey(
		provider: ArtifactRef,
		expectedProviderRevision: number,
		expectedAPIKeyRevision: number
	): Promise<ProviderAPIKeyStatus>;

	createModel(request: ManagedModelCreateRequest): Promise<ManagedModelResult>;

	updateModel(request: ManagedModelReplaceRequest): Promise<ManagedModelResult>;

	deleteModel(model: ArtifactRef, expectedRevision: number): Promise<void>;

	setModelEnabled(model: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact>;

	saveModelSettings(request: SaveModelSettingsRequest): Promise<ModelView>;

	resetModelSettings(
		model: ArtifactRef,
		expectedModelRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelView>;

	setProviderDefaultModel(provider: ModelProviderManagementItem, model: ModelManagementItem): Promise<void>;

	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem>;
}
