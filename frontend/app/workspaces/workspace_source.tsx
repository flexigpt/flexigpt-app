import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type { WorkspaceDirectoryRef, WorkspaceSourceExport } from '@/appsdk/workspaces/spec/workspace';

import type { ManagementArtifactSourceValue } from '@/managementsdk/app/components/managementui/management_artifact_source';
import { ManagementArtifactSource } from '@/managementsdk/app/components/managementui/management_artifact_source';
import { workspaceManagementAPI } from '@/managementsdk/app/spec/managementapi';

import { workspaceSourceExtension } from '@/workspaces/workspace_source_utils';

async function loadWorkspaceSource(
	directory: WorkspaceDirectoryRef,
	workspace: ArtifactRef
): Promise<ManagementArtifactSourceValue<WorkspaceSourceExport>> {
	const source = await workspaceManagementAPI.exportWorkspaceSource(directory, workspace);
	const extension = workspaceSourceExtension(source.format);

	return {
		data: source,
		text: source.content,
		fileName: source.suggestedFileName || `workspace.${extension}`,
		extension,
	};
}

interface WorkspaceSourceProps {
	directory: WorkspaceDirectoryRef;
	workspace: ArtifactRef;
}

export function WorkspaceSource({ directory, workspace }: WorkspaceSourceProps) {
	return (
		<ManagementArtifactSource
			label="workspace source"
			load={() => loadWorkspaceSource(directory, workspace)}
			note="This is the shareable Workspace source returned by the Workspace resource API."
		/>
	);
}
