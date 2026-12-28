import type { ReactNode } from 'react';
import { createContext, useContext, useLayoutEffect } from 'react';

/**
 * Application-provided content for host-owned title bar regions.
 *
 * The host controls layout, window controls, drag regions,
 * and whether a title bar is available.
 */
export interface TitleBarSlots {
	readonly left?: ReactNode;
	readonly center?: ReactNode;
	readonly right?: ReactNode;
}

/**
 * Register a contribution and return its release function.
 *
 * A release function must remove only its own contribution.
 */
export type TitleBarContributor = (slots: TitleBarSlots) => () => void;

const TitleBarContributionContext = createContext<TitleBarContributor | null>(null);

/**
 * Host composition point.
 *
 * A host without a title bar can omit this provider entirely.
 */
export const TitleBarContributionProvider = TitleBarContributionContext.Provider;

const EMPTY_TITLE_BAR_DEPS: readonly unknown[] = [];

/**
 * Indicates whether the current host shell accepts title bar content.
 */
/** @public */
// oxlint-disable-next-line react/only-export-components
export function useHasTitleBar(): boolean {
	return useContext(TitleBarContributionContext) !== null;
}

/**
 * Contribute title bar content while the calling component is mounted.
 *
 * The optional dependency argument preserves the existing consumer API.
 * The host controls ownership and rendering.
 *
 * Without a host provider, this hook is a no-op.
 */
// oxlint-disable-next-line react/only-export-components
export function useTitleBarContent(slots: TitleBarSlots, deps: readonly unknown[] = EMPTY_TITLE_BAR_DEPS): void {
	const contribute = useContext(TitleBarContributionContext);

	useLayoutEffect(() => {
		if (!contribute) {
			return;
		}

		return contribute(slots);
	}, [contribute, deps, slots]);
}
