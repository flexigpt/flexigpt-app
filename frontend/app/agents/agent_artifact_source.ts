import type { AgentExportResult } from '@/appsdk/agents/spec/agent';
import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { ManagementArtifactSourceValue } from '@/managementsdk/app/components/managementui/management_artifact_source';
import { agentManagementAPI } from '@/managementsdk/app/spec/managementapi';

function agentSourceExtension(result: AgentExportResult): string {
	const matched = /\.([A-Za-z0-9]+)$/.exec(result.suggestedFileName);
	const extension = matched?.[1]?.toLowerCase();

	if (extension === 'json') {
		return 'json';
	}

	if (extension === 'yml') {
		return 'yml';
	}

	return 'yaml';
}

/**
 * Canonical Agent export used by Management and Composer detail surfaces.
 * The backend owns source normalization and filename selection. A backend
 * export may preserve JSON when the Agent source was supplied as JSON.
 */
export async function loadAgentArtifactSource(
	agent: ArtifactRef
): Promise<ManagementArtifactSourceValue<AgentExportResult>> {
	const result = await agentManagementAPI.exportAgent(agent);

	return {
		data: result,
		text: result.content,
		fileName: result.suggestedFileName,
		extension: agentSourceExtension(result),
	};
}
