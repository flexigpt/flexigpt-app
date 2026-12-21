// appsdk/models/model_parameter_capability.ts

/** Unknown information is not equivalent to support. */
export enum ModelParameterSupport {
	Supported = 'supported',
	Unsupported = 'unsupported',
	Unknown = 'unknown',
}

/**
 * Effective temperature support.
 *
 * Missing bounds mean no bound is known to the consumer.
 * Controls must not invent a range or silently clamp retained intent.
 */
export interface ModelTemperatureCapabilities {
	readonly support: ModelParameterSupport;
	readonly minimum?: number;
	readonly maximum?: number;
}
