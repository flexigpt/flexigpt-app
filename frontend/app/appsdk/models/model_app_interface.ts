import type { SessionArtifactSelection } from '@/appsdk/sessions/base_core';
import type { UIModelOption } from '@/appsdk/uispec/ui_model';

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

	/**
	 * Resolves the durable default Model selection used by Session and
	 * Workflow commands.
	 */
	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection>;
}
