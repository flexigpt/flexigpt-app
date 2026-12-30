import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/spec/workflow';
import {
	requireAcceptedWorkflowSessionCommand,
	SessionDeliveryUnconfirmed,
	WorkflowSessionCommandError,
} from '@/appsdk/sessions/lib/workflow_session_commands';

export interface SessionCommandIdentity {
	sessionID: string;
	commandID: string;
}

export interface RetainedSessionCommand extends SessionCommandIdentity {
	label: string;
	execute: () => Promise<WorkflowSessionCommandReceipt>;
}

export function isDefinitiveCommandRejection(cause: unknown): boolean {
	return cause instanceof WorkflowSessionCommandError && !cause.receipt.accepted && !cause.receipt.pending;
}

function checkReceipt(
	identity: SessionCommandIdentity,
	receipt: WorkflowSessionCommandReceipt,
	label: string
): WorkflowSessionCommandReceipt {
	if (
		receipt.commandID !== identity.commandID ||
		(receipt.sessionID !== undefined && receipt.sessionID !== identity.sessionID)
	) {
		throw new SessionDeliveryUnconfirmed('The command receipt belongs to another Session or command.');
	}

	return requireAcceptedWorkflowSessionCommand(receipt, label);
}

/**
 * Capture an immutable command for an explicit retry.
 *
 * Retained commands can contain user input and attachment references.
 * They must never be persisted into browser storage.
 */
export function retainSessionCommand<T extends { meta: { id: string } }>(
	sessionID: string,
	label: string,
	command: T,
	execute: (command: T) => Promise<WorkflowSessionCommandReceipt>
): RetainedSessionCommand {
	const captured = structuredClone(command);

	return {
		sessionID,
		commandID: captured.meta.id,
		label,
		execute: async () => execute(structuredClone(captured)),
	};
}

export async function executeConfirmedSessionCommand(
	attempt: RetainedSessionCommand
): Promise<WorkflowSessionCommandReceipt> {
	try {
		const receipt = await attempt.execute();
		return checkReceipt(attempt, receipt, attempt.label);
	} catch (cause) {
		if (isDefinitiveCommandRejection(cause)) {
			throw cause;
		}

		throw new SessionDeliveryUnconfirmed(`${attempt.label} could not be confirmed. Check delivery before retrying.`, {
			cause,
		});
	}
}

/**
 * A narrow outcome query. This function never replays a command.
 */
export async function checkSessionCommandDelivery(
	identity: SessionCommandIdentity,
	label: string
): Promise<WorkflowSessionCommandReceipt | undefined> {
	const result = await workflowSessionAppAPI.getSessionCommandOutcome(identity.sessionID, identity.commandID);

	if (result.sessionID !== identity.sessionID || result.commandID !== identity.commandID) {
		throw new SessionDeliveryUnconfirmed('The command outcome belongs to another Session or command.');
	}

	if (!result.found || !result.receipt) {
		return undefined;
	}

	return checkReceipt(identity, result.receipt, label);
}
