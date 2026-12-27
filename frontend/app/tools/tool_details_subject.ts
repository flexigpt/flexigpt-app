import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { ToolListItem } from '@/appsdk/spec/tools/tool';

export interface ToolDetailsSubject {
	ref: ArtifactRef;
	revision?: number;
	displayName?: string;
	name?: string;
	description?: string;
}

export function toolDetailsSubjectFromListItem(tool: ToolListItem): ToolDetailsSubject {
	return {
		ref: tool.ref,
		revision: tool.revision,
		displayName: tool.displayName,
		name: tool.name,
		description: tool.description,
	};
}
