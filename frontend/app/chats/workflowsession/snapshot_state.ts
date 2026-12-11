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
 * Keep composed presentation, relationships, actions, and owner state from
 * the same authoritative read.
 *
 * Owner cursors remain independent. A read that moves either owner backward
 * cannot replace the last coherent snapshot.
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

	return baseFresh && workflowFresh ? incoming : previous;
}
