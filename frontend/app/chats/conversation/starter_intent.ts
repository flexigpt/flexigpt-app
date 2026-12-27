import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

export interface ChatWorkflowStarter {
	workflow?: ArtifactRef;
	draft: string;
	agent?: ArtifactRef;
}

const WORKFLOW_STARTER_QUERY_KEYS = [
	'workflowRootID',
	'workflowArtifactID',
	'draft',
	'agentRootID',
	'agentArtifactID',
] as const;

function readTrimmedSearchParam(searchParams: URLSearchParams, key: string): string {
	return searchParams.get(key)?.trim() ?? '';
}

export function parseChatWorkflowStarterSearchParams(searchParams: URLSearchParams): ChatWorkflowStarter | null {
	const workflowRootID = readTrimmedSearchParam(searchParams, 'workflowRootID');
	const workflowArtifactID = readTrimmedSearchParam(searchParams, 'workflowArtifactID');
	const draft = searchParams.get('draft') ?? '';

	const agentRootID = readTrimmedSearchParam(searchParams, 'agentRootID');
	const agentArtifactID = readTrimmedSearchParam(searchParams, 'agentArtifactID');

	const hasWorkflow = workflowRootID && workflowArtifactID;
	const hasStarterSignal = hasWorkflow || draft.trim() || agentRootID || agentArtifactID;

	if (!hasStarterSignal) {
		return null;
	}

	const hasCompleteAgentRef = agentRootID && agentArtifactID;

	return {
		draft: draft,
		workflow: hasWorkflow
			? {
					rootID: workflowRootID,
					artifactID: workflowArtifactID,
				}
			: undefined,
		agent: hasCompleteAgentRef
			? {
					rootID: agentRootID,
					artifactID: agentArtifactID,
				}
			: undefined,
	};
}

export function removeChatWorkflowStarterSearchParams(source: URLSearchParams): URLSearchParams {
	const next = new URLSearchParams(source);
	for (const key of WORKFLOW_STARTER_QUERY_KEYS) {
		next.delete(key);
	}
	return next;
}
