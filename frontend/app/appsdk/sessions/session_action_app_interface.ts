// appsdk/sessions/session_action_app_interface.ts

import type { AppCommandRecord } from '@/appsdk/commands/command';
import type { CommandID } from '@/appsdk/sessions/base_core';
import type { AppRuntimeActionRequest } from '@/appsdk/sessions/session_action';

/**
 * Maps consumer actions to the existing typed Session/Workflow commands.
 *
 * The implementation retains the captured owner and applicable preconditions.
 * It does not silently replace a stale descriptor with a new one.
 *
 * After materialization, the exact command is retained by command recovery.
 * Backend admission remains authoritative.
 */
export interface ISessionActionAppAPI {
	perform(request: AppRuntimeActionRequest, options: { readonly commandID: CommandID }): Promise<AppCommandRecord>;
}
