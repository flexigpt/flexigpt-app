export type ModelCatalogUnavailableReason = 'no-runnable-provider' | 'no-runnable-model';

export class ModelCatalogUnavailableError extends Error {
	readonly reason: ModelCatalogUnavailableReason;

	constructor(reason: ModelCatalogUnavailableReason) {
		super(
			reason === 'no-runnable-provider'
				? 'No enabled provider with an API key is available.'
				: 'No enabled model is available for the configured providers.'
		);
		this.name = 'ModelCatalogUnavailableError';
		this.reason = reason;
	}
}

export function isModelCatalogUnavailableError(error: unknown): error is ModelCatalogUnavailableError {
	return error instanceof ModelCatalogUnavailableError;
}
