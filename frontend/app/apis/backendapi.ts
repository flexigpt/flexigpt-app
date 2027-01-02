import type { ToolOutputUnion } from '@/appsdk/tools/spec/tool_output';

import type { FetchURLArgs } from '@/appsdk/host/spec/fetch_url';
import type { ReadFileArgs } from '@/appsdk/host/spec/read_file';

import * as backendBridge from '@/apis/backend/backend';

export interface IBackendAPI {
	appQuit: () => void;
	appWindowMinimise: () => void;
	appWindowToggleMaximise: () => void;
	isAppWindowMaximised: () => Promise<boolean>;

	getAppVersion: () => Promise<string>;
	ping: () => Promise<string>;

	/**
	 * Reads a local file and returns text, image, or file tool outputs.
	 */
	readFile: (args: ReadFileArgs) => Promise<ToolOutputUnion[]>;

	/**
	 * Fetches an HTTP or HTTPS URL and returns text, image, or file tool
	 * outputs.
	 */
	fetchURL: (args: FetchURLArgs) => Promise<ToolOutputUnion[]>;
}

export const backendAPI: IBackendAPI = {
	appQuit: backendBridge.appQuit,
	appWindowMinimise: backendBridge.appWindowMinimise,
	appWindowToggleMaximise: backendBridge.appWindowToggleMaximise,
	isAppWindowMaximised: backendBridge.isAppWindowMaximised,
	getAppVersion: backendBridge.getAppVersion,
	ping: backendBridge.ping,
	readFile: backendBridge.readFile,
	fetchURL: backendBridge.fetchURL,
};
