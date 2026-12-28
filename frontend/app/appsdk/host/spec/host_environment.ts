/**
 * A read-only observable value supplied by the host.
 *
 * getSnapshot must return the same reference until the value changes.
 * subscribe returns a function that releases the subscription.
 *
 * Implementations must expose callable functions that do not require
 * a particular `this` binding.
 */
export interface IHostValue<T> {
	readonly getSnapshot: () => T;
	readonly subscribe: (listener: () => void) => () => void;
}

/**
 * Read-only knowledge about the current host environment.
 *
 * Theme identity, theme configuration, and theme colors are intentionally
 * not application-facing capabilities.
 */
export interface IHostEnvironmentAppAPI {
	readonly isDark: IHostValue<boolean>;
}

const unavailableIsDark: IHostValue<boolean> = Object.freeze({
	getSnapshot: () => false,

	subscribe: () => {
		return () => {};
	},
});

/**
 * A safe environment for SSR, tests, and hosts without optional
 * environment capabilities.
 */
export const EMPTY_HOST_ENVIRONMENT: IHostEnvironmentAppAPI = Object.freeze({
	isDark: unavailableIsDark,
});
