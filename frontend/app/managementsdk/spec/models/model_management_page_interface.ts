import type { ArtifactRef, CapabilityTarget } from '@/appsdk/spec/artifacts/artifact';
import type { ModelCatalog } from '@/appsdk/spec/models/model_app_interface';

import type {
	ModelManagementItem,
	ModelProviderManagementItem,
} from '@/managementsdk/spec/models/model_management_interface';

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
	 * Refreshes the runnable Model catalog.
	 */
	refreshModelCatalog(): Promise<ModelCatalog>;

	/**
	 * Loads Providers, Models, credentials status, and default Provider state.
	 */
	loadSnapshot(): Promise<ModelManagementSnapshot>;

	/**
	 * Resolves a Model capability target for management inspection.
	 */
	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem>;
}
