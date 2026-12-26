import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { PendingComposer } from '@/chats/workflowsession/manual_action_plan';
import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';
import { reportChatFailure } from '@/chats/workflowsession/workflow_commands';

interface Budget {
	key: string;
	count: number;
	flight?: Promise<void>;
	done: boolean;
}

export function useComposerAttention(
	tabID: string,
	store: SessionRuntimeStore | undefined,
	scope: PendingComposer,
	ready: boolean,
	read: (id: string) => Promise<void>,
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
			budget = { key, count: 0, done: false };
			budgets.current.set(store, budget);
		}
		const entry = budget;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const current = () =>
			!stopped &&
			live.current.store === store &&
			live.current.ready &&
			live.current.key === key &&
			budgets.current.get(store) === entry;
		const advance = async () => {
			if (!current()) {
				return;
			}
			if (entry.flight) {
				await entry.flight;
			} else if (entry.count < 3) {
				entry.count++;
				entry.flight = read(tabID)
					.catch((error: unknown) => {
						// Missing descriptors are not errors. A failed transport
						// read is diagnostic only; do not put it in the composer.
						if (entry.count === 3) {
							reportChatFailure('chat.pending-actions.read.failed', error, { tabID });
						}
					})
					.finally(() => {
						entry.flight = undefined;
						if (entry.count === 3) {
							entry.done = true;
						}
					});
				await entry.flight;
			}
			if (!current()) {
				return;
			}
			if (entry.done) {
				setExhaustion({ store, key });
			} else {
				timer = setTimeout(() => {
					void advance();
				}, 250);
			}
		};
		timer = setTimeout(
			() => {
				void advance();
			},
			entry.done ? 0 : 250
		);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}, [read, ready, scope.missingKey, store, tabID]);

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
