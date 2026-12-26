import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { PendingComposer } from '@/chats/workflowsession/manual_action_plan';
import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';

interface Budget {
	key: string;
	done: boolean;
}

const ACTION_PUBLICATION_GRACE_MS = 750;

export function useComposerAttention(
	tabID: string,
	store: SessionRuntimeStore | undefined,
	scope: PendingComposer,
	ready: boolean,
	reveal: (id: string, visible: boolean) => void
) {
	const budgets = useRef(new WeakMap<SessionRuntimeStore, Budget>());
	const seen = useRef(new Map<string, string>());
	const live = useRef({ store, key: scope.missingKey, ready });
	const [exhaustion, setExhaustion] = useState<{ store: SessionRuntimeStore; key: string }>();
	useLayoutEffect(() => {
		live.current = { store, key: scope.missingKey, ready };
	}, [ready, scope.missingKey, store]);

	useEffect(() => {
		if (!store || !ready) {
			return;
		}
		const key = scope.missingKey;
		if (!key) {
			budgets.current.delete(store);
			return;
		}
		let budget = budgets.current.get(store);
		if (!budget || budget.key !== key) {
			budget = { key, done: false };
			budgets.current.set(store, budget);
		}
		const entry = budget;
		let stopped = false;

		const current = () =>
			!stopped &&
			live.current.store === store &&
			live.current.ready &&
			live.current.key === key &&
			budgets.current.get(store) === entry;

		if (entry.done) {
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-external-store-subscription
			setExhaustion({ store, key });
			return;
		}

		// Runtime events are authoritative after initial hydration. Do not
		// convert a temporarily unpublished action into a full Session read.
		// The reducer updates immediately when the missing action arrives.
		const timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
			if (!current()) {
				return;
			}
			entry.done = true;
			setExhaustion({ store, key });
		}, ACTION_PUBLICATION_GRACE_MS);

		return () => {
			stopped = true;
			if (timer !== undefined) {
				clearTimeout(timer);
			}
		};
	}, [ready, scope.missingKey, store]);

	const exhausted = Boolean(
		store &&
		scope.missingKey &&
		exhaustion?.store === store &&
		exhaustion.key === scope.missingKey &&
		// oxlint-disable-next-line react/refs
		budgets.current.get(store)?.done
	);
	useEffect(() => {
		if (!ready) {
			return;
		}
		if (!scope.attention && !exhausted) {
			if (!scope.missingKey) {
				seen.current.delete(tabID);
			}
			return;
		}
		if (seen.current.get(tabID) !== scope.episode) {
			seen.current.set(tabID, scope.episode);
			reveal(tabID, true);
		}
	}, [exhausted, ready, reveal, scope.attention, scope.episode, scope.missingKey, tabID]);

	const forget = useCallback((id: string) => {
		seen.current.delete(id);
	}, []);
	return { exhausted, forget };
}
