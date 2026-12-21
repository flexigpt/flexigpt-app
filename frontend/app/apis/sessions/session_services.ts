import type { ICommandRecoveryAppAPI } from '@/appsdk/commands/command_recovery_app_interface';
import type { ISessionActionAppAPI } from '@/appsdk/sessions/session_action_app_interface';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type { ISessionAuthoringAppAPI } from '@/appsdk/sessions/session_authoring_app_interface';
import type { AppSessionServices } from '@/appsdk/sessions/session_services_interface';
import type { ISessionViewAppAPI } from '@/appsdk/sessions/session_view_app_interface';

export interface CreateAppSessionServicesParams {
	readonly session: IWorkflowSessionAppAPI;
	readonly views: ISessionViewAppAPI;
	readonly actions: ISessionActionAppAPI;
	readonly authoring: ISessionAuthoringAppAPI;
	readonly commands: ICommandRecoveryAppAPI;
}

export function createAppSessionServices(params: CreateAppSessionServicesParams): AppSessionServices {
	return {
		base: params.session,
		workflows: params.session,
		mcpApps: params.session,
		directTools: params.session,
		views: params.views,
		actions: params.actions,
		authoring: params.authoring,
		commands: params.commands,
	};
}
