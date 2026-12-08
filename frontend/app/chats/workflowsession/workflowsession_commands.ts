import type {
	WorkflowExecution,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSessionSnapshot,
} from '@/spec/workflowsession';
import { SessionV3ExecutionState } from '@/spec/sessionv3';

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

export function workflowExecutionIsActive(execution: Pick<WorkflowExecution, 'state'> | undefined): boolean {
	if (!execution) {
		return false;
	}

	return (
		execution.state !== SessionV3ExecutionState.Completed &&
		execution.state !== SessionV3ExecutionState.Failed &&
		execution.state !== SessionV3ExecutionState.Cancelled
	);
}

export function workflowExecutionCommandMeta(
	snapshot: WorkflowSessionSnapshot,
	execution: WorkflowExecution
): WorkflowSessionCommandMeta {
	return workflowSessionCommandMeta({
		expectedBaseRevision: snapshot.base.session.revision,
		expectedExecutionRevision: execution.revision,
		expectedBindingGeneration: snapshot.selection?.generation,
	});
}

export function requireAcceptedWorkflowSessionCommand<T extends WorkflowSessionCommandReceipt>(
	receipt: T,
	operation: string
): T {
	if (receipt.accepted) {
		return receipt;
	}

	throw new Error(receipt.message?.trim() || `${operation} was rejected by WorkflowSession.`);
}
