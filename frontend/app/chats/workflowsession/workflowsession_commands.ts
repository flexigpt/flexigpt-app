import type { CommandID, SessionCommandMeta, SessionRevision } from '@/spec/session/base_core';
import type {
	UnifiedSessionSnapshot,
	WorkflowCommandMeta,
	WorkflowExecution,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
} from '@/spec/session/workflow';

import { ensureMakeID, getUUIDv7 } from '@/lib/uuid_utils';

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
						: `${operation} was rejected.`)
		);
		this.name = 'WorkflowSessionCommandError';
		this.receipt = receipt;
	}
}

interface WorkflowSessionCommandSettlementOptions {
	pendingTimeoutMS?: number;
	pollIntervalMS?: number;
}

/**
 * Repeats the exact retained command while its receipt is pending.
 * A transport failure is not retried here because its outcome is unknown.
 * This does not cancel an API call or establish durable acceptance.
 */
export async function settleWorkflowSessionCommand(
	operation: () => Promise<WorkflowSessionCommandReceipt>,
	{ pendingTimeoutMS = 15_000, pollIntervalMS = 250 }: WorkflowSessionCommandSettlementOptions = {}
): Promise<WorkflowSessionCommandReceipt> {
	const deadline = Date.now() + Math.max(0, pendingTimeoutMS);

	for (;;) {
		const receipt = await operation();
		const remaining = deadline - Date.now();

		if (!receipt.pending || remaining <= 0) {
			return receipt;
		}

		await new Promise<void>(resolve => {
			globalThis.setTimeout(resolve, Math.min(remaining, Math.max(1, pollIntervalMS)));
		});
	}
}

export function requireAcceptedWorkflowSessionCommand<T extends WorkflowSessionCommandReceipt>(
	receipt: T,
	operation: string
): T {
	if (receipt.accepted && receipt.committed && !receipt.pending) {
		return receipt;
	}

	throw new WorkflowSessionCommandError(receipt, operation);
}
