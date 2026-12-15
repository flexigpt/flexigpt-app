import { mapWithConcurrency } from '@/lib/async_utils';

import {
	agentManagementAPI,
	mcpManagementAPI,
	modelManagementAPI,
	toolManagementAPI,
	workflowSessionManagementAPI,
} from '@/apis/baseapi';

import type { SessionArtifactSelection } from '@/appsdk/sessions/base_core';

let activeCandidateRead: Promise<SessionArtifactSelection[]> | undefined;

/**
 * Supplies catalog identities to WorkflowSession option endpoints.
 *
 * The frontend presents catalog entries only. WorkflowSession remains the
 * authority for target family, compatibility, authorization, and availability.
 */
export function loadWorkflowTargetCandidates(): Promise<SessionArtifactSelection[]> {
	if (activeCandidateRead) {
		return activeCandidateRead;
	}

	const read = (async (): Promise<SessionArtifactSelection[]> => {
		const [agents, models, mcpServers, toolPlugins, workflows] = await Promise.all([
			agentManagementAPI.listAgentsForManagement(),
			modelManagementAPI.listModels(),
			mcpManagementAPI.listMCPServersForManagement(),
			toolManagementAPI.listToolPlugins(),
			workflowSessionManagementAPI.listWorkflowOptions(),
		]);

		const tools = await mapWithConcurrency(toolPlugins, 4, plugin => toolManagementAPI.listPluginTools(plugin.ref));
		const candidates = [
			...agents.map(agent => agent.ref),
			...models.map(model => model.ref),
			...mcpServers.map(server => server.ref),
			...tools.flat().map(tool => tool.ref),
			...workflows.map(workflow => workflow.workflow),
		];
		const unique = new Map<string, SessionArtifactSelection>();

		for (const candidate of candidates) {
			unique.set(JSON.stringify([candidate.rootID, candidate.artifactID]), {
				rootID: candidate.rootID,
				artifactID: candidate.artifactID,
			});
		}

		return [...unique.values()];
	})().finally(() => {
		if (activeCandidateRead === read) {
			activeCandidateRead = undefined;
		}
	});

	activeCandidateRead = read;
	return read;
}
