import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/spec/ui_workflow';
import type {
	SessionRuntimeEvent,
	UnifiedSessionReadResult,
	WorkflowResponseOperationFactsRequest,
} from '@/appsdk/sessions/spec/workflow';
import { SessionRuntimeEventKind, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import { workflowResponseOperationFactsKey } from '@/appsdk/sessions/spec/workflow';
import { sessionRuntimeDiagnostics } from '@/appsdk/sessions/lib/session_runtime_diagnostics';
import { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';

const MAX_READS_PER_RECOVERY = 8;
const MAX_DEFERRED_OPERATION_FACTS = 256;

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
	private recovery: Promise<void> | undefined;
	private lastRead: UnifiedSessionReadResult | undefined;
	private initializationSignals = 0;
	private recoveryBlocked = false;
	private readonly operationFactsRequests = new Map<string, Promise<void>>();
	private readonly deferredOperationFactsEvents = new Map<string, SessionRuntimeEvent>();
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
						const accepted =
							previousEventSequence < event.eventSequence &&
							current.eventStreamID === event.eventStreamID &&
							current.eventSequence === event.eventSequence &&
							!current.needsResync;

						if (accepted) {
							this.loadCompletedResponseOperationFacts(event);
						} else {
							this.deferCompletedResponseOperationFacts(event);
						}
					} catch (error) {
						sessionRuntimeDiagnostics.reportError('runtime.reducer.failed', error, {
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
		this.deferredOperationFactsEvents.clear();
	}

	private responseOperationFactsRequestFromCompletion(
		event: SessionRuntimeEvent
	): WorkflowResponseOperationFactsRequest | undefined {
		if (
			event.kind !== SessionRuntimeEventKind.ResponseCompleted ||
			!event.executionID ||
			!event.workItemID ||
			!event.responseID
		) {
			return undefined;
		}

		return {
			target: {
				sessionID: event.sessionID,
				executionID: event.executionID,
				workItemID: event.workItemID,
			},
			operationID: event.responseID,
		};
	}

	private deferCompletedResponseOperationFacts(event: SessionRuntimeEvent): void {
		const request = this.responseOperationFactsRequestFromCompletion(event);
		if (!request || this.disposed) {
			return;
		}

		const current = this.store.getSnapshot();
		if (
			current.readState === UnifiedSessionReadState.Deleted ||
			current.readState === UnifiedSessionReadState.Unavailable
		) {
			return;
		}

		if (
			current.hydrated &&
			!current.needsResync &&
			current.eventStreamID === event.eventStreamID &&
			current.eventSequence >= event.eventSequence
		) {
			// This was a duplicate event. The accepted event either already
			// requested facts or the snapshot already represents later state.
			return;
		}

		const key = workflowResponseOperationFactsKey(request.target, request.operationID);
		this.deferredOperationFactsEvents.delete(key);
		this.deferredOperationFactsEvents.set(key, event);

		while (this.deferredOperationFactsEvents.size > MAX_DEFERRED_OPERATION_FACTS) {
			const oldest = this.deferredOperationFactsEvents.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			this.deferredOperationFactsEvents.delete(oldest);
		}
	}

	private flushDeferredOperationFacts(): void {
		const current = this.store.getSnapshot();

		if (
			current.readState === UnifiedSessionReadState.Deleted ||
			current.readState === UnifiedSessionReadState.Unavailable
		) {
			this.deferredOperationFactsEvents.clear();
			return;
		}
		if (!current.hydrated || current.needsResync) {
			return;
		}

		for (const [key, event] of this.deferredOperationFactsEvents) {
			if (event.eventStreamID !== current.eventStreamID) {
				this.deferredOperationFactsEvents.delete(key);
				continue;
			}
			if (event.eventSequence > current.eventSequence) {
				continue;
			}

			this.deferredOperationFactsEvents.delete(key);
			this.loadCompletedResponseOperationFacts(event);
		}
	}

	private loadCompletedResponseOperationFacts(event: SessionRuntimeEvent): void {
		const request = this.responseOperationFactsRequestFromCompletion(event);
		if (!request || this.disposed || !this.store.getSnapshot().hydrated) {
			return;
		}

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
				const response = this.store.getResponse(request.target.executionID, request.target.workItemID);
				const stale =
					this.disposed ||
					current.readState === UnifiedSessionReadState.Deleted ||
					current.readState === UnifiedSessionReadState.Unavailable ||
					response?.responseID !== request.operationID;

				if (!stale) {
					sessionRuntimeDiagnostics.reportError('runtime.operation-facts.live-read.failed', error, {
						sessionID: request.target.sessionID,
						executionID: request.target.executionID,
						workItemID: request.target.workItemID,
						operationID: request.operationID,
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
			return;
		}

		if (invalidation.reason === 'listener-reattached') {
			this.recoveryBlocked = false;
		}
		this.recoverAutomatically();
	}

	private async replayPendingEvents(): Promise<boolean> {
		const before = this.store.getSnapshot();
		if (
			this.disposed ||
			!before.hydrated ||
			!before.needsResync ||
			!before.eventStreamID ||
			before.readState === UnifiedSessionReadState.Deleted
		) {
			return false;
		}

		const replay = await workflowSessionAppAPI.getRuntimeEventsSince(
			this.sessionID,
			before.eventStreamID,
			before.eventSequence
		);
		if (this.disposed || this.store.getSnapshot().readState === UnifiedSessionReadState.Deleted) {
			return true;
		}
		if (!replay.available) {
			return false;
		}

		const current = this.store.getSnapshot();
		if (
			current.eventStreamID !== before.eventStreamID ||
			current.eventSequence !== before.eventSequence ||
			!current.needsResync
		) {
			return !current.needsResync;
		}

		if (!this.store.applyRuntimeEventReplay(replay)) {
			return false;
		}

		for (const event of replay.events ?? []) {
			this.loadCompletedResponseOperationFacts(event);
		}
		this.flushDeferredOperationFacts();
		this.recoveryBlocked = false;
		sessionRuntimeDiagnostics.count('runtimeSessionReplayRecoveries');
		return true;
	}

	private recoverFromEventsOrSnapshot(): Promise<void> {
		if (this.recovery) {
			return this.recovery;
		}

		const recovery = (async () => {
			let replayed = false;
			try {
				replayed = await this.replayPendingEvents();
			} catch (error) {
				sessionRuntimeDiagnostics.reportError('runtime.event-replay.failed', error, { sessionID: this.sessionID });
			}

			if (!replayed) {
				sessionRuntimeDiagnostics.count('runtimeSessionReplayFallbackReads');
				await this.startRead(true);
			}
		})().finally(() => {
			if (this.recovery === recovery) {
				this.recovery = undefined;
			}
		});

		this.recovery = recovery;
		return recovery;
	}

	private recoverAutomatically(): void {
		if (this.disposed || this.recoveryBlocked) {
			return;
		}
		void this.recoverFromEventsOrSnapshot().catch((error: unknown) => {
			this.reportError(error);
		});
	}

	private startRead(force: boolean): Promise<UnifiedSessionReadResult> {
		if (this.disposed) {
			return Promise.reject(new Error('The conversation runtime was disposed.'));
		}
		if (this.hydration) {
			sessionRuntimeDiagnostics.count('runtimeSessionHydrationReadCoalesced');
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
				sessionRuntimeDiagnostics.count('runtimeSessionReadFailures');
				sessionRuntimeDiagnostics.count('runtimeSessionRecoveryFailures');
				sessionRuntimeDiagnostics.reportError('runtime.read.failed', error, { sessionID: this.sessionID });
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

			sessionRuntimeDiagnostics.count('runtimeSessionHydrationReads');
			if (recovery) {
				sessionRuntimeDiagnostics.count('runtimeSessionResyncReads');
			}
			sessionRuntimeDiagnostics.trace('runtime.read.requested', {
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
				sessionRuntimeDiagnostics.count('runtimeSessionInitializationsRetried');
				continue;
			}

			this.recoveryBlocked = false;
			this.flushDeferredOperationFacts();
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
			sessionRuntimeDiagnostics.reportError('runtime.connection.error-listener.failed', listenerError, {
				sessionID: this.sessionID,
			});
		}
	}
}
