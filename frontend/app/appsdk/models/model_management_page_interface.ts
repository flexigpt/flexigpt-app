import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/artifact';
import type {
	ModelListItem,
	ModelProviderListItem,
	ModelProviderView,
	ModelView,
	ProviderAPIKeyStatus,
} from '@/appsdk/models/model';
import type { UIModelOption } from '@/appsdk/uispec/ui_model';

/**
 * Provider data used by a management page.
 */
export interface ModelProviderManagementItem {
	list: ModelProviderListItem;
	view: ModelProviderView;
	apiKey: ProviderAPIKeyStatus;
}

/**
 * Model data used by a management page.
 */
export interface ModelManagementItem {
	list: ModelListItem;
	view: ModelView;
	provider?: ModelProviderManagementItem;
}

/**
 * Initial state for the Model management page.
 */
export interface ModelManagementSnapshot {
	providers: ModelProviderManagementItem[];
	models: ModelManagementItem[];
	defaultProvider?: ArtifactRef;
}

/**
 * Provides page-specific read models and target lookup helpers for Model
 * management pages and other management domain pages.
 */
export interface IModelManagementPageAPI {
	/**
	 * Clears the cached runnable Model catalog.
	 */
	invalidateCatalog(): void;

	/**
	 * Loads Providers, Models, credentials status, and default Provider state.
	 */
	loadSnapshot(): Promise<ModelManagementSnapshot>;

	/**
	 * Resolves a Model capability target for management inspection.
	 */
	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem>;

	/**
	 * Projects a management Model item into a runnable UI option when the
	 * Model and its Provider are currently executable.
	 */
	getModelOption(model: ArtifactRef): Promise<UIModelOption | undefined>;
}
