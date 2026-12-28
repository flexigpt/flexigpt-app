import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useState } from 'react';

import type { TitleBarContributor, TitleBarSlots } from '@/appsdk/app/hooks/use_title_bar';
import { TitleBarContributionProvider } from '@/appsdk/app/hooks/use_title_bar';

const EMPTY_TITLE_BAR_SLOTS: TitleBarSlots = Object.freeze({});

interface TitleBarRegistration {
	readonly slots: TitleBarSlots;
}

/**
 * Host-only rendering context.
 *
 * Applications receive the stable contribution function through
 * the SDK context, not the host's active slot state.
 */
const ActiveTitleBarSlotsContext = createContext<TitleBarSlots>(EMPTY_TITLE_BAR_SLOTS);

interface TitleBarProviderProps {
	children: ReactNode;
}

/**
 * Owns title bar content for one host shell.
 *
 * The most recently registered contribution is active.
 * Removing it restores the previous contribution, if any.
 *
 * Registration identity prevents cleanup from an old page
 * from removing a newer page's contribution.
 */
export function TitleBarProvider({ children }: TitleBarProviderProps) {
	const [registrations, setRegistrations] = useState<readonly TitleBarRegistration[]>([]);

	const contribute = useCallback<TitleBarContributor>(slots => {
		const registration: TitleBarRegistration = {
			slots,
		};

		setRegistrations(previous => [...previous, registration]);

		let released = false;

		return () => {
			if (released) {
				return;
			}

			released = true;

			setRegistrations(previous => previous.filter(entry => entry !== registration));
		};
	}, []);

	const activeSlots = registrations.at(-1)?.slots ?? EMPTY_TITLE_BAR_SLOTS;

	return (
		<TitleBarContributionProvider value={contribute}>
			<ActiveTitleBarSlotsContext.Provider value={activeSlots}>{children}</ActiveTitleBarSlotsContext.Provider>
		</TitleBarContributionProvider>
	);
}

/**
 * Host-only reader used by the actual title bar component.
 */
// oxlint-disable-next-line react/only-export-components
export function useTitleBarSlots(): TitleBarSlots {
	return useContext(ActiveTitleBarSlotsContext);
}
