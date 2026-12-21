import type { CommandRecoveryService } from '@/apis/sessions/command_recovery';

import type { AppCommandRecord } from '@/appsdk/commands/command';
import type { CommandID, SessionID } from '@/appsdk/sessions/base_core';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';
import { AppCommandOperation } from '@/appsdk/commands/command';

const COMMAND_OPERATIONS: Readonly<Record<string, AppCommandOperation>> = {
	createSession: AppCommandOperation.CreateSession,
	updateSessionConfiguration: AppCommandOperation.UpdateSessionConfiguration,
	renameSession: AppCommandOperation.RenameSession,
	deleteSession: AppCommandOperation.DeleteSession,
	updateContinuationInput: AppCommandOperation.UpdateContinuationInput,
	continueTurn: AppCommandOperation.ContinueTurn,
	executeCalls: AppCommandOperation.ExecuteCalls,
	retryCall: AppCommandOperation.RetryCall,
	skipCall: AppCommandOperation.SkipCall,
	completeCallAsError: AppCommandOperation.CompleteCallAsError,
	resolveTurnWait: AppCommandOperation.ResolveTurnWait,
	setAutomationHold: AppCommandOperation.SetAutomationHold,
	pauseTurn: AppCommandOperation.PauseTurn,
	resumeTurn: AppCommandOperation.ResumeTurn,
	cancelTurn: AppCommandOperation.CancelTurn,
	submit: AppCommandOperation.Submit,
	applySessionPreferencesAndSubmit: AppCommandOperation.ApplySessionPreferencesAndSubmit,
	editAndResend: AppCommandOperation.EditAndResend,
	selectWorkflow: AppCommandOperation.SelectWorkflow,
	setWorkflowDestinationPreferences: AppCommandOperation.SetWorkflowDestinationPreferences,
	registerWorkflowTriggers: AppCommandOperation.RegisterWorkflowTriggers,
	removeTriggerRegistration: AppCommandOperation.RemoveTriggerRegistration,
	setTriggerRegistrationState: AppCommandOperation.SetTriggerRegistrationState,
	acceptTriggerEvent: AppCommandOperation.AcceptTriggerEvent,
	signalExecution: AppCommandOperation.SignalExecution,
	executeWorkItems: AppCommandOperation.ExecuteWorkItems,
	retryWorkItem: AppCommandOperation.RetryWorkItem,
	pauseExecution: AppCommandOperation.PauseExecution,
	resumeExecution: AppCommandOperation.ResumeExecution,
	cancelExecution: AppCommandOperation.CancelExecution,
	resolveWorkflowWait: AppCommandOperation.ResolveWorkflowWait,
	publishExecutionResult: AppCommandOperation.PublishExecutionResult,
	openAppView: AppCommandOperation.OpenAppView,
	executeAppTool: AppCommandOperation.ExecuteAppTool,
	stageAppContext: AppCommandOperation.StageAppContext,
} as const satisfies Record<string, AppCommandOperation>;

function receiptFromRecoveryRecord(record: AppCommandRecord, method: string): WorkflowSessionCommandReceipt {
	if (record.receipt) {
		return record.receipt;
	}

	const error = new Error(
		record.problem?.message ??
			`${method} did not return a backend receipt. Command ${record.commandID} is ${record.state}.`
	);
	error.name = 'WorkflowSessionCommandOutcomeUnknownError';
	throw error;
}

function snapshotArguments(args: unknown[]): unknown[] {
	if (typeof structuredClone === 'function') {
		try {
			return structuredClone(args);
		} catch {
			// Command payloads are normally structured data. Retain the original
			// reference when a payload contains a non-cloneable member.
		}
	}

	return args;
}

function extractCommandInfo(
	method: string,
	args: unknown[]
): { readonly commandID: CommandID; readonly sessionID?: SessionID } {
	if (method === 'selectWorkflow') {
		const meta = args[0] as { id?: unknown } | undefined;
		const sessionID = args[1];
		if (typeof meta?.id !== 'string' || !meta.id) {
			throw new Error('selectWorkflow requires meta.id.');
		}

		return {
			commandID: meta.id,
			sessionID: typeof sessionID === 'string' ? sessionID : undefined,
		};
	}

	const command = args[0] as { meta?: { id?: unknown }; sessionID?: unknown } | undefined;
	const commandID = command?.meta?.id;
	if (typeof commandID !== 'string' || !commandID) {
		throw new Error(`${method} requires meta.id.`);
	}

	return {
		commandID,
		sessionID: typeof command?.sessionID === 'string' ? command.sessionID : undefined,
	};
}

function readProperty(target: IWorkflowSessionAppAPI, property: PropertyKey): unknown {
	const value: unknown = Reflect.get(target, property, target);
	return value;
}

export function createRecoveringSessionAPI(
	delegate: IWorkflowSessionAppAPI,
	recovery: CommandRecoveryService
): IWorkflowSessionAppAPI {
	return new Proxy(delegate, {
		get(target, property, receiver) {
			if (typeof property !== 'string') {
				const value: unknown = Reflect.get(target, property, receiver);
				return value;
			}

			const operation = COMMAND_OPERATIONS[property];
			if (!operation) {
				const value = readProperty(target, property);
				if (typeof value !== 'function') {
					return value;
				}

				return (value as (this: IWorkflowSessionAppAPI, ...args: unknown[]) => unknown).bind(target);
			}

			return (...args: unknown[]) => {
				const info = extractCommandInfo(property, args);
				const retainedArgs = snapshotArguments(args);
				const dispatch = () => {
					const value = readProperty(target, property);
					if (typeof value !== 'function') {
						throw new TypeError(`WorkflowSession.${property} is not callable.`);
					}

					return (
						value as (
							this: IWorkflowSessionAppAPI,
							...dispatchArgs: unknown[]
						) => Promise<WorkflowSessionCommandReceipt>
					).bind(target)(...retainedArgs);
				};

				return recovery
					.executeCommand({
						commandID: info.commandID,
						operation,
						sessionID: info.sessionID,
						dispatch,
					})
					.then(record => receiptFromRecoveryRecord(record, property));
			};
		},
	});
}
