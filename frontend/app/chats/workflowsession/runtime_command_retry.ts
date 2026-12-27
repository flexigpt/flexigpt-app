import { countChatDebugEvent, setChatDebugGauge } from '@/lib/chat_debug_trace';
import { chatTrace } from '@/lib/chat_trace';

import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/spec/workflow';
import { ensureMakeID, getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import {
	reportChatFailure,
	requireAcceptedWorkflowSessionCommand,
	WorkflowSessionCommandError,
} from '@/chats/workflowsession/workflow_commands';

interface CommandWithID {
	meta: { id: string };
}

interface PendingCommand {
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

function updateGauge(): void {
	setChatDebugGauge('runtimePendingCommands', pendingCommands.size);
}

/**
 * Replays only the original command after an ambiguous outcome.
 * It performs no Session read and makes no optimistic runtime-state update.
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
		throw new Error('An earlier attempt for this action has an unknown outcome. Retry the original action first.');
	}

	if (!pending) {
		if (pendingCommands.size >= MAX_PENDING_COMMANDS) {
			throw new Error('Too many commands have an unknown outcome. Resolve earlier attempts before starting more work.');
		}
		pending = {
			fingerprint,
			command: structuredClone(proposed),
		};
		pendingCommands.set(key, pending);
		updateGauge();
	}

	if (pending.inFlight) {
		countChatDebugEvent('runtimeCommandCoalesced');
		return pending.inFlight;
	}

	const entry = pending;
	countChatDebugEvent('runtimeCommandAttempts');
	chatTrace('runtime.command.requested', {
		sessionID,
		commandID: entry.command.meta.id,
		operation: label,
	});

	const request = (async () => {
		try {
			const receipt = await execute(entry.command as T);
			countChatDebugEvent('runtimeCommandReceipts');

			if (receipt.commandID !== entry.command.meta.id || (receipt.sessionID && receipt.sessionID !== sessionID)) {
				throw new Error('The backend returned a command receipt for another command or conversation.');
			}

			const accepted = requireAcceptedWorkflowSessionCommand(receipt, label);
			pendingCommands.delete(key);
			updateGauge();
			chatTrace('runtime.command.accepted', {
				sessionID,
				commandID: receipt.commandID,
				accepted: receipt.accepted,
				pending: receipt.pending,
				committed: receipt.committed,
			});
			return accepted;
		} catch (error) {
			const rejected =
				error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;

			if (rejected) {
				pendingCommands.delete(key);
				updateGauge();
				countChatDebugEvent('runtimeCommandRejected');
			} else {
				countChatDebugEvent('runtimeCommandUnknownOutcomes');
			}

			throw reportChatFailure('runtime.command.failed', error, {
				sessionID,
				commandID: entry.command.meta.id,
				operation: label,
				definitiveRejection: rejected,
			});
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
