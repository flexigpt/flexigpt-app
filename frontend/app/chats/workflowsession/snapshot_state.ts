import type { UnifiedSessionSnapshot } from '@/spec/session/workflow';

function ownerSnapshotIsFresh(
	incomingEventSequence: number,
	previousEventSequence: number,
	incomingRevision: number,
	previousRevision: number
): boolean {
	if (incomingEventSequence !== previousEventSequence) {
		return incomingEventSequence > previousEventSequence;
	}

	return incomingRevision >= previousRevision;
}

/**
 * Merge each owner independently. A late direct read must not undo a newer
 * owner snapshot already received through observation.
 */
export function mergeWorkflowSessionSnapshots(
	previous: UnifiedSessionSnapshot | undefined,
	incoming: UnifiedSessionSnapshot
): UnifiedSessionSnapshot {
	if (!previous || previous.base.session.id !== incoming.base.session.id) {
		return incoming;
	}

	const baseFresh = ownerSnapshotIsFresh(
		incoming.baseEventSequence,
		previous.baseEventSequence,
		incoming.base.session.revision,
		previous.base.session.revision
	);
	const workflowFresh = ownerSnapshotIsFresh(
		incoming.workflowEventSequence,
		previous.workflowEventSequence,
		incoming.workflow.workflowRevision,
		previous.workflow.workflowRevision
	);

	if (!baseFresh && !workflowFresh) {
		return previous;
	}

	return {
		...incoming,
		base: baseFresh ? incoming.base : previous.base,
		baseEventSequence: baseFresh ? incoming.baseEventSequence : previous.baseEventSequence,
		workflow: workflowFresh ? incoming.workflow : previous.workflow,
		selection: workflowFresh ? incoming.selection : previous.selection,
		closing: workflowFresh ? incoming.closing : previous.closing,
		ready: workflowFresh ? incoming.ready : previous.ready,
		foregroundExecutionID: workflowFresh ? incoming.foregroundExecutionID : previous.foregroundExecutionID,
		workflowEventSequence: workflowFresh ? incoming.workflowEventSequence : previous.workflowEventSequence,
	};
}
