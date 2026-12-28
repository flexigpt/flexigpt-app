import { useSyncExternalStore } from 'react';

import { hostEnvironmentAppAPI } from '@/appsdk/app/spec/appapi';

function getServerDarkSnapshot(): boolean {
	return false;
}

/**
 * Subscribe to the host's effective dark-mode state.
 */
export function useIsDarkTheme(): boolean {
	const source = hostEnvironmentAppAPI.isDark;

	return useSyncExternalStore<boolean>(source.subscribe, source.getSnapshot, getServerDarkSnapshot);
}
