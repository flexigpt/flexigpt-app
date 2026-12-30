import { workspaceAppAPI } from '@/appsdk/app/spec/appapi';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type { ViewArtifactSourceValue } from '@/appsdk/artifacts/components/view_artifact_source';
import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';

import type {
	WorkspaceDirectoryRef,
	WorkspaceSourceExport,
	WorkspaceSourceFormat,
} from '@/appsdk/workspaces/spec/workspace';
import { WorkspaceSourceFormat as WorkspaceSourceFormatValue } from '@/appsdk/workspaces/spec/workspace';

function workspaceSourceExtension(format: WorkspaceSourceFormat): string {
	return format === WorkspaceSourceFormatValue.WorkspaceSourceFormatJSON ? 'json' : 'yaml';
}

async function loadWorkspaceSource(
	directory: WorkspaceDirectoryRef,
	workspace: ArtifactRef
): Promise<ViewArtifactSourceValue<WorkspaceSourceExport>> {
	const source = await workspaceAppAPI.readWorkspaceSource(directory, workspace);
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
		<ViewArtifactSource
			label="workspace source"
			load={() => loadWorkspaceSource(directory, workspace)}
			note="This is the shareable Workspace source returned by the application Workspace API."
		/>
	);
}
