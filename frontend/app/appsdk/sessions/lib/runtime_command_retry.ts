import { ensureMakeID, getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/spec/workflow';
import { sessionRuntimeDiagnostics } from '@/appsdk/sessions/lib/session_runtime_diagnostics';
import {
	requireAcceptedWorkflowSessionCommand,
	WorkflowSessionCommandError,
} from '@/appsdk/sessions/lib/workflow_session_commands';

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
	sessionRuntimeDiagnostics.setGauge('runtimePendingCommands', pendingCommands.size);
}

/**
 * Replays only the original command after an ambiguous transport outcome.
 *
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
		sessionRuntimeDiagnostics.count('runtimeCommandCoalesced');
		return pending.inFlight;
	}

	const entry = pending;

	sessionRuntimeDiagnostics.count('runtimeCommandAttempts');
	sessionRuntimeDiagnostics.trace('runtime.command.requested', {
		sessionID,
		commandID: entry.command.meta.id,
		operation: label,
	});

	const request = (async () => {
		try {
			const receipt = await execute(entry.command as T);

			sessionRuntimeDiagnostics.count('runtimeCommandReceipts');

			if (receipt.commandID !== entry.command.meta.id || (receipt.sessionID && receipt.sessionID !== sessionID)) {
				throw new Error('The backend returned a command receipt for another session command.');
			}

			const accepted = requireAcceptedWorkflowSessionCommand(receipt, label);

			pendingCommands.delete(key);
			updateGauge();

			sessionRuntimeDiagnostics.trace('runtime.command.accepted', {
				sessionID,
				commandID: receipt.commandID,
				accepted: receipt.accepted,
				pending: receipt.pending,
				committed: receipt.committed,
			});

			return accepted;
		} catch (cause: unknown) {
			const error = cause instanceof Error ? cause : new Error('Workflow session command failed.', { cause });
			const rejected =
				error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;

			if (rejected) {
				pendingCommands.delete(key);
				updateGauge();
				sessionRuntimeDiagnostics.count('runtimeCommandRejected');
			} else {
				sessionRuntimeDiagnostics.count('runtimeCommandUnknownOutcomes');
			}

			sessionRuntimeDiagnostics.reportError('runtime.command.failed', error, {
				sessionID,
				commandID: entry.command.meta.id,
				operation: label,
				definitiveRejection: rejected,
			});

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
