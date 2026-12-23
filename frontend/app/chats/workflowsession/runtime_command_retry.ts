import { ensureMakeID, getUUIDv7 } from '@/lib/uuid_utils';

import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';
import {
	requireAcceptedWorkflowSessionCommand,
	WorkflowSessionCommandError,
} from '@/chats/workflowsession/workflow_commands';

interface CommandWithID {
	meta: {
		id: string;
	};
}

interface PendingCommand {
	sessionID: string;
	fingerprint: string;
	command: CommandWithID;
	inFlight?: Promise<WorkflowSessionCommandReceipt>;
}

const MAX_PENDING_COMMANDS = 256;
const pendingCommands = new Map<string, PendingCommand>();

function newCommandID(): string {
	try {
		return getUUIDv7();
	} catch {
		return ensureMakeID();
	}
}

function semanticFingerprint(command: CommandWithID): string {
	const { meta: _meta, ...meaning } = command;
	return JSON.stringify(meaning);
}

/**
 * Retains the original command ID after an ambiguous transport failure.
 * A later retry of the same action sends the original command again.
 *
 * This cache does not poll and does not infer command acceptance. Runtime
 * events remain authoritative for presentation state.
 */
export async function runRuntimeCommand<T extends CommandWithID>(
	sessionID: string,
	subject: string,
	makeCommand: (id: string) => T,
	execute: (command: T) => Promise<WorkflowSessionCommandReceipt>,
	label: string
): Promise<WorkflowSessionCommandReceipt> {
	const key = JSON.stringify([sessionID, subject]);
	let pending = pendingCommands.get(key);
	const proposed = makeCommand(pending?.command.meta.id ?? newCommandID());
	const fingerprint = semanticFingerprint(proposed);

	if (pending && pending.fingerprint !== fingerprint) {
		throw new Error('An earlier attempt for this action has an unknown outcome. Retry that action first.');
	}

	if (!pending) {
		if (pendingCommands.size >= MAX_PENDING_COMMANDS) {
			throw new Error('Too many commands have an unknown outcome. Retry or resolve them before starting more work.');
		}
		pending = {
			sessionID,
			fingerprint,
			command: structuredClone(proposed),
		};
		pendingCommands.set(key, pending);
	}

	if (pending.inFlight) {
		return pending.inFlight;
	}

	const entry = pending;
	const request = (async () => {
		try {
			const receipt = await execute(entry.command as T);
			const accepted = requireAcceptedWorkflowSessionCommand(receipt, label);
			pendingCommands.delete(key);
			return accepted;
		} catch (error) {
			if (error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending) {
				pendingCommands.delete(key);
			}
			throw error;
		}
	})();

	entry.inFlight = request;
	try {
		return await request;
	} finally {
		if (entry.inFlight === request) {
			entry.inFlight = undefined;
		}
	}
}
