import type { ILogger } from '@/appsdk/logs/log_app_interface';

/*
 * Toggle these two local constants manually when chat tracing is needed.
 *
 * Frontend trace writes to the browser console.
 * Backend trace writes through the Wails logger configured by baseapi.ts.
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

/*
 * Do not pass message text, attachment content, prompts, credentials, API
 * keys, or full request configuration to this helper. Trace only identities,
 * counts, state transitions, and error messages.
 */
export function chatTrace(event: string, fields: ChatTraceFields = {}): void {
	const payload = tracePayload(event, fields);

	if (CHAT_TRACE_FRONTEND_ENABLED) {
		console.log('### chat trace', payload);
	}

	if (CHAT_TRACE_BACKEND_LOG_ENABLED) {
		backendLogger?.debug('### chat trace', payload);
	}
}

export function chatTraceError(event: string, error: unknown, fields: ChatTraceFields = {}): void {
	const payload = tracePayload(event, {
		...fields,
		error: traceErrorMessage(error),
	});

	if (CHAT_TRACE_FRONTEND_ENABLED) {
		console.log('### chat trace error', payload);
	}

	if (CHAT_TRACE_BACKEND_LOG_ENABLED) {
		backendLogger?.error('### chat trace error', payload);
	}
}
