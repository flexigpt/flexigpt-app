import { agentAppAPI } from '@/appsdk/app/spec/appapi';

import type { AgentExportResult } from '@/appsdk/agents/spec/agent';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type { ViewArtifactSourceValue } from '@/appsdk/artifacts/components/view_artifact_source';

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
 * Canonical read-only Agent source for consumer application detail views.
 *
 * The backend owns source normalization, filename selection, and portable
 * source redaction. This loader deliberately uses the consumer-facing Agent
 * API rather than the management API.
 */
export async function loadAgentArtifactSource(agent: ArtifactRef): Promise<ViewArtifactSourceValue<AgentExportResult>> {
	const result = await agentAppAPI.readAgentSource(agent);

	return {
		data: result,
		text: result.content,
		fileName: result.suggestedFileName,
		extension: agentSourceExtension(result),
	};
}
