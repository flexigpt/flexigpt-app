// appsdk/commands/command_recovery_app_interface.ts

import type { AppCommandRecord, AppCommandRecoveryCapabilities } from '@/appsdk/commands/command';
import type { CommandID } from '@/appsdk/sessions/base_core';

/**
 * Client-side retention associated with one App runtime.
 *
 * This is not a second execution engine or a replacement for backend ledgers.
 * It preserves the original operation, command ID, and final transmitted request.
 *
 * Retention survives component/page unmounting within this runtime lifetime.
 * It does not promise process-restart recovery.
 */
export interface ICommandRecoveryAppAPI {
	readonly capabilities: AppCommandRecoveryCapabilities;

	/** Creates a local identity before constructing and dispatching a command. */
	newCommandID(): CommandID;

	/** Reads local status. NotRetained does not imply backend rejection. */
	inspect(commandID: CommandID): AppCommandRecord;

	/** Lists retained commands without a known final admission outcome. */
	listUnsettled(): readonly AppCommandRecord[];

	/** Observes local delivery changes without issuing backend work. */
	observe(commandID: CommandID, listener: (record: AppCommandRecord) => void): () => void;

	/**
	 * Explicitly repeats the exact retained operation and request.
	 *
	 * An existing in-flight attempt is shared.
	 * The request is never rebuilt from current UI state or a refreshed action.
	 * Unsupported or unretained replay fails without dispatching new work.
	 */
	retrySame(commandID: CommandID): Promise<AppCommandRecord>;

	/**
	 * Removes local replay material.
	 * This does not cancel backend work and can forfeit local recovery.
	 */
	release(commandID: CommandID): void;
}
