import { Browser } from '@wailsio/runtime';

import type { ToolOutputUnion } from '@/appsdk/tools/spec/tool_output';

import type { FetchURLArgs } from '@/appsdk/host/spec/fetch_url';
import type { IHostAppAPI } from '@/appsdk/host/spec/host_app_interface';
import type { ReadFileArgs } from '@/appsdk/host/spec/read_file';
import type { ShellCommandArgs, ShellCommandOut } from '@/appsdk/host/spec/shell_command';
import type { ApplyUnifiedDiffArgs, ApplyUnifiedDiffOut } from '@/appsdk/host/spec/unified_diff';
import type { AppOpenURLResult } from '@/appsdk/host/spec/url';
import { ShellName } from '@/appsdk/host/spec/shell_command';
import { ApplyUnifiedDiffDiagnosticLevel, ApplyUnifiedDiffStatus } from '@/appsdk/host/spec/unified_diff';
import { AppOpenURLState } from '@/appsdk/host/spec/url';

import { enumFromWails, enumToWails, toWails } from '@/apis/apiutils/transport';
import { fetchURL as fetchURLFromBackend, readFile as readFileFromBackend } from '@/apis/backend/backend';
import {
	ApplyUnifiedDiff,
	PickDirectory,
	PickFiles,
	ShellCommand,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/backendapi';

function errorMessage(error: unknown): string {
	return error instanceof Error && error.message.trim() ? error.message : String(error);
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

function shellCommandExecResultFromWails(value: unknown, operation: string): void {
	const res = value as Record<string, unknown>;
	res.shell = enumFromWails(res.shell, ShellName, `${operation}.shell`);
}

function shellCommandFromWails(value: unknown, operation: string): ShellCommandOut {
	const output = value as Record<string, unknown>;

	if (Array.isArray(output.results)) {
		output.results.forEach((res, index) => {
			shellCommandExecResultFromWails(res, `${operation}.results[${index}]`);
		});
	}

	return value as ShellCommandOut;
}

function shellCommandToWails(args: ShellCommandArgs): Parameters<typeof ShellCommand>[0] {
	const request = {
		...args,
	};

	if (request.shell !== undefined) {
		request.shell = enumToWails(request.shell, ShellName, 'ShellCommand.shell');
	}

	return toWails<Parameters<typeof ShellCommand>[0]>(request);
}

export class HostAppAPI implements IHostAppAPI {
	async openExternalURL(url: string): Promise<AppOpenURLResult> {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			return {
				state: AppOpenURLState.Denied,
				message: 'The URL is invalid.',
			};
		}

		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return {
				state: AppOpenURLState.Denied,
				message: 'Only HTTP and HTTPS links can be opened.',
			};
		}

		try {
			void Browser.OpenURL(parsed.toString());
			return { state: AppOpenURLState.Opened };
		} catch (error) {
			return {
				state: AppOpenURLState.Denied,
				message: errorMessage(error),
			};
		}
	}

	async pickDirectoryPath(): Promise<string | undefined> {
		return (await PickDirectory()) || undefined;
	}

	async pickFilePaths(allowMultiple: boolean): Promise<string[]> {
		return (await PickFiles(allowMultiple)) ?? [];
	}

	async readFile(args: ReadFileArgs): Promise<ToolOutputUnion[]> {
		return await readFileFromBackend(args);
	}

	async fetchURL(args: FetchURLArgs): Promise<ToolOutputUnion[]> {
		return await fetchURLFromBackend(args);
	}

	async applyUnifiedDiff(args: ApplyUnifiedDiffArgs): Promise<ApplyUnifiedDiffOut> {
		const resp = await ApplyUnifiedDiff(args as Parameters<typeof ApplyUnifiedDiff>[0]);
		return applyUnifiedDiffFromWails(resp, 'ApplyUnifiedDiff');
	}

	async shellCommand(args: ShellCommandArgs): Promise<ShellCommandOut> {
		const resp = await ShellCommand(shellCommandToWails(args));
		return shellCommandFromWails(resp, 'ShellCommand');
	}
}
