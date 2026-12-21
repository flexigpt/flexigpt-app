import { getErrorMessage } from '@/lib/error_utils';

import type {
	AppCommandOperation,
	AppCommandProblem,
	AppCommandRecord,
	AppCommandRecoveryCapabilities,
} from '@/appsdk/commands/command';
import type { ICommandRecoveryAppAPI } from '@/appsdk/commands/command_recovery_app_interface';
import type { CommandID, SessionID } from '@/appsdk/sessions/base_core';
import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';
import { AppCommandRetention, AppCommandState } from '@/appsdk/commands/command';

interface RetainedCommandEntry {
	record: AppCommandRecord;
	dispatch?: () => Promise<WorkflowSessionCommandReceipt>;
	inFlight?: Promise<AppCommandRecord>;
	listeners: Set<(record: AppCommandRecord) => void>;
}

function newLocalCommandID(): CommandID {
	const cryptoObject = globalThis.crypto as Crypto | undefined;
	if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
		return cryptoObject.randomUUID();
	}

	return `cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function problem(code: string, message: string): AppCommandProblem {
	return { code, message };
}

export class CommandRecoveryService implements ICommandRecoveryAppAPI {
	readonly capabilities: AppCommandRecoveryCapabilities;

	private readonly records = new Map<CommandID, RetainedCommandEntry>();

	constructor(
		private readonly runtimeID: string,
		replaySupportedOperations: readonly AppCommandOperation[]
	) {
		this.capabilities = {
			retention: AppCommandRetention.Memory,
			replaySupportedOperations,
		};
	}

	newCommandID(): CommandID {
		return newLocalCommandID();
	}

	inspect(commandID: CommandID): AppCommandRecord {
		return this.records.get(commandID)?.record ?? this.notRetainedRecord(commandID);
	}

	listUnsettled(): readonly AppCommandRecord[] {
		return [...this.records.values()]
			.map(entry => entry.record)
			.filter(
				record =>
					record.state === AppCommandState.Retained ||
					record.state === AppCommandState.InFlight ||
					record.state === AppCommandState.Pending ||
					record.state === AppCommandState.OutcomeUnknown
			);
	}

	observe(commandID: CommandID, listener: (record: AppCommandRecord) => void): () => void {
		const entry = this.ensureEntry(commandID);
		entry.listeners.add(listener);
		listener(entry.record);

		return () => {
			entry.listeners.delete(listener);
		};
	}

	retrySame(commandID: CommandID): Promise<AppCommandRecord> {
		const entry = this.records.get(commandID);
		if (!entry) {
			return Promise.resolve(this.notRetainedRecord(commandID));
		}
		if (entry.inFlight) {
			return entry.inFlight;
		}
		if (entry.record.state === AppCommandState.Committed || entry.record.state === AppCommandState.Rejected) {
			return Promise.resolve(entry.record);
		}
		if (!entry.dispatch || !this.canReplayOperation(entry.record.operation)) {
			const record: AppCommandRecord = {
				...entry.record,
				state: AppCommandState.FailedBeforeDispatch,
				problem: problem('retry-unavailable', 'The retained command cannot be replayed safely.'),
				canRetrySameCommand: false,
			};
			this.updateEntry(entry, record);
			return Promise.resolve(record);
		}

		return this.run(entry, entry.dispatch);
	}

	release(commandID: CommandID): void {
		const entry = this.records.get(commandID);
		if (!entry) {
			return;
		}

		this.records.delete(commandID);
		const record = this.notRetainedRecord(commandID);
		for (const listener of entry.listeners) {
			try {
				listener(record);
			} catch {
				// A listener failure must not break resource release.
			}
		}
	}

	executeCommand(request: {
		readonly commandID: CommandID;
		readonly operation: AppCommandOperation;
		readonly sessionID?: SessionID;
		readonly dispatch: () => Promise<WorkflowSessionCommandReceipt>;
	}): Promise<AppCommandRecord> {
		const entry = this.ensureEntry(request.commandID);
		if (entry.inFlight) {
			return entry.inFlight;
		}

		entry.dispatch = request.dispatch;
		const canRetry = this.canReplayOperation(request.operation);
		this.updateEntry(entry, {
			...entry.record,
			sessionID: request.sessionID ?? entry.record.sessionID,
			operation: request.operation,
			state: AppCommandState.Retained,
			problem: undefined,
			canRetrySameCommand: canRetry,
		});

		return this.run(entry, request.dispatch);
	}

	recordFailure(request: {
		readonly commandID: CommandID;
		readonly operation?: AppCommandOperation;
		readonly sessionID?: SessionID;
		readonly problem: AppCommandProblem;
	}): AppCommandRecord {
		const entry = this.ensureEntry(request.commandID);
		const record: AppCommandRecord = {
			...entry.record,
			sessionID: request.sessionID ?? entry.record.sessionID,
			operation: request.operation ?? entry.record.operation,
			state: AppCommandState.FailedBeforeDispatch,
			problem: request.problem,
			canRetrySameCommand: false,
		};
		this.updateEntry(entry, record);
		return record;
	}

	dispose(): void {
		this.records.clear();
	}

	private ensureEntry(commandID: CommandID): RetainedCommandEntry {
		let entry = this.records.get(commandID);
		if (!entry) {
			entry = {
				record: this.notRetainedRecord(commandID),
				listeners: new Set(),
			};
			this.records.set(commandID, entry);
		}

		return entry;
	}

	private notRetainedRecord(commandID: CommandID): AppCommandRecord {
		return {
			runtimeID: this.runtimeID,
			commandID,
			state: AppCommandState.NotRetained,
			retention: AppCommandRetention.Memory,
			canRetrySameCommand: false,
		};
	}

	private canReplayOperation(operation: AppCommandOperation | undefined): boolean {
		if (!operation) {
			return false;
		}

		return this.capabilities.replaySupportedOperations.includes(operation);
	}

	private run(
		entry: RetainedCommandEntry,
		dispatch: () => Promise<WorkflowSessionCommandReceipt>
	): Promise<AppCommandRecord> {
		this.updateEntry(entry, {
			...entry.record,
			state: AppCommandState.InFlight,
			problem: undefined,
		});

		const operation = entry.record.operation;
		const inFlight = (async (): Promise<AppCommandRecord> => {
			try {
				const receipt = await dispatch();
				const record = this.recordFromReceipt(entry.record, receipt);
				this.updateEntry(entry, record);
				return record;
			} catch (error) {
				const record: AppCommandRecord = {
					...entry.record,
					state: AppCommandState.OutcomeUnknown,
					problem: problem('dispatch-outcome-unknown', getErrorMessage(error, String(error))),
					canRetrySameCommand: this.canReplayOperation(operation),
				};
				this.updateEntry(entry, record);
				return record;
			}
		})().finally(() => {
			if (entry.inFlight === inFlight) {
				entry.inFlight = undefined;
			}
		});

		entry.inFlight = inFlight;
		return inFlight;
	}

	private recordFromReceipt(current: AppCommandRecord, receipt: WorkflowSessionCommandReceipt): AppCommandRecord {
		const base = {
			...current,
			sessionID: receipt.sessionID ?? current.sessionID,
			receipt,
		};

		if (receipt.rejection) {
			return {
				...base,
				state: AppCommandState.Rejected,
				problem: problem(receipt.rejection.code, receipt.rejection.message),
				canRetrySameCommand: false,
			};
		}

		if (receipt.pending) {
			return {
				...base,
				state: AppCommandState.Pending,
				problem: undefined,
				canRetrySameCommand: this.canReplayOperation(current.operation),
			};
		}

		if (receipt.accepted && receipt.committed) {
			return {
				...base,
				state: AppCommandState.Committed,
				problem: undefined,
				canRetrySameCommand: false,
			};
		}

		if (receipt.accepted && !receipt.committed) {
			return {
				...base,
				state: AppCommandState.Pending,
				problem: undefined,
				canRetrySameCommand: this.canReplayOperation(current.operation),
			};
		}

		return {
			...base,
			state: AppCommandState.OutcomeUnknown,
			problem: problem(
				'protocol-inconsistent-receipt',
				'The backend receipt does not identify a committed, pending, or rejected command.'
			),
			canRetrySameCommand: this.canReplayOperation(current.operation),
		};
	}

	private updateEntry(entry: RetainedCommandEntry, record: AppCommandRecord): void {
		entry.record = record;
		for (const listener of entry.listeners) {
			try {
				listener(record);
			} catch {
				// A listener failure must not break command recovery.
			}
		}
	}
}
