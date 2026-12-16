import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type {
	WorkspaceDirectoryRef,
	WorkspaceDirectoryView,
	WorkspaceMCPServerLoadPlan,
	WorkspacePromptPlan,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
	WorkspaceSkillLoadPlan,
} from '@/appsdk/workspaces/workspace';

/**
 * Provides effective Workspace discovery and runtime plan resolution for an
 * application.
 */
export interface IWorkspaceAppAPI {
	/**
	 * Loads Workspace directories and effective Workspace declarations used by
	 * Composer controls.
	 */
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
