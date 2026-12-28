import { useCallback, useEffect, useRef } from 'react';

import type { PendingComposer } from '@/chats/workflowsession/manual_action_plan';

export function useComposerAttention(
	tabID: string,
	scope: PendingComposer,
	canReveal: boolean,
	reveal: (id: string, visible: boolean) => void
) {
	const seen = useRef(new Map<string, string>());

	useEffect(() => {
		if (!canReveal) {
			return;
		}

		// missingKey is a runtime-publication gap. It can exist while the
		// backend is preparing the next response action, but it is never a
		// request for user input. Revealing the composer for it caused the
		// transient "Waiting for the runtime..." panel.
		const needsComposer = scope.requiresUserAttention;
		if (!needsComposer) {
			seen.current.delete(tabID);
			return;
		}

		if (seen.current.get(tabID) !== scope.episode) {
			seen.current.set(tabID, scope.episode);
			reveal(tabID, true);
		}
	}, [canReveal, reveal, scope.episode, scope.requiresUserAttention, tabID]);

	const forget = useCallback((id: string) => {
		seen.current.delete(id);
	}, []);
	return { forget };
}
