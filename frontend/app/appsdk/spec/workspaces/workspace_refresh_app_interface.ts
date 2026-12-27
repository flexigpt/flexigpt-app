// appsdk/spec/workspaces/workspace_refresh_app_interface.ts

import type { AppWorkspaceRefreshRequest, AppWorkspaceRefreshResult } from '@/appsdk/spec/workspaces/workspace_refresh';

/**
 * Synchronizes contents of an already app-visible registered Workspace.
 *
 * It does not register a directory, edit source configuration, enable resources,
 * change policy, or change the default Workspace.
 */
export interface IWorkspaceContentRefreshAppAPI {
	refresh(request: AppWorkspaceRefreshRequest): Promise<AppWorkspaceRefreshResult>;
}
