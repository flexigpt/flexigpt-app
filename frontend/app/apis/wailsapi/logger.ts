import { sprintf } from 'sprintf-js';

import {
	Debug as FrontendLogDebug,
	Error as FrontendLogError,
	Info as FrontendLogInfo,
	Warn as FrontendLogWarn,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/logservice';

import type { ILogger } from '@/appsdk/logs/log_app_interface';

function stringifyLogArg(arg: unknown): string {
	if (typeof arg === 'string') {
		return arg;
	}

	if (arg instanceof Error) {
		return arg.stack || `${arg.name}: ${arg.message}`;
	}

	try {
		const serialized = JSON.stringify(arg);
		return serialized ?? String(arg);
	} catch {
		return String(arg);
	}
}
function formatMessage(args: unknown[]): string {
	if (args.length === 0) {
		return '';
	}

	if (args.length > 0 && typeof args[0] === 'string') {
		if (args.length === 1) {
			return args[0];
		}

		try {
			return sprintf(args[0], ...args.slice(1));
		} catch (error: unknown) {
			console.error(`Error formatting message: ${JSON.stringify(error, null, 2)}`);
			return args.map(a => stringifyLogArg(a)).join(' ');
		}
	}
	return args.map(a => stringifyLogArg(a)).join(' ');
}

function submitFrontendLog(operation: string, request: PromiseLike<void>): void {
	void Promise.resolve(request).catch((error: unknown) => {
		console.error(`Failed to write frontend ${operation} log`, error);
	});
}

function writeFrontendLog(level: 'debug' | 'error' | 'info' | 'warn', args: unknown[]): void {
	const message = formatMessage(args);

	if (!message) {
		return;
	}

	switch (level) {
		case 'debug':
			submitFrontendLog('debug', FrontendLogDebug(message));
			return;
		case 'error':
			// oxlint-disable-next-line unicorn/throw-new-error
			submitFrontendLog('error', FrontendLogError(message));
			return;
		case 'warn':
			submitFrontendLog('warn', FrontendLogWarn(message));
			return;
		case 'info':
			submitFrontendLog('info', FrontendLogInfo(message));
	}
}

export class WailsLogger implements ILogger {
	log(...args: unknown[]): void {
		writeFrontendLog('info', args);
	}

	error(...args: unknown[]): void {
		writeFrontendLog('error', args);
	}

	info(...args: unknown[]): void {
		writeFrontendLog('info', args);
	}

	debug(...args: unknown[]): void {
		writeFrontendLog('debug', args);
	}

	warn(...args: unknown[]): void {
		writeFrontendLog('warn', args);
	}
}
