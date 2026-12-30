import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type {
	WorkspaceArtifactView,
	WorkspaceDefaultPolicyView,
	WorkspaceDirectoryRef,
	WorkspaceDirectoryRelocationRequest,
	WorkspaceDirectoryRestoreRequest,
	WorkspaceDirectoryView,
	WorkspacePage,
	WorkspacePageRequest,
	WorkspaceSourceExport,
} from '@/appsdk/workspaces/spec/workspace';

/**
 * Manages Workspace directories, directory Artifact enablement, and default
 * Workspace selection.
 */
export interface IWorkspaceManagementAPI {
	getWorkspaceDefaultPolicy(): Promise<WorkspaceDefaultPolicyView>;

	getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView>;

	listWorkspaceDirectories(request: WorkspacePageRequest): Promise<WorkspacePage>;

	listWorkspaceDirectoryArtifacts(directory: WorkspaceDirectoryRef): Promise<WorkspaceArtifactView[]>;

	refreshWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView>;

	registerWorkspaceDirectory(path: string): Promise<WorkspaceDirectoryView>;

	relocateWorkspaceDirectory(request: WorkspaceDirectoryRelocationRequest): Promise<WorkspaceDirectoryView>;

	removeWorkspaceDirectory(directory: WorkspaceDirectoryRef, expectedRevision: number): Promise<void>;

	restoreWorkspaceDirectory(request: WorkspaceDirectoryRestoreRequest): Promise<WorkspaceDirectoryView>;

	setWorkspaceDirectoryArtifactEnabled(
		directory: WorkspaceDirectoryRef,
		artifact: ArtifactRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceArtifactView>;

	setWorkspaceDirectoryEnabled(
		directory: WorkspaceDirectoryRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceDirectoryView>;

	clearDefaultWorkspace(): Promise<void>;

	exportWorkspaceSource(directory: WorkspaceDirectoryRef, workspace: ArtifactRef): Promise<WorkspaceSourceExport>;

	getDefaultWorkspace(): Promise<ArtifactRef | null>;

	setDefaultWorkspace(workspace: ArtifactRef): Promise<void>;
}
