import { countChatDebugEvent } from '@/lib/chat_debug_trace';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import type { SessionRuntimeReadResult } from '@/appsdk/sessions/session_runtime';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { SessionRuntimeEventKind } from '@/appsdk/sessions/base';
import { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';

/**
 * One attached listener and one coalesced hydration/recovery read.
 *
 * Attachment precedes hydration. Hidden tabs retain their listener until
 * disposal, so tab selection is not a reason for another Session read.
 */
export class SessionRuntimeConnection {
	public readonly store: SessionRuntimeStore;

	private readonly unsubscribeStore: () => void;
	private readonly unsubscribeEvents: () => void;
	private hydration: Promise<SessionRuntimeReadResult> | undefined;
	private lastRead: SessionRuntimeReadResult | undefined;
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
		this.unsubscribeEvents = workflowSessionAppAPI.observeRuntimeSession(sessionID, event => {
			if (this.disposed) {
				return;
			}
			this.store.receive(event);

			if (this.store.getSnapshot().needsResync) {
				void this.hydrate(true).catch(this.onError);
			} else if (
				!this.store.getSnapshot().hydrated &&
				this.lastRead &&
				(event.kind === SessionRuntimeEventKind.SessionCreated || event.kind === SessionRuntimeEventKind.SessionChanged)
			) {
				void this.hydrate().catch(this.onError);
			}
		});
		chatTrace('runtime.listener.attached', { sessionID });
	}

	public hydrate(recovery = false): Promise<SessionRuntimeReadResult> {
		if (this.disposed) {
			return Promise.reject(new Error('The conversation runtime was disposed.'));
		}
		if (this.hydration) {
			countChatDebugEvent('runtimeSessionHydrationReadCoalesced');
			return this.hydration;
		}
		if (!recovery && this.lastRead?.snapshot && this.store.getSnapshot().hydrated) {
			return Promise.resolve(this.lastRead);
		}

		countChatDebugEvent('runtimeSessionHydrationReads');
		if (recovery) {
			countChatDebugEvent('runtimeSessionResyncReads');
		}
		chatTrace('runtime.read.requested', { sessionID: this.sessionID, recovery });

		const request = workflowSessionAppAPI
			.getRuntimeSessionReadResult(this.sessionID)
			.then(read => {
				if (!this.disposed) {
					this.lastRead = read;
					this.store.applyReadResult(read);
				}
				return read;
			})
			.catch((error: unknown) => {
				chatReportError('runtime.read.failed', error, { sessionID: this.sessionID, recovery });
				throw error;
			})
			.finally(() => {
				if (this.hydration === request) {
					this.hydration = undefined;
				}
				// Buffered events can reveal a gap during the initial read.
				if (!this.disposed && !recovery && this.store.getSnapshot().needsResync) {
					queueMicrotask(() => {
						if (!this.disposed) {
							void this.hydrate(true).catch(this.onError);
						}
					});
				}
			});

		this.hydration = request;
		return request;
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		this.unsubscribeEvents();
		this.unsubscribeStore();
		this.store.dispose();
		chatTrace('runtime.listener.detached', { sessionID: this.sessionID });
	}
}
