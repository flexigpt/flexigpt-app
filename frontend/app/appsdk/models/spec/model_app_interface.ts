import type { UIModelOption } from '@/appsdk/models/spec/ui_model';

/**
 * Runnable Models available to an application.
 */
export interface ModelCatalog {
	options: UIModelOption[];
}

/**
 * Provides runnable Model choices and effective application defaults.
 *
 * Provider configuration, credentials, and mutable Model settings are not
 * exposed through this interface.
 */
export interface IModelAppAPI {
	/**
	 * Loads runnable Models for the current application scope.
	 */
	getCatalog(): Promise<ModelCatalog>;

	/**
	 * Refreshes the runnable Model catalog.
	 */
	refreshCatalog(): Promise<ModelCatalog>;
}
