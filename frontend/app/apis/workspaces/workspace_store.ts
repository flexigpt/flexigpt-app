import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';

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
import { WorkspaceDirectoryOrigin, WorkspaceSourceFormat } from '@/appsdk/workspaces/spec/workspace';

import {
	artifactDiagnosticsFromWails,
	artifactFromWails,
	artifactSourceSummaryFromWails,
	projectWorkspacePage,
	sourceHealthFromWails,
} from '@/apis/apiutils/list_item_projection';
import { enumFromWails, fromWails } from '@/apis/apiutils/transport';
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
	RelocateWorkspaceDirectory,
	RemoveWorkspaceDirectory,
	RestoreWorkspaceDirectory,
	SetDefaultWorkspace,
	SetWorkspaceDirectoryArtifactEnabled,
	SetWorkspaceDirectoryEnabled,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/workspacestorewrapper';

function projectWorkspaceDirectory(value: unknown, operation: string): WorkspaceDirectoryView {
	const directory = value as WorkspaceDirectoryView;

	artifactSourceSummaryFromWails(directory.directorySource, `${operation}.directorySource`);
	sourceHealthFromWails(directory.policyHealth, `${operation}.policyHealth`);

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

export async function getWorkspaceDefaultPolicy(): Promise<WorkspaceDefaultPolicyView> {
	return (await GetWorkspaceDefaultPolicy()) as WorkspaceDefaultPolicyView;
}

export async function getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
	return projectWorkspaceDirectory(
		await GetWorkspaceDirectory(directory as Parameters<typeof GetWorkspaceDirectory>[0]),
		'GetWorkspaceDirectory'
	);
}

export async function listWorkspaceDirectories(request: WorkspacePageRequest): Promise<WorkspacePage> {
	return projectWorkspacePage(
		await ListWorkspaceDirectories(request as Parameters<typeof ListWorkspaceDirectories>[0]),
		'ListWorkspaceDirectories'
	);
}

export async function listWorkspaceDirectoryArtifacts(
	directory: WorkspaceDirectoryRef
): Promise<WorkspaceArtifactView[]> {
	const artifacts = fromWails<WorkspaceArtifactView[]>(
		await ListWorkspaceDirectoryArtifacts(directory as Parameters<typeof ListWorkspaceDirectoryArtifacts>[0])
	);
	artifacts.forEach((artifact, index) => {
		artifact.state = enumFromWails(artifact.state, ArtifactState, `ListWorkspaceDirectoryArtifacts[${index}].state`);
	});
	return artifacts;
}

export async function refreshWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
	return projectWorkspaceDirectory(
		await RefreshWorkspaceDirectory(directory as Parameters<typeof RefreshWorkspaceDirectory>[0]),
		'RefreshWorkspaceDirectory'
	);
}

export async function registerWorkspaceDirectory(path: string): Promise<WorkspaceDirectoryView> {
	return projectWorkspaceDirectory(await RegisterWorkspaceDirectory(path), 'RegisterWorkspaceDirectory');
}

export async function relocateWorkspaceDirectory(
	request: WorkspaceDirectoryRelocationRequest
): Promise<WorkspaceDirectoryView> {
	return projectWorkspaceDirectory(
		await RelocateWorkspaceDirectory(request as Parameters<typeof RelocateWorkspaceDirectory>[0]),
		'RelocateWorkspaceDirectory'
	);
}

export async function restoreWorkspaceDirectory(
	request: WorkspaceDirectoryRestoreRequest
): Promise<WorkspaceDirectoryView> {
	return projectWorkspaceDirectory(
		await RestoreWorkspaceDirectory(request as Parameters<typeof RestoreWorkspaceDirectory>[0]),
		'RestoreWorkspaceDirectory'
	);
}

export async function removeWorkspaceDirectory(
	directory: WorkspaceDirectoryRef,
	expectedRevision: number
): Promise<void> {
	await RemoveWorkspaceDirectory(directory as Parameters<typeof RemoveWorkspaceDirectory>[0], expectedRevision);
}

export async function setWorkspaceDirectoryArtifactEnabled(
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

export async function setWorkspaceDirectoryEnabled(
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

export async function clearDefaultWorkspace(): Promise<void> {
	await ClearDefaultWorkspace();
}

export async function exportWorkspaceSource(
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

export async function getDefaultWorkspace(): Promise<ArtifactRef | null> {
	return (await GetDefaultWorkspace()) as ArtifactRef | null;
}

export async function setDefaultWorkspace(ref: ArtifactRef): Promise<void> {
	await SetDefaultWorkspace(ref as Parameters<typeof SetDefaultWorkspace>[0]);
}
