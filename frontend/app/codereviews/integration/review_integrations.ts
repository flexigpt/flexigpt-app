import { useCallback, useSyncExternalStore } from 'react';

import type { ReviewCLIStatus } from '@/codereviews/integration/review_commands';
import { reviewCommands } from '@/codereviews/integration/review_commands';

interface IntegrationSnapshot {
	loading: boolean;
	checked: boolean;
	statuses: ReviewCLIStatus[];
}

function createIntegrationState(host: string) {
	let snapshot: IntegrationSnapshot = {
		loading: false,
		checked: false,
		statuses: [],
	};

	let pending: Promise<void> | undefined;

	const listeners = new Set<() => void>();

	const publish = (next: IntegrationSnapshot) => {
		snapshot = next;

		for (const listener of listeners) {
			listener();
		}
	};

	const refresh = (): Promise<void> => {
		if (pending) {
			return pending;
		}

		publish({ ...snapshot, loading: true });

		const request = Promise.all([
			reviewCommands.probe('git'),
			reviewCommands.probe('gh'),
			reviewCommands.probe('glab', host),
		])
			.then(statuses => {
				publish({
					loading: false,
					checked: true,
					statuses,
				});
			})
			.catch(() => {
				publish({
					...snapshot,
					checked: true,
					loading: false,
				});
			})
			.finally(() => {
				if (pending === request) {
					pending = undefined;
				}
			});

		pending = request;

		return request;
	};

	return {
		subscribe: (listener: () => void): (() => void) => {
			listeners.add(listener);

			return () => {
				listeners.delete(listener);
			};
		},

		getSnapshot: () => snapshot,

		refresh,
	};
}

const states = new Map<string, ReturnType<typeof createIntegrationState>>();

function stateForHost(host: string) {
	let state = states.get(host);

	if (!state) {
		state = createIntegrationState(host);
		states.set(host, state);
	}

	return state;
}

export function useReviewIntegrations(host = 'gitlab.com') {
	const source = stateForHost(host);

	const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);

	const refresh = useCallback(() => source.refresh(), [source]);

	return {
		...snapshot,
		refresh,
	};
}
