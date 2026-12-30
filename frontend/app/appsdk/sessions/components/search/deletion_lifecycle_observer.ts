import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/spec/ui_workflow';
import type { SessionLifecycleReadResult, SessionRuntimeEvent } from '@/appsdk/sessions/spec/workflow';
import { SessionRuntimeEventKind, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';

export interface DeletionLifecycleObserver {
	recover(reason: string): Promise<void>;
	dispose(): void;
}

interface DeletionLifecycleObserverArgs {
	sessionID: SessionID;
	onState(snapshot: SessionLifecycleReadResult): void;
	onDeleted(): void;
	onUncertain(message: string): void;
}

/**
 * Observes only the affected Session.
 *
 * No full Session hydration, search-page polling, or command replay is
 * performed by this observer.
 */
export function createDeletionLifecycleObserver(args: DeletionLifecycleObserverArgs): DeletionLifecycleObserver {
	let disposed = false;
	let terminal = false;
	let eventStreamID: string | undefined;
	let eventSequence = 0;
	let observationVersion = 0;

	let recovery: Promise<void> | undefined;
	let recoveryRequested = false;

	const apply = (next: SessionLifecycleReadResult) => {
		if (disposed || terminal || next.sessionID !== args.sessionID) {
			return;
		}

		const deleted = next.state === UnifiedSessionReadState.Deleted;

		if (
			!deleted &&
			eventStreamID !== undefined &&
			next.eventStreamID === eventStreamID &&
			next.eventSequence < eventSequence
		) {
			return;
		}

		eventStreamID = next.eventStreamID;
		eventSequence = next.eventSequence;
		observationVersion += 1;

		if (deleted) {
			terminal = true;
		}

		args.onState(next);

		if (deleted) {
			args.onDeleted();
		}
	};

	const recover = (reason: string): Promise<void> => {
		if (disposed || terminal) {
			return Promise.resolve();
		}

		if (recovery) {
			recoveryRequested = true;
			return recovery;
		}

		const version = observationVersion;

		const run = Promise.resolve()
			.then(() => workflowSessionAppAPI.getSessionLifecycleReadResult(args.sessionID))
			.then(result => {
				if (disposed || terminal) {
					return;
				}

				if (result.sessionID !== args.sessionID) {
					throw new Error('Deletion lifecycle read belongs to another Session.');
				}

				if (result.state === UnifiedSessionReadState.Deleted) {
					apply(result);
					return;
				}

				if (
					version !== observationVersion &&
					(result.eventStreamID !== eventStreamID || result.eventSequence < eventSequence)
				) {
					return;
				}

				apply(result);
			})
			.catch((error: unknown) => {
				if (!disposed && !terminal) {
					const message = error instanceof Error ? error.message : 'The deletion lifecycle could not be read.';

					args.onUncertain(`${reason}. ${message}`);
				}
			})
			.finally(() => {
				if (recovery === run) {
					recovery = undefined;
				}

				if (recoveryRequested && !disposed && !terminal) {
					recoveryRequested = false;
					void recover('Deletion lifecycle changed during recovery');
				}
			});

		recovery = run;

		return run;
	};

	const acceptEvent = (event: SessionRuntimeEvent) => {
		if (disposed || terminal || event.sessionID !== args.sessionID) {
			return;
		}

		if (event.kind === SessionRuntimeEventKind.SessionDeleted) {
			apply({
				sessionID: args.sessionID,
				state: UnifiedSessionReadState.Deleted,
				eventStreamID: event.eventStreamID,
				eventSequence: event.eventSequence,
			});

			return;
		}

		if (
			!event.eventStreamID ||
			!Number.isSafeInteger(event.eventSequence) ||
			event.eventSequence <= 0 ||
			event.kind === SessionRuntimeEventKind.ResyncRequired
		) {
			void recover('Deletion event delivery requires recovery');
			return;
		}

		if (eventStreamID !== undefined && event.eventStreamID !== eventStreamID) {
			void recover('Deletion event stream changed');
			return;
		}

		if (event.eventSequence <= eventSequence) {
			return;
		}

		if (eventSequence > 0 && event.eventSequence !== eventSequence + 1) {
			void recover('Deletion event sequence has a gap');
			return;
		}

		if (event.session.closing) {
			apply({
				sessionID: args.sessionID,
				state: UnifiedSessionReadState.Closing,
				closing: event.session.closing,
				eventStreamID: event.eventStreamID,
				eventSequence: event.eventSequence,
			});

			return;
		}

		eventStreamID = event.eventStreamID;
		eventSequence = event.eventSequence;
		observationVersion += 1;
	};

	const invalidate = (invalidation: UIWorkflowSessionInvalidation) => {
		if (disposed || terminal || (invalidation.sessionID !== undefined && invalidation.sessionID !== args.sessionID)) {
			return;
		}

		void recover(`Deletion event delivery was interrupted: ${invalidation.reason}`);
	};

	const unsubscribe = workflowSessionAppAPI.observeRuntimeSession(args.sessionID, acceptEvent, invalidate);

	return {
		recover,
		dispose: () => {
			if (disposed) {
				return;
			}

			disposed = true;
			unsubscribe();
		},
	};
}
