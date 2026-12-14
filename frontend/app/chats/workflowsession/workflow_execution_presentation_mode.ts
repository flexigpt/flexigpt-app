import { useEffect, useMemo, useRef } from 'react';

import type { WorkflowEntryPresentationMode, WorkflowExecution, WorkflowExecutionID } from '@/spec/session/workflow';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { workflowSelectionKey } from '@/spec/session/workflow_base';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

interface PresentationModeRequest {
	executionID: WorkflowExecutionID;
	sessionID: string;
	selection: WorkflowSelectionRequest;
	selectionKey: string;
}

const resolvedPresentationModes = new Map<string, WorkflowEntryPresentationMode>();
const pendingPresentationModes = new Map<string, Promise<WorkflowEntryPresentationMode>>();

function selectionForExecution(execution: WorkflowExecution): WorkflowSelectionRequest | undefined {
	const origin = execution.origin;

	if (!origin) {
		return undefined;
	}

	return {
		workflow: {
			rootID: origin.workflow.rootID,
			artifactID: origin.workflow.artifactID,
			expectedRevision: origin.workflow.revision,
			expectedDigest: origin.workflow.digest,
		},
		...(origin.bindings ? { bindings: structuredClone(origin.bindings) } : {}),
	};
}

function requestsForExecutions(executions: readonly WorkflowExecution[]): PresentationModeRequest[] {
	return executions.flatMap(execution => {
		const selection = selectionForExecution(execution);

		if (!selection) {
			return [];
		}

		return [
			{
				executionID: execution.id,
				sessionID: execution.sessionID,
				selection,
				selectionKey: workflowSelectionKey(selection),
			},
		];
	});
}

function loadPresentationMode(request: PresentationModeRequest): Promise<WorkflowEntryPresentationMode> {
	const resolved = resolvedPresentationModes.get(request.selectionKey);

	if (resolved) {
		return Promise.resolve(resolved);
	}

	const pending = pendingPresentationModes.get(request.selectionKey);

	if (pending) {
		return pending;
	}

	const read = workflowSessionManagementAPI
		.getWorkflowEntryDescription({
			sessionID: request.sessionID,
			selection: request.selection,
		})
		.then(entry => {
			resolvedPresentationModes.set(request.selectionKey, entry.presentation.mode);
			return entry.presentation.mode;
		})
		.finally(() => {
			if (pendingPresentationModes.get(request.selectionKey) === read) {
				pendingPresentationModes.delete(request.selectionKey);
			}
		});

	pendingPresentationModes.set(request.selectionKey, read);
	return read;
}

/**
 * Resolves the captured entry presentation mode through the existing pinned
 * Workflow entry-description path. Streaming updates do not create reads
 * because the effect key contains only admitted Workflow identities.
 */
export function useWorkflowExecutionPresentationModes(
	executions: readonly WorkflowExecution[]
): ReadonlyMap<WorkflowExecutionID, WorkflowEntryPresentationMode> {
	const requests = requestsForExecutions(executions);
	const requestSignature = requests
		.map(request => `${request.executionID}\u0000${request.selectionKey}`)
		.toSorted()
		.join('\u0001');
	const requestsRef = useRef(requests);

	// oxlint-disable-next-line react/refs
	requestsRef.current = requests;

	useEffect(() => {
		const missing = requestsRef.current.filter(request => !resolvedPresentationModes.has(request.selectionKey));

		if (missing.length === 0) {
			return;
		}

		void Promise.allSettled(
			missing.map(m => {
				return loadPresentationMode(m);
			})
		);
		return () => {};
	}, [requestSignature]);

	return useMemo(() => {
		const modes = new Map<WorkflowExecutionID, WorkflowEntryPresentationMode>();

		// oxlint-disable-next-line react/refs
		for (const request of requestsRef.current) {
			const mode = resolvedPresentationModes.get(request.selectionKey);

			if (mode) {
				modes.set(request.executionID, mode);
			}
		}

		return modes;
	}, []);
}
