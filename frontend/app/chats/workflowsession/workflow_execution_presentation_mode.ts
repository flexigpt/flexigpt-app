import { useEffect, useMemo, useSyncExternalStore } from 'react';

import type { WorkflowEntryPresentationMode, WorkflowExecution, WorkflowExecutionID } from '@/spec/session/workflow';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { workflowSelectionKey } from '@/spec/session/workflow_base';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

interface PresentationModeRequest {
	executionID: WorkflowExecutionID;
	sessionID: string;
	selection: WorkflowSelectionRequest;
	cacheKey: string;
}

const resolvedPresentationModes = new Map<string, WorkflowEntryPresentationMode>();
const pendingPresentationModes = new Map<string, Promise<WorkflowEntryPresentationMode>>();
const listeners = new Set<() => void>();
let revision = 0;

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function getRevision(): number {
	return revision;
}

function remember(key: string, mode: WorkflowEntryPresentationMode): void {
	if (resolvedPresentationModes.get(key) === mode) {
		return;
	}

	resolvedPresentationModes.set(key, mode);
	revision += 1;
	for (const listener of listeners) {
		listener();
	}
}

function requestsForExecutions(executions: readonly WorkflowExecution[]): PresentationModeRequest[] {
	return executions
		.flatMap(execution => {
			const origin = execution.origin;
			if (!origin) {
				return [];
			}

			const selection: WorkflowSelectionRequest = {
				workflow: {
					rootID: origin.workflow.rootID,
					artifactID: origin.workflow.artifactID,
					expectedRevision: origin.workflow.revision,
					expectedDigest: origin.workflow.digest,
				},
				...(origin.bindings ? { bindings: origin.bindings } : {}),
			};

			return [
				{
					executionID: execution.id,
					sessionID: execution.sessionID,
					selection,
					cacheKey: JSON.stringify([execution.sessionID, workflowSelectionKey(selection)]),
				},
			];
		})
		.toSorted((left, right) => left.executionID.localeCompare(right.executionID));
}

function loadPresentationMode(request: PresentationModeRequest): Promise<WorkflowEntryPresentationMode> {
	const resolved = resolvedPresentationModes.get(request.cacheKey);
	if (resolved !== undefined) {
		return Promise.resolve(resolved);
	}

	const pending = pendingPresentationModes.get(request.cacheKey);
	if (pending) {
		return pending;
	}

	const read = workflowSessionManagementAPI
		.getWorkflowEntryDescription({
			sessionID: request.sessionID,
			selection: request.selection,
		})
		.then(entry => {
			remember(request.cacheKey, entry.presentation.mode);
			return entry.presentation.mode;
		})
		.finally(() => {
			if (pendingPresentationModes.get(request.cacheKey) === read) {
				pendingPresentationModes.delete(request.cacheKey);
			}
		});

	pendingPresentationModes.set(request.cacheKey, read);
	return read;
}

export function useWorkflowExecutionPresentationModes(
	executions: readonly WorkflowExecution[]
): ReadonlyMap<WorkflowExecutionID, WorkflowEntryPresentationMode> {
	const requestJSON = JSON.stringify(requestsForExecutions(executions));
	const requests = useMemo(() => JSON.parse(requestJSON) as PresentationModeRequest[], [requestJSON]);
	const cacheRevision = useSyncExternalStore(subscribe, getRevision, getRevision);

	useEffect(() => {
		const missing = requests.filter(request => !resolvedPresentationModes.has(request.cacheKey));
		if (missing.length > 0) {
			void Promise.allSettled(
				missing.map(m => {
					return loadPresentationMode(m);
				})
			);
		}
	}, [requests]);

	return useMemo(() => {
		// The external-store revision invalidates this projection when a read settles.
		// oxlint-disable-next-line typescript/no-meaningless-void-operator
		void cacheRevision;
		const modes = new Map<WorkflowExecutionID, WorkflowEntryPresentationMode>();
		for (const request of requests) {
			const mode = resolvedPresentationModes.get(request.cacheKey);
			if (mode !== undefined) {
				modes.set(request.executionID, mode);
			}
		}
		return modes;
	}, [cacheRevision, requests]);
}
