import type { ToolOutputUnion } from '@/appsdk/tools/spec/tool_output';

import type { FetchURLArgs } from '@/appsdk/host/spec/fetch_url';
import type { ReadFileArgs } from '@/appsdk/host/spec/read_file';
import type { ShellCommandArgs, ShellCommandOut } from '@/appsdk/host/spec/shell_command';
import type { ApplyUnifiedDiffArgs, ApplyUnifiedDiffOut } from '@/appsdk/host/spec/unified_diff';
import type { AppOpenURLResult } from '@/appsdk/host/spec/url';

/**
 * Minimal host boundary needed by the current consumer paths.
 *
 */
export interface IHostAppAPI {
	/** Validates the URL and applies host policy before opening it. */
	openExternalURL(url: string): Promise<AppOpenURLResult>;

	pickDirectoryPath: () => Promise<string | undefined>;
	pickFilePaths: (allowMultiple: boolean) => Promise<string[]>;

	applyUnifiedDiff(args: ApplyUnifiedDiffArgs): Promise<ApplyUnifiedDiffOut>;

	/**
	 * Executes host shell commands.
	 *
	 * ShellCommandArgs.commandsWithStdin forwards each stdin string unchanged.
	 * The frontend does not parse or serialize command standard input.
	 */
	shellCommand(req: ShellCommandArgs): Promise<ShellCommandOut>;

	/**
	 * Reads a local file through the backend tool.
	 *
	 * Text mode returns text output. Binary mode returns image or file output
	 * with base64 data.
	 */
	readFile(args: ReadFileArgs): Promise<ToolOutputUnion[]>;

	/**
	 * Fetches an HTTP or HTTPS URL through the backend tool.
	 *
	 * The backend owns request policy, redirects, output limits, and output
	 * conversion.
	 */
	fetchURL(args: FetchURLArgs): Promise<ToolOutputUnion[]>;
}
