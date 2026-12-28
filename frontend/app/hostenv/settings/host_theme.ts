import type { IHostValue } from '@/appsdk/host/spec/host_environment';

/**
 * Host-owned dark-mode state.
 *
 * Theme names, CSS variables, and DaisyUI colors remain private to hostenv.
 */
let isDark = false;

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
	listeners.add(listener);

	return () => {
		listeners.delete(listener);
	};
}

function getSnapshot(): boolean {
	return isDark;
}

/**
 * The only appearance value injected into the App SDK.
 *
 * The publisher is intentionally not a member of this object.
 */
export const hostDarkModeSource: IHostValue<boolean> = Object.freeze({
	getSnapshot,
	subscribe,
});

/**
 * Host-only publication entry point.
 */
export function publishHostDarkMode(nextIsDark: boolean): void {
	if (isDark === nextIsDark) {
		return;
	}

	isDark = nextIsDark;

	for (const listener of listeners) {
		listener();
	}
}
