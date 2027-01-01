import type { ShellCommandArgs, ShellCommandOut } from '@/appsdk/host/spec/shell_command';
import type { ApplyUnifiedDiffArgs, ApplyUnifiedDiffOut } from '@/appsdk/host/spec/unified_diff';
import type { AppOpenURLResult } from '@/appsdk/host/spec/url';

interface HostTextReadRequest {
	path: string;
	maxBytes: number;
}

interface HostPublicTextReadRequest {
	url: string;
	maxBytes: number;
}

interface HostTextReadResult {
	text: string;
	truncated: boolean;
	/**
	 * Optional host-observed content identity.
	 */
	digest?: string;
}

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

	shellCommand(req: ShellCommandArgs): Promise<ShellCommandOut>;

	/**
	 * Optional bounded UTF-8 read of a host-approved local file.
	 */
	readTextFile?(request: HostTextReadRequest): Promise<HostTextReadResult>;

	/**
	 * Optional unauthenticated public HTTPS materialization.
	 * The implementation owns redirect and network destination policy.
	 */
	readPublicText?(request: HostPublicTextReadRequest): Promise<HostTextReadResult>;
}
