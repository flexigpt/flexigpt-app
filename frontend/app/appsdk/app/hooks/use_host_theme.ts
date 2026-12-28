import { useSyncExternalStore } from 'react';

import type { HostTheme } from '@/appsdk/host/spec/host_environment';
import { hostEnvironmentAppAPI } from '@/appsdk/app/spec/appapi';

function getServerThemeSnapshot(): HostTheme | null {
	return null;
}

function getServerDarkSnapshot(): boolean {
	return false;
}

/**
 * Subscribe to the complete effective host theme.
 *
 * A new snapshot is produced when the effective theme identity,
 * darkness, or supplied colors change.
 *
 * Returns null when the host has not supplied theme information.
 */
/** @public */
export function useHostTheme(): HostTheme | null {
	const source = hostEnvironmentAppAPI.theme;

	return useSyncExternalStore(source.subscribe, source.getSnapshot, getServerThemeSnapshot);
}

/**
 * Subscribe only to the effective dark/light classification.
 *
 * Palette-only changes do not change the selected boolean value.
 */
export function useIsDarkTheme(): boolean {
	const source = hostEnvironmentAppAPI.theme;

	return useSyncExternalStore(source.subscribe, () => source.getSnapshot()?.isDark ?? false, getServerDarkSnapshot);
}
