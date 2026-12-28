import type { ReactNode } from 'react';
import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';

import { hostThemeSource, publishAppliedTheme } from '@/components/settings/host_theme';
import { ALL_DARK_THEMES, CustomThemeDark, CustomThemeLight, CustomThemeSystem } from '@/components/settings/setting';
import { getStartupThemeSync, initStartupTheme } from '@/components/settings/use_startup_theme';

const THEME_STORAGE_KEY = 'flexigpt-theme';
const PREFERS_DARK_QUERY = '(prefers-color-scheme: dark)';

interface ThemePreferenceContextValue {
	/**
	 * The selected host preference.
	 *
	 * Unlike the SDK theme snapshot, this can be "system".
	 */
	theme: string;

	setTheme: (theme: string) => void;
}

const ThemePreferenceContext = createContext<ThemePreferenceContextValue | null>(null);

function readInitialPreference(): string {
	if (typeof window === 'undefined') {
		return CustomThemeSystem;
	}

	// Preserve the existing local preference precedence.
	try {
		const saved = window.localStorage.getItem(THEME_STORAGE_KEY);

		if (saved) {
			return saved;
		}
	} catch {
		// Storage can be unavailable in restricted browser environments.
	}

	try {
		return getStartupThemeSync().name;
	} catch {
		return CustomThemeSystem;
	}
}

function persistPreference(theme: string): void {
	try {
		window.localStorage.setItem(THEME_STORAGE_KEY, theme);
	} catch {
		// The theme can still be applied without local storage.
		// Backend persistence remains owned by ThemeSelector.
	}
}

function getSystemPreferenceQuery(preference: string): MediaQueryList | null {
	if (preference !== CustomThemeSystem || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return null;
	}

	return window.matchMedia(PREFERS_DARK_QUERY);
}

function resolveEffectiveTheme(preference: string, prefersDark: boolean): string {
	if (preference === CustomThemeSystem) {
		return prefersDark ? CustomThemeDark : CustomThemeLight;
	}

	return preference;
}

function disableTransitionsForFrame(): void {
	const style = document.createElement('style');

	style.textContent = '*{transition:none!important;}';

	document.head.append(style);

	// Flush the transition override before changing the theme.
	document.body.getBoundingClientRect();

	window.requestAnimationFrame(() => {
		style.remove();
	});
}

/**
 * The single host-owned path for applying and publishing a theme.
 *
 * The SDK snapshot always describes the effective document theme,
 * not a pending preference or backend setting.
 */
function applyEffectiveTheme(preference: string, prefersDark: boolean): void {
	const effective = resolveEffectiveTheme(preference, prefersDark);
	const root = document.documentElement;

	if (root.dataset.theme !== effective) {
		disableTransitionsForFrame();
		root.dataset.theme = effective;
	}

	// Read computed properties only after applying data-theme.
	const style = window.getComputedStyle(root);

	publishAppliedTheme(effective, ALL_DARK_THEMES.includes(effective), style);
}

/**
 * Called by the root client loader.
 *
 * API injection has already installed hostThemeSource by this point.
 * Prime the source before application components mount.
 */
// oxlint-disable-next-line react/only-export-components
export async function initHostTheme(): Promise<void> {
	if (typeof window === 'undefined') {
		return;
	}

	await initStartupTheme();

	// A client loader can run again during navigation or revalidation.
	// It must not overwrite an active theme preference.
	if (hostThemeSource.getSnapshot() !== null) {
		return;
	}

	const preference = readInitialPreference();
	const systemQuery = getSystemPreferenceQuery(preference);

	applyEffectiveTheme(preference, systemQuery?.matches ?? false);
}

interface CustomThemeProviderProps {
	children: ReactNode;
}

/**
 * Owns the host's editable theme preference and OS subscription.
 *
 * Application components consume the read-only SDK theme source,
 * never this preference context.
 */
export function CustomThemeProvider({ children }: CustomThemeProviderProps) {
	const [theme, setTheme] = useState<string>(readInitialPreference);

	useLayoutEffect(() => {
		persistPreference(theme);

		const systemQuery = getSystemPreferenceQuery(theme);

		const apply = () => {
			applyEffectiveTheme(theme, systemQuery?.matches ?? false);
		};

		// Subscribe before the initial application so that an OS change
		// cannot be missed between reading and subscribing.
		systemQuery?.addEventListener('change', apply);

		apply();

		// Re-read colors if the initial stylesheet load finishes later.
		// Snapshot equality suppresses unchanged notifications.
		if (document.readyState !== 'complete') {
			window.addEventListener('load', apply, { once: true });
		}

		return () => {
			systemQuery?.removeEventListener('change', apply);
			window.removeEventListener('load', apply);
		};
	}, [theme]);

	const value = useMemo<ThemePreferenceContextValue>(
		() => ({
			theme,
			setTheme,
		}),
		[theme]
	);

	return <ThemePreferenceContext.Provider value={value}>{children}</ThemePreferenceContext.Provider>;
}

/**
 * Host-only editable preference hook.
 *
 * Used by the settings UI, not by applications or SDK components.
 */
// oxlint-disable-next-line react/only-export-components
export function useTheme(): ThemePreferenceContextValue {
	const context = useContext(ThemePreferenceContext);

	if (!context) {
		throw new Error('useTheme must be used inside CustomThemeProvider.');
	}

	return context;
}
