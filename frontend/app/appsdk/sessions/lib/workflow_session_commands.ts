// oxlint-disable max-classes-per-file
import { ensureMakeID, getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { WorkflowSessionCommandMeta, WorkflowSessionCommandReceipt } from '@/appsdk/sessions/spec/workflow';
import { WorkflowSessionCommandRejectionCode } from '@/appsdk/sessions/spec/workflow';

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

/**
 * The owner, state revision, or admission state changed before an action
 * completed. Applications normally suppress this as a normal transition.
 */
export class SessionActionChanged extends Error {
	constructor() {
		super('The available actions changed.');
		this.name = 'SessionActionChanged';
	}
}

export class SessionDeliveryUnconfirmed extends Error {}

export function isSessionActionTransition(cause: unknown): boolean {
	if (cause instanceof SessionActionChanged) {
		return true;
	}

	if (!(cause instanceof WorkflowSessionCommandError)) {
		return false;
	}

	const receipt = cause.receipt;

	return (
		receipt.rejection?.code === WorkflowSessionCommandRejectionCode.Conflict ||
		/^(?:an active foreground turn owns the conversation|an active turn owns this foreground conversation)\.?$/iu.test(
			cause.message.trim()
		)
	);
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
