import { ensureMakeID, getUUIDv7 } from '@/lib/uuid_utils';

import type { CommandID, SessionCommandMeta, SessionRevision } from '@/appsdk/sessions/base_core';
import type {
	UnifiedSessionSnapshot,
	WorkflowCommandMeta,
	WorkflowExecution,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/workflow';

function commandID(): string {
	try {
		return getUUIDv7();
	} catch {
		return ensureMakeID();
	}
}

export function workflowSessionCommandMeta(args: Partial<WorkflowSessionCommandMeta> = {}): WorkflowSessionCommandMeta {
	return {
		...args,
		id: args.id ?? commandID(),
	};
}

export function workflowCommandMeta(expectedWorkflowRevision?: SessionRevision): WorkflowCommandMeta {
	return {
		id: commandID(),
		...(expectedWorkflowRevision === undefined ? {} : { expectedWorkflowRevision }),
	};
}

export function workflowSessionBaseCommandMeta(
	baseRevision?: SessionRevision,
	turnRevision?: SessionRevision,
	id?: CommandID
): SessionCommandMeta {
	return {
		id: id ?? commandID(),
		...(baseRevision === undefined ? {} : { expectedSessionRevision: baseRevision }),
		...(turnRevision === undefined ? {} : { expectedTurnRevision: turnRevision }),
	};
}

/**
 * Workflow graph commands use the Workflow-owned Session revision.
 * Base streaming revisions are not graph-command preconditions.
 */
export function workflowExecutionCommandMeta(
	snapshot: UnifiedSessionSnapshot,
	execution: WorkflowExecution
): WorkflowCommandMeta {
	return {
		id: commandID(),
		expectedWorkflowRevision: snapshot.workflow.workflowRevision,
		expectedExecutionRevision: execution.revision,
	};
}

export class WorkflowSessionCommandError extends Error {
	readonly receipt: WorkflowSessionCommandReceipt;

	constructor(receipt: WorkflowSessionCommandReceipt, operation: string) {
		super(
			receipt.preparationFailure?.message.trim() ||
				receipt.rejection?.message.trim() ||
				receipt.message?.trim() ||
				(receipt.pending
					? `${operation} is still pending. Retry the original command.`
					: receipt.accepted
						? `${operation} was not durably committed.`
						: `${operation} was rejected. reciept: ${JSON.stringify(receipt, null, 2)}`)
		);
		this.name = 'WorkflowSessionCommandError';
		this.receipt = receipt;
	}
}

export function requireAcceptedWorkflowSessionCommand<T extends WorkflowSessionCommandReceipt>(
	receipt: T,
	operation: string
): T {
	if ((receipt.accepted || receipt.pending) && receipt.committed) {
		return receipt;
	}

	throw new WorkflowSessionCommandError(receipt, operation);
}
