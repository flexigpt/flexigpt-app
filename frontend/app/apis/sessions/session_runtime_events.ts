import { Events } from '@wailsio/runtime';

import { countChatDebugEvent } from '@/lib/chat_debug_trace';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import { workflowSessionRuntimeEventFromWails } from '@/apis/sessions/workflowsession_projection';

import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/ui_workflow';
import type { SessionRuntimeEvent } from '@/appsdk/sessions/workflow';

const EVENT_NAME = 'workflow-session:event';

interface Subscription {
	listener: (event: SessionRuntimeEvent) => void;
	onInvalidated?: (invalidation: UIWorkflowSessionInvalidation) => void;
}

const subscriptions = new Set<Subscription>();
let unsubscribeBridge: (() => void) | undefined;
let pageShowAttached = false;

function payload(raw: unknown): unknown {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		return raw;
	}

	const envelope = raw as Record<string, unknown>;
	return envelope.name === EVENT_NAME && Object.hasOwn(envelope, 'data') ? envelope.data : raw;
}

function sessionIdentity(raw: unknown): string | undefined {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		return undefined;
	}

	const value = (raw as Record<string, unknown>).sessionID;
	return typeof value === 'string' && value.trim() ? value : undefined;
}

function invalidate(invalidation: UIWorkflowSessionInvalidation): void {
	chatTrace('runtime.bridge.invalidated', {
		sessionID: invalidation.sessionID,
		reason: invalidation.reason,
	});

	for (const subscription of subscriptions) {
		try {
			subscription.onInvalidated?.(invalidation);
		} catch (error) {
			countChatDebugEvent('runtimeSessionListenerFailures');
			chatReportError('runtime.bridge.invalidation-listener.failed', error, {
				sessionID: invalidation.sessionID,
				reason: invalidation.reason,
			});
		}
	}
}

function dispatch(raw: unknown): void {
	const value = payload(raw);
	let event: SessionRuntimeEvent;

	try {
		event = workflowSessionRuntimeEventFromWails(value, EVENT_NAME);
	} catch (error) {
		countChatDebugEvent('runtimeSessionInvalidEvents');
		chatReportError('runtime.bridge.projection.failed', error, {
			sessionID: sessionIdentity(value),
		});
		invalidate({ sessionID: sessionIdentity(value), reason: 'invalid-event' });
		return;
	}

	for (const subscription of subscriptions) {
		if (!subscriptions.has(subscription)) {
			continue;
		}

		try {
			subscription.listener(event);
		} catch (error) {
			countChatDebugEvent('runtimeSessionListenerFailures');
			chatReportError('runtime.bridge.listener.failed', error, {
				sessionID: event.sessionID,
				kind: event.kind,
				eventSequence: event.eventSequence,
			});

			try {
				subscription.onInvalidated?.({
					sessionID: event.sessionID,
					reason: 'listener-failure',
				});
			} catch (invalidationError) {
				chatReportError('runtime.bridge.listener-invalidation.failed', invalidationError, {
					sessionID: event.sessionID,
				});
			}
		}
	}
}

function detachBridge(): void {
	const unsubscribe = unsubscribeBridge;
	unsubscribeBridge = undefined;

	if (unsubscribe) {
		try {
			unsubscribe();
		} catch (error) {
			chatReportError('runtime.bridge.detach.failed', error);
		}
		countChatDebugEvent('runtimeSessionBridgeDetaches');
		chatTrace('runtime.bridge.detached', { listenerCount: subscriptions.size });
	}
}

function attachBridge(): void {
	if (unsubscribeBridge || subscriptions.size === 0) {
		return;
	}

	unsubscribeBridge = Events.On(EVENT_NAME, dispatch);
	countChatDebugEvent('runtimeSessionBridgeAttaches');
	chatTrace('runtime.bridge.attached', { listenerCount: subscriptions.size });
}

function onPageShow(event: PageTransitionEvent): void {
	if (!event.persisted || subscriptions.size === 0) {
		return;
	}

	// A restored document can have missed delivery while suspended. This is
	// not a normal focus refresh. Attachment precedes invalidation and reads.
	detachBridge();

	try {
		attachBridge();
		countChatDebugEvent('runtimeSessionBridgeReattachments');
		invalidate({ reason: 'listener-reattached' });
	} catch (error) {
		chatReportError('runtime.bridge.reattach.failed', error);
		invalidate({ reason: 'listener-detached' });
	}
}

export function subscribeSessionRuntimeEvents(
	listener: (event: SessionRuntimeEvent) => void,
	onInvalidated?: (invalidation: UIWorkflowSessionInvalidation) => void
): () => void {
	const subscription: Subscription = { listener, onInvalidated };
	subscriptions.add(subscription);

	try {
		attachBridge();

		if (!pageShowAttached && typeof window !== 'undefined') {
			window.addEventListener('pageshow', onPageShow);
			pageShowAttached = true;
		}
	} catch (error) {
		subscriptions.delete(subscription);
		throw error;
	}

	let stopped = false;

	return () => {
		if (stopped) {
			return;
		}

		stopped = true;
		subscriptions.delete(subscription);

		if (subscriptions.size === 0) {
			detachBridge();

			if (pageShowAttached && typeof window !== 'undefined') {
				window.removeEventListener('pageshow', onPageShow);
				pageShowAttached = false;
			}
		}
	};
}
