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
}
