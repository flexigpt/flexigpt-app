import { countChatDebugEvent } from '@/lib/chat_debug_trace';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/ui_workflow';
import type { SessionRuntimeEvent, UnifiedSessionReadResult } from '@/appsdk/sessions/workflow';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { SessionRuntimeEventKind, UnifiedSessionReadState } from '@/appsdk/sessions/base';
import { workflowResponseOperationFactsKey } from '@/appsdk/sessions/workflow';
import { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';

const MAX_READS_PER_RECOVERY = 8;

/**
 * Owns listener attachment, initial hydration, and affected-Session recovery.
 *
 * There is no focus listener, polling timer, receipt refresh, or tab-selection
 * refresh. A failed recovery is stopped until an explicit retry or a known
 * listener reattachment.
 */
export class SessionRuntimeConnection {
	public readonly store: SessionRuntimeStore;

	private readonly unsubscribeStore: () => void;
	private readonly unsubscribeEvents: () => void;
	private hydration: Promise<UnifiedSessionReadResult> | undefined;
	private lastRead: UnifiedSessionReadResult | undefined;
	private initializationSignals = 0;
	private recoveryBlocked = false;
	private readonly operationFactsRequests = new Map<string, Promise<void>>();
	private disposed = false;

	constructor(
		public readonly sessionID: string,
		onChange: (store: SessionRuntimeStore) => void,
		private readonly onError: (error: unknown) => void
	) {
		this.store = new SessionRuntimeStore(sessionID);
		this.unsubscribeStore = this.store.subscribe(() => {
			if (!this.disposed) {
				onChange(this.store);
			}
		});

		try {
			this.unsubscribeEvents = workflowSessionAppAPI.observeRuntimeSession(
				sessionID,
				event => {
					if (this.disposed) {
						return;
					}

					if (
						event.kind === SessionRuntimeEventKind.SessionCreated ||
						event.kind === SessionRuntimeEventKind.SessionChanged
					) {
						this.initializationSignals += 1;
					}
					const previousEventSequence = this.store.getSnapshot().eventSequence;
					try {
						this.store.receive(event);
						const current = this.store.getSnapshot();
						if (
							previousEventSequence < event.eventSequence &&
							current.eventStreamID === event.eventStreamID &&
							current.eventSequence === event.eventSequence &&
							!current.needsResync
						) {
							this.loadCompletedResponseOperationFacts(event);
						}
					} catch (error) {
						chatReportError('runtime.reducer.failed', error, {
							sessionID,
							kind: event.kind,
							eventSequence: event.eventSequence,
						});
						this.store.requestResync('listener-failure');
					}

					if (this.store.getSnapshot().needsResync) {
						this.recoverAutomatically();
					} else if (
						!this.store.getSnapshot().hydrated &&
						this.lastRead &&
						this.lastRead.state !== UnifiedSessionReadState.Deleted &&
						(event.kind === SessionRuntimeEventKind.SessionCreated ||
							event.kind === SessionRuntimeEventKind.SessionChanged)
					) {
						this.recoverAutomatically();
					}
				},
				invalidation => {
					this.handleInvalidation(invalidation);
				}
			);
		} catch (error) {
			this.unsubscribeStore();
			this.store.dispose();
			throw error;
		}
	}

	public hydrate(recovery = false): Promise<UnifiedSessionReadResult> {
		if (recovery) {
			this.recoveryBlocked = false;
		}
		return this.startRead(recovery);
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}

		this.disposed = true;
		this.unsubscribeEvents();
		this.unsubscribeStore();
		this.store.dispose();
		this.operationFactsRequests.clear();
	}

	private loadCompletedResponseOperationFacts(event: SessionRuntimeEvent): void {
		if (
			this.disposed ||
			event.kind !== SessionRuntimeEventKind.ResponseCompleted ||
			!event.executionID ||
			!event.workItemID ||
			!event.responseID ||
			!this.store.getSnapshot().hydrated
		) {
			return;
		}

		const request = {
			target: {
				sessionID: event.sessionID,
				executionID: event.executionID,
				workItemID: event.workItemID,
			},
			operationID: event.responseID,
		};
		const key = workflowResponseOperationFactsKey(request.target, request.operationID);

		if (this.store.getResponseOperationFacts(request) !== undefined || this.operationFactsRequests.has(key)) {
			return;
		}

		const requestPromise = workflowSessionAppAPI
			.getWorkflowResponseOperationFacts(request)
			.then(facts => {
				if (!this.disposed) {
					this.store.applyResponseOperationFacts(facts);
				}
			})
			.catch((error: unknown) => {
				const current = this.store.getSnapshot();
				const response = this.store.getResponse(event.executionID ?? '', event.workItemID ?? '');
				const stale =
					this.disposed ||
					current.readState === UnifiedSessionReadState.Deleted ||
					current.readState === UnifiedSessionReadState.Unavailable ||
					response?.responseID !== event.responseID;

				if (!stale) {
					chatReportError('runtime.operation-facts.live-read.failed', error, {
						sessionID: event.sessionID,
						executionID: event.executionID,
						workItemID: event.workItemID,
						operationID: event.responseID,
					});
				}
			})
			.finally(() => {
				if (this.operationFactsRequests.get(key) === requestPromise) {
					this.operationFactsRequests.delete(key);
				}
			});

		this.operationFactsRequests.set(key, requestPromise);
	}

	private handleInvalidation(invalidation: UIWorkflowSessionInvalidation): void {
		if (this.disposed || (invalidation.sessionID !== undefined && invalidation.sessionID !== this.sessionID)) {
			return;
		}

		this.store.requestResync(invalidation.reason);
		if (invalidation.reason === 'listener-detached') {
			this.recoveryBlocked = true;
			this.reportError(new Error('The runtime event listener is detached. Reopen this conversation to reconnect.'));
			return;
		}

		if (invalidation.reason === 'listener-reattached') {
			this.recoveryBlocked = false;
		}
		this.recoverAutomatically();
	}

	private recoverAutomatically(): void {
		if (this.disposed || this.recoveryBlocked) {
			return;
		}
		void this.startRead(true).catch((error: unknown) => {
			this.reportError(error);
		});
	}

	private startRead(force: boolean): Promise<UnifiedSessionReadResult> {
		if (this.disposed) {
			return Promise.reject(new Error('The conversation runtime was disposed.'));
		}
		if (this.hydration) {
			countChatDebugEvent('runtimeSessionHydrationReadCoalesced');
			return this.hydration;
		}
		if (!force && this.lastRead) {
			return Promise.resolve(this.lastRead);
		}

		const request = this.readUntilCurrent()
			.catch((error: unknown) => {
				if (!this.disposed) {
					this.recoveryBlocked = true;
					this.store.failRead();
				}
				countChatDebugEvent('runtimeSessionReadFailures');
				countChatDebugEvent('runtimeSessionRecoveryFailures');
				chatReportError('runtime.read.failed', error, { sessionID: this.sessionID });
				throw error;
			})
			.finally(() => {
				if (this.hydration === request) {
					this.hydration = undefined;
				}
			});

		this.hydration = request;
		return request;
	}

	private async readUntilCurrent(): Promise<UnifiedSessionReadResult> {
		const seenRecoveryResults = new Set<string>();

		for (let attempt = 0; attempt < MAX_READS_PER_RECOVERY; attempt += 1) {
			if (this.disposed) {
				throw new Error('The conversation runtime was disposed.');
			}

			const before = this.store.getSnapshot();
			const recovery = before.hydrated || before.needsResync !== undefined || attempt > 0;
			const fence = this.store.beginRead();
			const signalsAtStart = this.initializationSignals;

			countChatDebugEvent('runtimeSessionHydrationReads');
			if (recovery) {
				countChatDebugEvent('runtimeSessionResyncReads');
			}
			chatTrace('runtime.read.requested', {
				sessionID: this.sessionID,
				recovery,
				attempt: attempt + 1,
				reason: before.needsResync,
			});

			const read = await workflowSessionAppAPI.getRuntimeSessionReadResult(this.sessionID);
			if (this.disposed) {
				return read;
			}

			// A deletion observed while awaiting this read is terminal.
			if (this.store.getSnapshot().readState === UnifiedSessionReadState.Deleted) {
				const deleted = { state: UnifiedSessionReadState.Deleted };
				this.lastRead = deleted;
				return deleted;
			}

			this.lastRead = read;
			this.store.applyReadResult(read, fence);
			const after = this.store.getSnapshot();

			if (after.needsResync) {
				const signature = JSON.stringify([
					read.snapshot?.eventStreamID,
					read.snapshot?.eventSequence,
					after.needsResync,
				]);
				if (seenRecoveryResults.has(signature)) {
					throw new Error(
						'Conversation recovery did not advance its event watermark. Reopen the conversation to retry.'
					);
				}
				seenRecoveryResults.add(signature);
				continue;
			}

			if (
				!read.snapshot &&
				read.state !== UnifiedSessionReadState.Deleted &&
				this.initializationSignals > signalsAtStart
			) {
				countChatDebugEvent('runtimeSessionInitializationsRetried');
				continue;
			}

			this.recoveryBlocked = false;
			return read;
		}

		throw new Error('Conversation recovery did not converge. Reopen the conversation to retry.');
	}

	private reportError(error: unknown): void {
		if (this.disposed) {
			return;
		}
		try {
			this.onError(error);
		} catch (listenerError) {
			chatReportError('runtime.connection.error-listener.failed', listenerError, {
				sessionID: this.sessionID,
			});
		}
	}
}
