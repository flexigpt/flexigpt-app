import { useSyncExternalStore } from 'react';

import { useTheme } from '@/hooks/use_theme_provider';

import { ALL_DARK_THEMES } from '@/components/settings/setting';

const PREFERS_DARK_QUERY = '(prefers-color-scheme: dark)';

function subscribePrefersDark(onStoreChange: () => void): () => void {
	if (typeof window === 'undefined' || !window.matchMedia) {
		return () => {};
	}

	const mediaQuery = window.matchMedia(PREFERS_DARK_QUERY);
	const handler = () => {
		onStoreChange();
	};

	mediaQuery.addEventListener('change', handler);
	return () => {
		mediaQuery.removeEventListener('change', handler);
	};
}

function getPrefersDarkSnapshot(): boolean | undefined {
	if (typeof window === 'undefined' || !window.matchMedia) {
		return undefined;
	}
	return window.matchMedia(PREFERS_DARK_QUERY).matches;
}

function getPrefersDarkServerSnapshot(): boolean | undefined {
	return undefined;
}

function usePrefersDark(): boolean | undefined {
	return useSyncExternalStore(subscribePrefersDark, getPrefersDarkSnapshot, getPrefersDarkServerSnapshot);
}

export function useIsDarkTheme(): boolean {
	const { theme: providerTheme } = useTheme();
	const prefersDark = usePrefersDark();

	/* “system” → fall back to prefers-color-scheme */
	if (providerTheme === 'system') {
		return prefersDark ?? false;
	}

	return ALL_DARK_THEMES.includes(providerTheme as any);
}
