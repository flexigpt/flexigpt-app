import { Application, Browser, Window } from '@wailsio/runtime';

import type { IBackendAPI } from '@/apis/backend/backend_interface';
import { enumFromWails } from '@/apis/apiutils/transport';
import {
	ApplyUnifiedDiff,
	GetAppVersion,
	PickDirectory,
	PickFiles,
	Ping,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/backendapi';

import type { ApplyUnifiedDiffArgs, ApplyUnifiedDiffOut } from '@/components/markdown/diff/unified_diff';
import { ApplyUnifiedDiffDiagnosticLevel, ApplyUnifiedDiffStatus } from '@/components/markdown/diff/unified_diff';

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

	openURL(url: string): void {
		void Browser.OpenURL(url);
	}

	async applyUnifiedDiff(args: ApplyUnifiedDiffArgs): Promise<ApplyUnifiedDiffOut> {
		const resp = await ApplyUnifiedDiff(args as Parameters<typeof ApplyUnifiedDiff>[0]);
		return applyUnifiedDiffFromWails(resp, 'ApplyUnifiedDiff');
	}
}
