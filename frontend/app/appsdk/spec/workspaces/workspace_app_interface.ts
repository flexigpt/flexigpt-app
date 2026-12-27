// appsdk/spec/workspaces/workspace_app_interface.ts

import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type {
	WorkspaceDirectoryRef,
	WorkspaceDirectoryView,
	WorkspaceMCPServerLoadPlan,
	WorkspacePromptPlan,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
	WorkspaceSkillLoadPlan,
} from '@/appsdk/spec/workspaces/workspace';
import type { IWorkspaceContentRefreshAppAPI } from '@/appsdk/spec/workspaces/workspace_refresh_app_interface';

/** Existing Workspace usage API with optional explicit source synchronization. */
export interface IWorkspaceAppAPI {
	readonly contentRefresh?: IWorkspaceContentRefreshAppAPI;

	listComposerWorkspaceDirectories(force?: boolean): Promise<WorkspaceDirectoryView[]>;

	getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView>;

	getDefaultWorkspace(): Promise<ArtifactRef | null>;

	composeWorkspacePrompt(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspacePromptPlan>;

	loadWorkspaceMCPServers(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceMCPServerLoadPlan>;

	loadWorkspaceSkills(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceSkillLoadPlan>;

	resolveWorkspaceRuntimePlan(
		workspace: ArtifactRef,
		selection: WorkspaceRuntimeSelection
	): Promise<WorkspaceRuntimePlan>;
}
