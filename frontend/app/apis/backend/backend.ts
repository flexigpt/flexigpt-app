import { Application, Window } from '@wailsio/runtime';

import type { ToolOutputUnion } from '@/appsdk/tools/spec/tool_output';

import type { FetchURLArgs } from '@/appsdk/host/spec/fetch_url';
import type { ReadFileArgs } from '@/appsdk/host/spec/read_file';

import { toolOutputUnionListFromWails } from '@/apis/apiutils/tool_output_projection';
import { toWails } from '@/apis/apiutils/transport';
import {
	FetchURL,
	GetAppVersion,
	Ping,
	ReadFile,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/backendapi';

export function appQuit(): void {
	void Application.Quit();
}

export function appWindowMinimise(): void {
	void Window.Minimise();
}

export function appWindowToggleMaximise(): void {
	void Window.ToggleMaximise();
}

export async function isAppWindowMaximised(): Promise<boolean> {
	return await Window.IsMaximised();
}

export async function getAppVersion(): Promise<string> {
	return await GetAppVersion();
}

export async function ping(): Promise<string> {
	return await Ping();
}

/**
 * Reads a local file through the backend tool endpoint.
 *
 * The bridge forwards `encoding` unchanged. It does not insert defaults or
 * convert the backend string field through a frontend enum.
 */
export async function readFile(args: ReadFileArgs): Promise<ToolOutputUnion[]> {
	const response = await ReadFile(toWails<Parameters<typeof ReadFile>[0]>(args));
	return toolOutputUnionListFromWails(response, 'ReadFile');
}

/**
 * Fetches an HTTP or HTTPS URL through the backend tool endpoint.
 *
 * The bridge forwards `encoding` unchanged. The backend owns mode validation
 * and applies its defaults when fields are omitted.
 */
export async function fetchURL(args: FetchURLArgs): Promise<ToolOutputUnion[]> {
	const response = await FetchURL(toWails<Parameters<typeof FetchURL>[0]>(args));
	return toolOutputUnionListFromWails(response, 'FetchURL');
}
