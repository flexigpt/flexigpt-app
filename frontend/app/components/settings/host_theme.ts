import type { HostTheme, HostThemeColor, IHostValue } from '@/appsdk/host/spec/host_environment';

/**
 * Host implementation detail.
 *
 * These property names belong to the host's DaisyUI configuration,
 * not to the App SDK.
 */
const COLOR_PROPERTIES = {
	background: '--color-base-100',
	surface: '--color-base-200',
	surfaceStrong: '--color-base-300',
	foreground: '--color-base-content',

	primary: '--color-primary',
	onPrimary: '--color-primary-content',

	secondary: '--color-secondary',
	onSecondary: '--color-secondary-content',

	accent: '--color-accent',
	onAccent: '--color-accent-content',

	neutral: '--color-neutral',
	onNeutral: '--color-neutral-content',

	info: '--color-info',
	onInfo: '--color-info-content',

	success: '--color-success',
	onSuccess: '--color-success-content',

	warning: '--color-warning',
	onWarning: '--color-warning-content',

	error: '--color-error',
	onError: '--color-error-content',
} as const satisfies Record<HostThemeColor, string>;

const COLOR_ROLES = Object.keys(COLOR_PROPERTIES) as HostThemeColor[];

interface ThemeComputedStyle {
	readonly colorScheme: string;
	getPropertyValue(property: string): string;
}

/**
 * One theme source per host document.
 *
 * The source is created without reading browser APIs, settings,
 * or the backend. It can therefore be injected during API bootstrap.
 */
let snapshot: HostTheme | null = null;

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
	listeners.add(listener);

	return () => {
		listeners.delete(listener);
	};
}

function getSnapshot(): HostTheme | null {
	return snapshot;
}

/**
 * The only theme interface injected into the App SDK.
 *
 * The publisher is intentionally not a member of this object.
 */
export const hostThemeSource: IHostValue<HostTheme | null> = Object.freeze({
	getSnapshot,
	subscribe,
});

function readThemeColors(style: ThemeComputedStyle): Partial<Record<HostThemeColor, string>> {
	const colors: Partial<Record<HostThemeColor, string>> = {};

	for (const role of COLOR_ROLES) {
		const property = COLOR_PROPERTIES[role];
		const value = style.getPropertyValue(property).trim();

		if (value) {
			colors[role] = value;
		}
	}

	return colors;
}

function sameColors(previous: HostTheme['colors'], next: HostTheme['colors']): boolean {
	for (const role of COLOR_ROLES) {
		if (previous[role] !== next[role]) {
			return false;
		}
	}

	return true;
}

function resolveDarkness(style: ThemeComputedStyle, darkByName: boolean): boolean {
	const scheme = style.colorScheme.trim().toLowerCase();

	// An explicit CSS color scheme describes the applied theme.
	if (scheme === 'dark') {
		return true;
	}

	if (scheme === 'light') {
		return false;
	}

	// Some themes declare no explicit color scheme or permit both.
	return darkByName;
}

/**
 * Host-only publication entry point.
 *
 * Call after the effective theme has been applied to the document.
 * The supplied style must describe that applied theme.
 */
export function publishAppliedTheme(id: string, darkByName: boolean, style: ThemeComputedStyle): void {
	const isDark = resolveDarkness(style, darkByName);
	const colors = readThemeColors(style);

	if (snapshot !== null && snapshot.id === id && snapshot.isDark === isDark && sameColors(snapshot.colors, colors)) {
		return;
	}

	snapshot = Object.freeze({
		id,
		isDark,
		colors: Object.freeze(colors),
	});

	for (const listener of listeners) {
		listener();
	}
}
