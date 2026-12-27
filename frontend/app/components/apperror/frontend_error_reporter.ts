export interface FrontendErrorPayload {
	name: string;
	message: string;
	stack: string;
	phase: string;
	componentStack: string;
	href: string;
	userAgent: string;
	time: string;
	extraJson: string;
}

interface FrontendErrorLogger {
	error: (...args: unknown[]) => void;
}

interface ErrorExtra {
	phase?: string;
	componentStack?: string;
	[key: string]: unknown;
}

const TAB_STATE_KEY = 'app.workflowsession.tabs.v1';
const CRASH_WINDOW_MS = 60_000;
const RETIRED_LOCAL_DIAGNOSTIC_KEYS = ['flexigpt.frontend.lastError', 'flexigpt.frontend.errorLog'];
const RETIRED_SESSION_DIAGNOSTIC_KEYS = ['flexigpt.frontend.crashCount'];

let logger: FrontendErrorLogger | null = null;
let handlersInstalled = false;
let reporting = false;
let lastReportKey = '';
let lastReportAt = 0;
let crashWindowStartedAt: number | undefined;
let crashCount = 0;
let resetDialog: HTMLDialogElement | undefined;

export function setFrontendErrorLogger(nextLogger: FrontendErrorLogger | null) {
	logger = nextLogger;
}

function truncate(value: string, maxLength: number): string {
	return value.length <= maxLength ? value : `${value.slice(0, maxLength)}...[truncated]`;
}

function safeString(value: unknown): string {
	try {
		return String(value);
	} catch {
		return '[Unstringifiable value]';
	}
}

function safeJson(value: unknown, maxLength = 20_000): string {
	const seen = new WeakSet<object>();

	try {
		const json = JSON.stringify(value, (_key: string, current: unknown): unknown => {
			if (typeof current === 'bigint') {
				return current.toString();
			}
			if (typeof current === 'function') {
				return `[Function ${current.name || 'anonymous'}]`;
			}
			if (typeof current === 'object' && current !== null) {
				if (seen.has(current)) {
					return '[Circular]';
				}
				seen.add(current);
			}
			return current;
		});

		return truncate(json ?? safeString(value), maxLength);
	} catch {
		return truncate(safeString(value), maxLength);
	}
}

function normalizeFrontendError(error: unknown): { name: string; message: string; stack: string } {
	if (error instanceof Error) {
		return {
			name: error.name || 'Error',
			message: error.message || '[empty error message]',
			stack: error.stack || '',
		};
	}

	if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
		return {
			name: error.name || 'DOMException',
			message: error.message || '[empty DOMException message]',
			stack: '',
		};
	}

	if (typeof error === 'object' && error !== null) {
		const value = error as Record<string, unknown>;
		return {
			name: typeof value.name === 'string' ? value.name : 'NonErrorObject',
			message: typeof value.message === 'string' ? value.message : safeJson(error),
			stack: typeof value.stack === 'string' ? value.stack : '',
		};
	}

	return { name: typeof error, message: safeString(error), stack: '' };
}

function makePayload(error: unknown, extra: ErrorExtra): FrontendErrorPayload {
	const normalized = normalizeFrontendError(error);

	return {
		name: truncate(normalized.name, 512),
		message: truncate(normalized.message, 8_192),
		stack: truncate(normalized.stack, 64_000),
		phase: truncate(extra.phase || 'unknown', 512),
		componentStack: truncate(typeof extra.componentStack === 'string' ? extra.componentStack : '', 64_000),
		href: typeof window === 'undefined' ? '' : window.location.href,
		userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
		time: new Date().toISOString(),
		extraJson: safeJson(extra),
	};
}

function shouldSkipDuplicate(payload: FrontendErrorPayload): boolean {
	const now = Date.now();
	const key = `${payload.phase}:${payload.name}:${payload.message}:${payload.stack.slice(0, 500)}`;

	if (key === lastReportKey && now - lastReportAt < 2_000) {
		return true;
	}

	lastReportKey = key;
	lastReportAt = now;
	return false;
}

function removeRetiredDiagnosticStorage(): void {
	for (const key of RETIRED_LOCAL_DIAGNOSTIC_KEYS) {
		try {
			window.localStorage.removeItem(key);
		} catch {
			// Diagnostic cleanup must not interrupt startup.
		}
	}
	for (const key of RETIRED_SESSION_DIAGNOSTIC_KEYS) {
		try {
			window.sessionStorage.removeItem(key);
		} catch {
			// Diagnostic cleanup must not interrupt startup.
		}
	}
}

function formatPayloadForLog(payload: FrontendErrorPayload): string {
	const parts = [
		`[frontend-error] phase=${payload.phase} name=${payload.name} time=${payload.time}`,
		`href=${payload.href}`,
		`message=${payload.message}`,
	];

	if (payload.stack) {
		parts.push(`stack:\n${payload.stack}`);
	}
	if (payload.componentStack) {
		parts.push(`componentStack:\n${payload.componentStack}`);
	}
	if (payload.extraJson && payload.extraJson !== '{}') {
		parts.push(`extra=${payload.extraJson}`);
	}

	return parts.join('\n');
}

