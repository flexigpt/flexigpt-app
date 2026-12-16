import {
	artifactDiagnosticsFromWails,
	artifactFromWails,
	workspaceDirectoryListItemFromWails,
} from '@/apis/wailsapi/list_item_projection';
import { enumFromWails, fromWails } from '@/apis/wailsapi/transport';
import {
	ClearDefaultWorkspace,
	ExportWorkspaceSource,
	GetDefaultWorkspace,
	GetWorkspaceDefaultPolicy,
	GetWorkspaceDirectory,
	ListWorkspaceDirectories,
	ListWorkspaceDirectoryArtifacts,
	RefreshWorkspaceDirectory,
	RegisterWorkspaceDirectory,
	RemoveWorkspaceDirectory,
	SetDefaultWorkspace,
	SetWorkspaceDirectoryArtifactEnabled,
	SetWorkspaceDirectoryEnabled,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/workspacestorewrapper';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { IWorkspaceStoreAPI } from '@/appsdk/workspaces/old_workspace_app_interface';
import type {
	WorkspaceArtifactView,
	WorkspaceDefaultPolicyView,
	WorkspaceDirectoryRef,
	WorkspaceDirectoryView,
	WorkspacePage,
	WorkspacePageRequest,
	WorkspaceSourceExport,
} from '@/appsdk/workspaces/workspace';
import { ArtifactState } from '@/appsdk/artifacts/artifact';
import { WorkspaceDirectoryOrigin, WorkspaceSourceFormat } from '@/appsdk/workspaces/workspace';

function projectWorkspaceDirectory(value: unknown, operation: string): WorkspaceDirectoryView {
	const directory = value as WorkspaceDirectoryView;

	for (const [index, workspace] of directory.workspaces.entries()) {
		workspace.origin = enumFromWails(
			workspace.origin,
			WorkspaceDirectoryOrigin,
			`${operation}.workspaces[${index}].origin`
		);
		artifactFromWails(workspace.workspace.artifact, `${operation}.workspaces[${index}].workspace.artifact`);
	}

	artifactDiagnosticsFromWails(directory.diagnostics, `${operation}.diagnostics`);
	return directory;
}

export class WailsWorkspaceStoreAPI implements IWorkspaceStoreAPI {
	async getWorkspaceDefaultPolicy(): Promise<WorkspaceDefaultPolicyView> {
		return (await GetWorkspaceDefaultPolicy()) as WorkspaceDefaultPolicyView;
	}

	async getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
		return projectWorkspaceDirectory(
			await GetWorkspaceDirectory(directory as Parameters<typeof GetWorkspaceDirectory>[0]),
			'GetWorkspaceDirectory'
		);
	}

	async listWorkspaceDirectories(request: WorkspacePageRequest): Promise<WorkspacePage> {
		const page = (await ListWorkspaceDirectories(
			request as Parameters<typeof ListWorkspaceDirectories>[0]
		)) as WorkspacePage;
		page.items.forEach((directory, index) => {
			workspaceDirectoryListItemFromWails(directory, `ListWorkspaceDirectories.items[${index}]`);
		});
		return page;
	}

	async listWorkspaceDirectoryArtifacts(directory: WorkspaceDirectoryRef): Promise<WorkspaceArtifactView[]> {
		const artifacts = fromWails<WorkspaceArtifactView[]>(
			await ListWorkspaceDirectoryArtifacts(directory as Parameters<typeof ListWorkspaceDirectoryArtifacts>[0])
		);
		artifacts.forEach((artifact, index) => {
			artifact.state = enumFromWails(artifact.state, ArtifactState, `ListWorkspaceDirectoryArtifacts[${index}].state`);
		});
		return artifacts;
	}

	async refreshWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
		return projectWorkspaceDirectory(
			await RefreshWorkspaceDirectory(directory as Parameters<typeof RefreshWorkspaceDirectory>[0]),
			'RefreshWorkspaceDirectory'
		);
	}

	async registerWorkspaceDirectory(path: string): Promise<WorkspaceDirectoryView> {
		return projectWorkspaceDirectory(await RegisterWorkspaceDirectory(path), 'RegisterWorkspaceDirectory');
	}

	async removeWorkspaceDirectory(directory: WorkspaceDirectoryRef, expectedRevision: number): Promise<void> {
		await RemoveWorkspaceDirectory(directory as Parameters<typeof RemoveWorkspaceDirectory>[0], expectedRevision);
	}

	async setWorkspaceDirectoryArtifactEnabled(
		directory: WorkspaceDirectoryRef,
		artifact: ArtifactRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceArtifactView> {
		const result = fromWails<WorkspaceArtifactView>(
			await SetWorkspaceDirectoryArtifactEnabled(
				directory as Parameters<typeof SetWorkspaceDirectoryArtifactEnabled>[0],
				artifact as Parameters<typeof SetWorkspaceDirectoryArtifactEnabled>[1],
				expectedRevision,
				enabled
			)
		);
		result.state = enumFromWails(result.state, ArtifactState, 'SetWorkspaceDirectoryArtifactEnabled.state');
		return result;
	}

	async setWorkspaceDirectoryEnabled(
		directory: WorkspaceDirectoryRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceDirectoryView> {
		return projectWorkspaceDirectory(
			await SetWorkspaceDirectoryEnabled(
				directory as Parameters<typeof SetWorkspaceDirectoryEnabled>[0],
				expectedRevision,
				enabled
			),
			'SetWorkspaceDirectoryEnabled'
		);
	}

	async clearDefaultWorkspace(): Promise<void> {
		await ClearDefaultWorkspace();
	}

	async exportWorkspaceSource(
		directory: WorkspaceDirectoryRef,
		workspace: ArtifactRef
	): Promise<WorkspaceSourceExport> {
		const source = (await ExportWorkspaceSource(
			directory as Parameters<typeof ExportWorkspaceSource>[0],
			workspace as Parameters<typeof ExportWorkspaceSource>[1]
		)) as WorkspaceSourceExport;
		enumFromWails(source.format, WorkspaceSourceFormat, 'ExportWorkspaceSource.format');
		return source;
	}
	async getDefaultWorkspace(): Promise<ArtifactRef | null> {
		return (await GetDefaultWorkspace()) as ArtifactRef | null;
	}

	async setDefaultWorkspace(ref: ArtifactRef): Promise<void> {
		await SetDefaultWorkspace(ref as Parameters<typeof SetDefaultWorkspace>[0]);
	}
}
