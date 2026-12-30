import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { ToolListItem } from '@/appsdk/tools/spec/tool';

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
