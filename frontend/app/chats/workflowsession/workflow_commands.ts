// oxlint-disable max-classes-per-file
import type { WorkflowSessionCommandMeta, WorkflowSessionCommandReceipt } from '@/appsdk/sessions/spec/workflow';
import { ensureMakeID, getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import { WorkflowSessionCommandRejectionCode } from '@/appsdk/sessions/spec/workflow';

import { chatDiagnostics } from '@/chats/lib/chat_diagnostics';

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

/** A control lost its owner or admission before the click could finish. */
export class ChatActionChanged extends Error {
	constructor() {
		super('The available actions changed.');
		this.name = 'ChatActionChanged';
	}
}

export class ChatDeliveryUnconfirmed extends Error {}

export function isChatActionTransition(cause: unknown): boolean {
	if (cause instanceof ChatActionChanged) {
		return true;
	}
	if (!(cause instanceof WorkflowSessionCommandError)) {
		return false;
	}
	const receipt = cause.receipt;
	return (
		receipt.rejection?.code === WorkflowSessionCommandRejectionCode.Conflict ||
		// Older generic rejection receipts, including the supplied trace.
		/^(?:an active foreground turn owns the conversation|an active turn owns this foreground conversation)\.?$/iu.test(
			cause.message.trim()
		)
	);
}

const reported = new WeakSet<Error>();

export function reportChatFailure(
	event: string,
	cause: unknown,
	fields?: Parameters<typeof chatDiagnostics.reportError>[2]
): Error {
	const error = cause instanceof Error ? cause : new Error('Chat request failed.', { cause });
	if (!isChatActionTransition(error) && !reported.has(error)) {
		reported.add(error);
		chatDiagnostics.reportError(event, error, fields);
	}
	return error;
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
