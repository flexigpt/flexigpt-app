import { useCallback, useSyncExternalStore } from 'react';

import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { SessionActionChanged } from '@/appsdk/sessions/lib/workflow_session_commands';

interface Lock {
	busy: boolean;
	listeners: Set<() => void>;
}

const locks = new WeakMap<SessionRuntimeStore, Lock>();

function lockFor(store: SessionRuntimeStore): Lock {
	let lock = locks.get(store);
	if (!lock) {
		lock = { busy: false, listeners: new Set() };
		locks.set(store, lock);
	}
	return lock;
}

function publish(lock: Lock, busy: boolean) {
	lock.busy = busy;
	for (const notify of lock.listeners) {
		notify();
	}
}

export async function withComposerCommand<T>(store: SessionRuntimeStore, action: () => Promise<T>): Promise<T> {
	const lock = lockFor(store);
	if (lock.busy) {
		throw new SessionActionChanged();
	}
	publish(lock, true);
	try {
		return await action();
	} finally {
		publish(lock, false);
	}
}

export function useComposerCommandBusy(store?: SessionRuntimeStore): boolean {
	const subscribe = useCallback(
		(notify: () => void) => {
			if (!store) {
				return () => {};
			}
			const lock = lockFor(store);
			lock.listeners.add(notify);
			return () => {
				lock.listeners.delete(notify);
			};
		},
		[store]
	);
	const snapshot = useCallback(() => Boolean(store && lockFor(store).busy), [store]);
	return useSyncExternalStore(subscribe, snapshot, snapshot);
}
