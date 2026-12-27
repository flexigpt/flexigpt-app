// appsdk/spec/workspaces/workspace_refresh.ts

import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type {
	WorkspaceDirectoryView,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
} from '@/appsdk/spec/workspaces/workspace';

/** Existing registered Workspace and the requested runtime selection. */
export interface AppWorkspaceRefreshRequest {
	readonly workspace: ArtifactRef;
	readonly selection: WorkspaceRuntimeSelection;
}

/** Retains existing v1 read models to avoid a Workspace data migration. */
export interface AppWorkspaceRefreshResult {
	readonly directory: WorkspaceDirectoryView;
	readonly plan: WorkspaceRuntimePlan;
}
