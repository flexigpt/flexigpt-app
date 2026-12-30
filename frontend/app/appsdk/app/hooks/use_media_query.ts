import { useCallback, useMemo, useSyncExternalStore } from 'react';

function getServerSnapshot(): boolean {
	return false;
}

/**
 * Subscribe to a CSS media query without measuring component geometry.
 */
export function useMediaQuery(query: string): boolean {
	const media = useMemo(
		() =>
			typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : undefined,
		[query]
	);

	const subscribe = useCallback(
		(listener: () => void) => {
			if (!media) {
				return () => {};
			}

			media.addEventListener('change', listener);

			return () => {
				media.removeEventListener('change', listener);
			};
		},
		[media]
	);

	const getSnapshot = useCallback(() => media?.matches ?? false, [media]);

	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
