import type {
	WorkspaceArtifactView,
	WorkspaceDefaultPolicyView,
	WorkspaceDirectoryRef,
	WorkspaceDirectoryView,
} from '@/appsdk/workspaces/spec/workspace';

/**
 * Initial data for Workspace management pages.
 */
export interface WorkspaceManagementPageData {
	defaultPolicy: WorkspaceDefaultPolicyView;
	directories: WorkspaceDirectoryView[];
}

/**
 * Detail data for one Workspace directory management page.
 */
export interface WorkspaceDirectoryManagementPageData {
	directory: WorkspaceDirectoryView;
	artifacts: WorkspaceArtifactView[];
}

/**
 * Provides composed Workspace management page data.
 */
export interface IWorkspaceManagementPageAPI {
	loadManagementPage(): Promise<WorkspaceManagementPageData>;

	loadDirectoryManagementPage(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryManagementPageData>;
}