export function reportFrontendError(error: unknown, extra: ErrorExtra = {}) {
	if (reporting) {
		return;
	}

	reporting = true;
	try {
		const payload = makePayload(error, extra);
		if (shouldSkipDuplicate(payload)) {
			return;
		}

		const text = formatPayloadForLog(payload);
		console.error('Frontend error:', text);

		if (logger) {
			try {
				logger.error(text);
			} catch (loggerError) {
				console.error('Failed to write frontend error to backend logger:', loggerError);
			}
		}
	} finally {
		reporting = false;
	}
}

export function installGlobalFrontendErrorHandlers() {
	if (typeof window === 'undefined' || handlersInstalled) {
		return;
	}

	handlersInstalled = true;
	removeRetiredDiagnosticStorage();

	window.addEventListener(
		'error',
		event => {
			if (event instanceof ErrorEvent) {
				reportFrontendError(event.error ?? event.message, {
					phase: 'window.error',
					filename: event.filename,
					lineno: event.lineno,
					colno: event.colno,
				});
			} else {
				reportFrontendError('Unknown window error', { phase: 'window.error' });
			}
		},
		true
	);

	window.addEventListener('unhandledrejection', event => {
		reportFrontendError(event.reason, { phase: 'window.unhandledrejection' });
	});
}

export function recordFrontendCrash(_source: string): number {
	const now = Date.now();

	if (crashWindowStartedAt === undefined || now - crashWindowStartedAt >= CRASH_WINDOW_MS) {
		crashWindowStartedAt = now;
		crashCount = 0;
	}

	crashCount += 1;
	return crashCount;
}

export function reloadFrontend() {
	if (typeof window !== 'undefined') {
		window.location.reload();
	}
}

export function resetLocalFrontendStateAndReload() {
	if (typeof document === 'undefined' || resetDialog) {
		return;
	}

	const opener = document.activeElement;
	const dialog = document.createElement('dialog');
	const heading = document.createElement('h2');
	const message = document.createElement('p');
	const cancel = document.createElement('button');
	const confirm = document.createElement('button');

	dialog.setAttribute('aria-labelledby', 'frontend-reset-title');
	heading.id = 'frontend-reset-title';
	heading.textContent = 'Reset tab state?';
	message.textContent = 'This clears saved tab navigation and reloads the interface. Backend data is retained.';
	cancel.type = 'button';
	cancel.textContent = 'Cancel';
	confirm.type = 'button';
	confirm.textContent = 'Reset tabs and reload';
	confirm.style.marginLeft = '8px';

	const close = () => {
		dialog.close();
		dialog.remove();
		resetDialog = undefined;
		if (opener instanceof HTMLElement && opener.isConnected) {
			opener.focus();
		}
	};

	cancel.addEventListener('click', close);
	dialog.addEventListener('cancel', event => {
		event.preventDefault();
		close();
	});
	confirm.addEventListener('click', () => {
		try {
			window.localStorage.removeItem(TAB_STATE_KEY);
		} catch {
			// Reload remains available if browser storage is inaccessible.
		}
		removeRetiredDiagnosticStorage();
		close();
		reloadFrontend();
	});

	dialog.append(heading, message, cancel, confirm);
	(document.body ?? document.documentElement).append(dialog);
	resetDialog = dialog;
	dialog.showModal();
	cancel.focus();
}

export function renderFatalStartupScreen(error: unknown) {
	if (typeof document === 'undefined') {
		return;
	}

	reportFrontendError(error, { phase: 'startup.fatal_screen' });

	const normalized = normalizeFrontendError(error);
	const host = document.body ?? document.documentElement;
	const container = document.createElement('main');
	const panel = document.createElement('section');
	const title = document.createElement('h1');
	const message = document.createElement('p');
	const reload = document.createElement('button');
	const reset = document.createElement('button');

	container.style.minHeight = '100vh';
	container.style.display = 'flex';
	container.style.alignItems = 'center';
	container.style.justifyContent = 'center';
	container.style.padding = '24px';
	container.style.fontFamily = 'system-ui, sans-serif';
	panel.style.width = '100%';
	panel.style.maxWidth = '720px';

	title.textContent = 'FlexiGPT interface failed to start';
	message.textContent = normalized.message || 'An unexpected frontend startup error occurred.';
	reload.type = 'button';
	reload.textContent = 'Reload UI';
	reload.onclick = reloadFrontend;
	reset.type = 'button';
	reset.textContent = 'Reset tab state';
	reset.style.marginLeft = '8px';
	reset.onclick = resetLocalFrontendStateAndReload;

	panel.append(title, message, reload, reset);
	container.append(panel);
	host.replaceChildren(container);
}
