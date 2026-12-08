import type { SessionCommandMeta, SessionRevision } from '@/spec/session_base';
import type {
	WorkflowExecution,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSessionSnapshot,
} from '@/spec/workflowsession';
import { WorkflowSessionExecutionState } from '@/spec/workflowsession';

import { ensureMakeID, getUUIDv7 } from '@/lib/uuid_utils';

function commandID(): string {
	try {
		return getUUIDv7();
	} catch {
		return ensureMakeID();
	}
}

export function workflowSessionCommandMeta(
	args: {
		id?: string;
		expectedBaseRevision?: number;
		expectedWorkflowRevision?: number;
		expectedTurnRevision?: number;
		expectedExecutionRevision?: number;
		expectedBindingGeneration?: number;
	} = {}
): WorkflowSessionCommandMeta {
	return {
		id: args.id ?? commandID(),
		...(args.expectedBaseRevision === undefined ? {} : { expectedBaseRevision: args.expectedBaseRevision }),
		...(args.expectedWorkflowRevision === undefined ? {} : { expectedWorkflowRevision: args.expectedWorkflowRevision }),
		...(args.expectedTurnRevision === undefined ? {} : { expectedTurnRevision: args.expectedTurnRevision }),
		...(args.expectedExecutionRevision === undefined
			? {}
			: { expectedExecutionRevision: args.expectedExecutionRevision }),
		...(args.expectedBindingGeneration === undefined
			? {}
			: { expectedBindingGeneration: args.expectedBindingGeneration }),
	};
}

/**
 * Base-owned commands remain exposed through WorkflowSession. Their metadata
 * uses Base revision names and must not be mixed with Workflow revisions.
 */
export function workflowSessionBaseCommandMeta(
	baseRevision?: SessionRevision,
	turnRevision?: SessionRevision
): SessionCommandMeta {
	return {
		id: commandID(),
		...(baseRevision === undefined ? {} : { expectedSessionRevision: baseRevision }),
		...(turnRevision === undefined ? {} : { expectedTurnRevision: turnRevision }),
	};
}

export function workflowExecutionIsActive(execution: Pick<WorkflowExecution, 'state'> | undefined): boolean {
	if (!execution) {
		return false;
	}

	return (
		execution.state !== WorkflowSessionExecutionState.Completed &&
		execution.state !== WorkflowSessionExecutionState.Failed &&
		execution.state !== WorkflowSessionExecutionState.Cancelled
	);
}

export function workflowExecutionCommandMeta(
	snapshot: WorkflowSessionSnapshot,
	execution: WorkflowExecution
): WorkflowSessionCommandMeta {
	return workflowSessionCommandMeta({
		expectedBaseRevision: snapshot.base.session.revision,
		expectedWorkflowRevision: snapshot.workflow.sessionRevision,
		expectedExecutionRevision: execution.revision,
		expectedBindingGeneration: snapshot.selection?.generation,
	});
}

export function requireAcceptedWorkflowSessionCommand<T extends WorkflowSessionCommandReceipt>(
	receipt: T,
	operation: string
): T {
	if (receipt.accepted && receipt.committed !== false) {
		return receipt;
	}

	throw new Error(
		receipt.rejection?.message?.trim() ||
			receipt.message?.trim() ||
			(receipt.accepted
				? `${operation} was not durably committed by WorkflowSession.`
				: `${operation} was rejected by WorkflowSession.`)
	);
}
