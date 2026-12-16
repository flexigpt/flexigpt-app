import type { IModelAppAPI, ModelCatalog } from '@/appsdk/models/model_app_interface';
import type { SessionArtifactSelection } from '@/appsdk/sessions/base_core';

interface ModelCatalogSource {
	getCatalog(): Promise<ModelCatalog>;
	invalidateCatalog(): void;
}

interface ApplicationDefaultModelSource {
	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection>;
}

/**
 * Application-facing Model adapter.
 *
 * The implementation delegates catalog construction to the existing Model
 * facade and obtains the effective default selection from Workflow Session.
 */
export class ModelAppAPI implements IModelAppAPI {
	constructor(
		private readonly catalogSource: ModelCatalogSource,
		private readonly defaultModelSource: ApplicationDefaultModelSource
	) {}

	getCatalog(): Promise<ModelCatalog> {
		return this.catalogSource.getCatalog();
	}

	refreshCatalog(): Promise<ModelCatalog> {
		this.catalogSource.invalidateCatalog();
		return this.catalogSource.getCatalog();
	}

	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection> {
		return this.defaultModelSource.resolveApplicationDefaultModel();
	}
}
