// oxlint-disable max-classes-per-file
import { Application, Browser, Window } from '@wailsio/runtime';
import { sprintf } from 'sprintf-js';

import type { IBackendAPI } from '@/apis/backend_interface';
import {
	attachmentFromWails,
	directoryAttachmentsResultFromWails,
	pathAttachmentsResultFromWails,
} from '@/apis/wailsapi/attachment_projection';
import { enumFromWails, fromWails, toWails } from '@/apis/wailsapi/transport';
import {
	ApplyUnifiedDiff,
	GetAppVersion,
	GetPathsAsAttachments,
	OpenDirectoryAsAttachments,
	OpenMultipleFilesAsAttachments,
	OpenURLAsAttachment,
	PickDirectory,
	PickFiles,
	Ping,
	SaveFile,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/app';
import {
	Debug as FrontendLogDebug,
	Error as FrontendLogError,
	Info as FrontendLogInfo,
	Warn as FrontendLogWarn,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/logservice';

import type { ApplyUnifiedDiffArgs, ApplyUnifiedDiffOut } from '@/components/markdown/diff/unified_diff';
import { ApplyUnifiedDiffDiagnosticLevel, ApplyUnifiedDiffStatus } from '@/components/markdown/diff/unified_diff';

import type {
	Attachment,
	DirectoryAttachmentsResult,
	FileFilter,
	PathAttachmentsResult,
} from '@/appsdk/contexts/attachment';
import type { ILogger } from '@/appsdk/interface';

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

function applyUnifiedDiffDiagnosticsFromWails(value: unknown, operation: string): void {
	if (!Array.isArray(value)) {
		return;
	}

	value.forEach((diagnostic, index) => {
		const record = diagnostic as Record<string, unknown>;
		record.level = enumFromWails(record.level, ApplyUnifiedDiffDiagnosticLevel, `${operation}[${index}].level`);
	});
}

function applyUnifiedDiffFileFromWails(value: unknown, operation: string): void {
	const file = value as Record<string, unknown>;
	file.status = enumFromWails(file.status, ApplyUnifiedDiffStatus, `${operation}.status`);
	applyUnifiedDiffDiagnosticsFromWails(file.diagnostics, `${operation}.diagnostics`);
}

function applyUnifiedDiffFromWails(value: unknown, operation: string): ApplyUnifiedDiffOut {
	const output = value as Record<string, unknown>;

	output.status = enumFromWails(output.status, ApplyUnifiedDiffStatus, `${operation}.status`);

	applyUnifiedDiffDiagnosticsFromWails(output.diagnostics, `${operation}.diagnostics`);

	if (Array.isArray(output.files)) {
		output.files.forEach((file, index) => {
			applyUnifiedDiffFileFromWails(file, `${operation}.files[${index}]`);
		});
	}

	return value as ApplyUnifiedDiffOut;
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

export class WailsBackendAPI implements IBackendAPI {
	appQuit(): void {
		void Application.Quit();
	}

	appWindowMinimise(): void {
		void Window.Minimise();
	}

	appWindowToggleMaximise(): void {
		void Window.ToggleMaximise();
	}

	async isAppWindowMaximised(): Promise<boolean> {
		return await Window.IsMaximised();
	}

	async getAppVersion(): Promise<string> {
		return await GetAppVersion();
	}

	async ping(): Promise<string> {
		return await Ping();
	}

	async pickDirectoryPath(): Promise<string | undefined> {
		return (await PickDirectory()) || undefined;
	}

	async pickFilePaths(allowMultiple: boolean): Promise<string[]> {
		return (await PickFiles(allowMultiple)) ?? [];
	}

	// Implement the log method
	log(level: string, ...args: unknown[]): void {
		switch (level.toLowerCase()) {
			case 'debug':
				writeFrontendLog('debug', args);
				return;
			case 'error':
				writeFrontendLog('error', args);
				return;
			case 'warn':
			case 'warning':
				writeFrontendLog('warn', args);
				return;
			default:
				writeFrontendLog('info', args);
		}
	}

	openURL(url: string): void {
		void Browser.OpenURL(url);
	}

	async openURLAsAttachment(rawURL: string): Promise<Attachment | undefined> {
		const attachment = await OpenURLAsAttachment(rawURL);
		if (attachment === null || attachment === undefined) {
			return undefined;
		}

		return attachmentFromWails(attachment, 'OpenURLAsAttachment');
	}

	async saveFile(defaultFilename: string, contentBase64: string, additionalFilters?: Array<FileFilter>): Promise<void> {
		await SaveFile(defaultFilename, contentBase64, toWails<Parameters<typeof SaveFile>[2]>(additionalFilters ?? null));
	}

	async openMultipleFilesAsAttachments(
		allowMultiple: boolean,
		additionalFilters?: Array<FileFilter>
	): Promise<Attachment[]> {
		const attachments = await OpenMultipleFilesAsAttachments(
			allowMultiple,
			toWails<Parameters<typeof OpenMultipleFilesAsAttachments>[1]>(additionalFilters ?? null)
		);
		const result = fromWails<Attachment[]>(attachments ?? []);
		result.forEach((attachment, index) => attachmentFromWails(attachment, `OpenMultipleFilesAsAttachments[${index}]`));
		return result;
	}

	async openDirectoryAsAttachments(maxFiles: number): Promise<DirectoryAttachmentsResult> {
		return directoryAttachmentsResultFromWails(
			await OpenDirectoryAsAttachments(maxFiles),
			'OpenDirectoryAsAttachments'
		);
	}

	async getPathsAsAttachments(paths: string[], maxFilesPerDir: number): Promise<PathAttachmentsResult> {
		return pathAttachmentsResultFromWails(await GetPathsAsAttachments(paths, maxFilesPerDir), 'GetPathsAsAttachments');
	}

	async applyUnifiedDiff(args: ApplyUnifiedDiffArgs): Promise<ApplyUnifiedDiffOut> {
		const resp = await ApplyUnifiedDiff(args as Parameters<typeof ApplyUnifiedDiff>[0]);
		return applyUnifiedDiffFromWails(resp, 'ApplyUnifiedDiff');
	}
}
