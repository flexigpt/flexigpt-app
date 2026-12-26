import { useCallback, useEffect, useRef } from 'react';

import type { PendingComposer } from '@/chats/workflowsession/manual_action_plan';

export function useComposerAttention(
	tabID: string,
	scope: PendingComposer,
	ready: boolean,
	reveal: (id: string, visible: boolean) => void
) {
	const seen = useRef(new Map<string, string>());

	useEffect(() => {
		if (!ready) {
			return;
		}

		const needsComposer = scope.attention || Boolean(scope.missingKey);
		if (!needsComposer) {
			seen.current.delete(tabID);
			return;
		}

		if (seen.current.get(tabID) !== scope.episode) {
			seen.current.set(tabID, scope.episode);
			reveal(tabID, true);
		}
	}, [ready, reveal, scope.attention, scope.episode, scope.missingKey, tabID]);

	const forget = useCallback((id: string) => {
		seen.current.delete(id);
	}, []);
	return { forget };
}
