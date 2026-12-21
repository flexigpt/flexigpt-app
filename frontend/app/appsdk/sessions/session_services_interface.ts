// appsdk/sessions/session_services_interface.ts

import type { ICommandRecoveryAppAPI } from '@/appsdk/commands/command_recovery_app_interface';
import type { IDirectToolAppAPI } from '@/appsdk/sessions/direct_tool_app_interface';
import type { ISessionActionAppAPI } from '@/appsdk/sessions/session_action_app_interface';
import type { IBaseSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type { ISessionAuthoringAppAPI } from '@/appsdk/sessions/session_authoring_app_interface';
import type { IMCPAppSessionAPI } from '@/appsdk/sessions/session_mcp_app_interface';
import type { ISessionViewAppAPI } from '@/appsdk/sessions/session_view_app_interface';
import type { IWorkflowAppAPI } from '@/appsdk/sessions/workflow_app_interface';

/**
 * Session-domain composition.
 *
 * Existing interfaces remain available as explicit compatibility/advanced facets.
 * New apps use views and actions for ordinary consumption.
 *
 * The mutations returning WorkflowSessionCommandReceipt are connected to the
 * same command-recovery service in this composition.
 *
 * No aggregate dispose method is exposed through this composition.
 */
export interface AppSessionServices {
	readonly base: IBaseSessionAppAPI;
	readonly workflows: IWorkflowAppAPI;
	readonly mcpApps: IMCPAppSessionAPI;
	readonly directTools: IDirectToolAppAPI;

	readonly views: ISessionViewAppAPI;
	readonly actions: ISessionActionAppAPI;
	readonly authoring: ISessionAuthoringAppAPI;
	readonly commands: ICommandRecoveryAppAPI;
}
