import { Events } from '@wailsio/runtime';

import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/spec/ui_workflow';
import type { SessionRuntimeEvent } from '@/appsdk/sessions/spec/workflow';

import { apiDiagnostics } from '@/apis/api_diagnostics';
import { workflowSessionRuntimeEventFromWails } from '@/apis/sessions/workflowsession_projection';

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
	for (const subscription of subscriptions) {
		try {
			subscription.onInvalidated?.(invalidation);
		} catch (error) {
			apiDiagnostics.count('runtimeSessionListenerFailures');
			apiDiagnostics.reportError('runtime.bridge.invalidation-listener.failed', error, {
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
		apiDiagnostics.count('runtimeSessionInvalidEvents');
		apiDiagnostics.reportError('runtime.bridge.projection.failed', error, {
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
			apiDiagnostics.count('runtimeSessionListenerFailures');
			apiDiagnostics.reportError('runtime.bridge.listener.failed', error, {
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
				apiDiagnostics.reportError('runtime.bridge.listener-invalidation.failed', invalidationError, {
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
			apiDiagnostics.reportError('runtime.bridge.detach.failed', error);
		}
		apiDiagnostics.count('runtimeSessionBridgeDetaches');
	}
}

function attachBridge(): void {
	if (unsubscribeBridge || subscriptions.size === 0) {
		return;
	}

	unsubscribeBridge = Events.On(EVENT_NAME, dispatch);
	apiDiagnostics.count('runtimeSessionBridgeAttaches');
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
		apiDiagnostics.count('runtimeSessionBridgeReattachments');
		invalidate({ reason: 'listener-reattached' });
	} catch (error) {
		apiDiagnostics.reportError('runtime.bridge.reattach.failed', error);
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
