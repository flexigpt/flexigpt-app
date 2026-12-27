import type { ILogger } from '@/appsdk/logs/spec/log_app_interface';

import { recordChatDebugEvent } from '@/lib/chat_debug_trace';

/*
 * Toggle these two local constants manually when chat tracing is needed.
 *
 * Frontend trace writes to the browser console.
 * Error reports always write to the browser console.
 *
 */
const CHAT_TRACE_FRONTEND_ENABLED = false;
const CHAT_TRACE_BACKEND_LOG_ENABLED = false;

export type ChatTraceFields = Record<string, unknown>;

let backendLogger: ILogger | undefined;

export function setChatTraceBackendLogger(logger: ILogger | undefined): void {
	backendLogger = logger;
}

function traceErrorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}

	if (typeof error === 'string') {
		return error;
	}

	try {
		return JSON.stringify(error);
	} catch {
		return 'Unknown error';
	}
}

function tracePayload(event: string, fields: ChatTraceFields): ChatTraceFields {
	return {
		scope: 'chat',
		event,
		at: new Date().toISOString(),
		...fields,
	};
}

/**
 * Report an error even when verbose chat tracing is disabled.
 *
 * Keep the original error as a console argument so browser developer tools
 * retain the stack and any inspectable provider or transport details.
 */
export function chatReportError(event: string, error: unknown, fields: ChatTraceFields = {}): void {
	const payload = tracePayload(event, {
		...fields,
		error: traceErrorMessage(error),
	});

	recordChatDebugEvent(event, {
		...fields,
		errorType: error instanceof Error ? error.name : typeof error,
	});
	console.error('### chat error', payload, error, error instanceof Error ? error.stack : '');

	if (CHAT_TRACE_BACKEND_LOG_ENABLED) {
		backendLogger?.error('### chat error', payload);
	}
}

/*
 * Do not pass message text, attachment content, prompts, credentials, API
 * keys, or full request configuration to this helper. Trace only identities,
 * counts, state transitions, and error messages.
 */
export function chatTrace(event: string, fields: ChatTraceFields = {}): void {
	recordChatDebugEvent(event, fields);
	if (!CHAT_TRACE_FRONTEND_ENABLED && !CHAT_TRACE_BACKEND_LOG_ENABLED) {
		return;
	}
	const payload = tracePayload(event, fields);

	if (CHAT_TRACE_FRONTEND_ENABLED) {
		console.log('### chat trace', payload);
	}

	if (CHAT_TRACE_BACKEND_LOG_ENABLED) {
		backendLogger?.debug('### chat trace', payload);
	}
}
