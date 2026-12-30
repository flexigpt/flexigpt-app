import { sourceHealthIsUnavailable, sourceHealthPresentation } from '@/appsdk/artifacts/lib/source_health';

import type { WorkspaceDirectoryView, WorkspaceDirectoryWorkspace } from '@/appsdk/workspaces/spec/workspace';

function normalized(value: string | undefined): string {
	return value?.trim() ?? '';
}

function workspaceRepositoryName(directory: WorkspaceDirectoryView): string {
	return normalized(directory.root.displayName) || 'Repository';
}

function workspaceName(workspace: WorkspaceDirectoryWorkspace): string {
	return (
		normalized(workspace.workspace.artifact.displayName) ||
		normalized(workspace.workspace.artifact.logicalName) ||
		'Workspace'
	);
}

export function workspaceDisplayName(
	directory: WorkspaceDirectoryView,
	workspace: WorkspaceDirectoryWorkspace
): string {
	const repository = workspaceRepositoryName(directory);
	const name = workspaceName(workspace);

	return repository.localeCompare(name, undefined, { sensitivity: 'base' }) === 0
		? repository
		: `${repository} / ${name}`;
}

export interface WorkspaceRuntimeSourceIssue {
	source: 'directory' | 'policy';
	message: string;
}

/**
 * `unknown` and `stale` do not prove that bytes are unreadable. Runtime
 * operations remain strict. Only `unavailable` is preflight-blocked here.
 */
export function workspaceRuntimeSourceIssue(
	directory: WorkspaceDirectoryView
): WorkspaceRuntimeSourceIssue | undefined {
	if (sourceHealthIsUnavailable(directory.directorySource.health)) {
		return {
			source: 'directory',
			message: sourceHealthPresentation(directory.directorySource.health).label,
		};
	}

	if (sourceHealthIsUnavailable(directory.policyHealth)) {
		return {
			source: 'policy',
			message: sourceHealthPresentation(directory.policyHealth).label,
		};
	}
}

export function workspaceRef(workspace: WorkspaceDirectoryWorkspace) {
	return {
		rootID: workspace.workspace.artifact.rootID,
		artifactID: workspace.workspace.artifact.id,
	};
}
