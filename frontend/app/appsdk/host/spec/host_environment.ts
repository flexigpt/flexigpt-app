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
 * Semantic application-facing color roles.
 *
 * The host decides how these roles map to its design system.
 */
type HostIntentColor = 'primary' | 'secondary' | 'accent' | 'neutral' | 'info' | 'success' | 'warning' | 'error';

export type HostThemeColor =
	'background' | 'surface' | 'surfaceStrong' | 'foreground' | HostIntentColor | `on${Capitalize<HostIntentColor>}`;

/**
 * Values are CSS colors.
 *
 * A host can omit roles that its design system does not supply.
 * Consumers must not assume a particular color representation such
 * as hexadecimal, RGB, or OKLCH.
 */
/** @public */
export type HostThemeColors = Readonly<Partial<Record<HostThemeColor, string>>>;

/**
 * The effective theme currently displayed by the host.
 *
 * This is not the host's persisted theme preference.
 */
export interface HostTheme {
	/**
	 * Opaque identity of the effective theme.
	 *
	 * Applications must not infer darkness or other properties
	 * from this identifier.
	 */
	readonly id: string;

	readonly isDark: boolean;

	readonly colors: HostThemeColors;
}

/**
 * Read-only knowledge about the current host environment.
 *
 * This interface deliberately excludes settings management,
 * window controls, and other host operations.
 */
export interface IHostEnvironmentAppAPI {
	/**
	 * Null means that the theme is not yet available or that
	 * the host does not supply theme information.
	 */
	readonly theme: IHostValue<HostTheme | null>;
}

const unavailableTheme: IHostValue<HostTheme | null> = Object.freeze({
	getSnapshot: () => null,

	subscribe: () => {
		return () => {};
	},
});

/**
 * A safe environment for SSR, tests, and hosts without optional
 * environment capabilities.
 */
export const EMPTY_HOST_ENVIRONMENT: IHostEnvironmentAppAPI = Object.freeze({
	theme: unavailableTheme,
});
