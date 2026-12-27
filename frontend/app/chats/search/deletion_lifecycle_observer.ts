import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/spec/ui_workflow';
import type { SessionClosing, SessionLifecycleReadResult } from '@/appsdk/sessions/spec/workflow';
import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { SessionRuntimeEventKind, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';

interface DeletionLifecycleSnapshot {
	sessionID: string;
	state: UnifiedSessionReadState;
	closing?: SessionClosing;
	eventStreamID?: string;
	eventSequence: number;
	message?: string;
}

export interface DeletionLifecycleObserver {
	recover(reason: string): Promise<void>;
	dispose(): void;
}

export interface DeletionLifecycleObserverArgs {
	sessionID: string;
	onState(snapshot: DeletionLifecycleSnapshot): void;
	onDeleted(): void;
	onUncertain(message: string): void;
}

function snapshotFromRead(result: SessionLifecycleReadResult): DeletionLifecycleSnapshot {
	return {
		sessionID: result.sessionID,
		state: result.state,
		closing: result.closing,
		eventStreamID: result.eventStreamID,
		eventSequence: result.eventSequence,
		message: result.message,
	};
}

/**
 * Tracks only the affected deletion observer. It never hydrates a Session,
 * conversation, execution graph, or search page to infer terminal deletion.
 */
export function createDeletionLifecycleObserver(args: DeletionLifecycleObserverArgs): DeletionLifecycleObserver {
	let disposed = false;
	let eventStreamID: string | undefined;
	let eventSequence = 0;
	let recovery: Promise<void> | undefined;

	const apply = (next: DeletionLifecycleSnapshot) => {
		if (disposed) {
			return;
		}

		eventStreamID = next.eventStreamID;
		eventSequence = next.eventSequence;
		args.onState(next);

		if (next.state === UnifiedSessionReadState.Deleted) {
			args.onDeleted();
		}
	};

	const recover = async (reason: string): Promise<void> => {
		if (disposed) {
			return;
		}
		if (recovery) {
			return recovery;
		}

		recovery = workflowSessionAppAPI
			.getSessionLifecycleReadResult(args.sessionID)
			.then(result => {
				if (result.sessionID !== args.sessionID) {
					throw new Error('Deletion lifecycle read belongs to another conversation.');
				}
				apply(snapshotFromRead(result));
			})
			.catch((error: unknown) => {
				if (!disposed) {
					args.onUncertain(
						`${reason}. ${error instanceof Error ? error.message : 'The current deletion lifecycle could not be read.'}`
					);
				}
			})
			.finally(() => {
				recovery = undefined;
			});

		return recovery;
	};

	const acceptEvent = (event: {
		eventStreamID: string;
		eventSequence: number;
		kind: SessionRuntimeEventKind;
		session: { closing?: SessionClosing };
	}) => {
		if (disposed) {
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

		const streamChanged = eventStreamID !== undefined && event.eventStreamID !== eventStreamID;
		const gap = !streamChanged && eventSequence > 0 && event.eventSequence !== eventSequence + 1;
		if (streamChanged || gap) {
			void recover(streamChanged ? 'Deletion event stream changed' : 'Deletion event sequence has a gap');
			return;
		}
		if (!streamChanged && event.eventSequence <= eventSequence) {
			return;
		}

		eventStreamID = event.eventStreamID;
		eventSequence = event.eventSequence;
		if (event.session.closing) {
			apply({
				sessionID: args.sessionID,
				state: UnifiedSessionReadState.Closing,
				closing: event.session.closing,
				eventStreamID,
				eventSequence,
			});
		}
	};

	const invalidate = (invalidation: UIWorkflowSessionInvalidation) => {
		if (invalidation.sessionID && invalidation.sessionID !== args.sessionID) {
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
