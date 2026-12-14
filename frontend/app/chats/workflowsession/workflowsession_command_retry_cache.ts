import type { ContinueTurnCommand, ResolveWaitCommand, UpdateContinuationInputCommand } from '@/spec/session/base';
import type { CommandID, SessionID } from '@/spec/session/base_core';
import type {
	WorkflowPublishExecutionResultCommand,
	WorkflowRemoveTriggerRegistrationCommand,
	WorkflowResolveWaitCommand,
	WorkflowSessionCommandReceipt,
	WorkflowSessionDeleteCommand,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSetWorkflowDestinationPreferencesCommand,
	WorkflowTriggerRegistrationCommand,
} from '@/spec/session/workflow';

import type { WorkflowSessionManagementAPI } from '@/apis/workflowsession_management';

import {
	requireAcceptedWorkflowSessionCommand,
	settleWorkflowSessionCommand,
	WorkflowSessionCommandError,
} from '@/chats/workflowsession/workflowsession_commands';

export enum WorkflowSessionCommandRetryKind {
	ContinuationInput = 'continuationInput',
	ContinueTurn = 'continueTurn',
	ResolveTurnWait = 'resolveTurnWait',
	ResolveWorkflowWait = 'resolveWorkflowWait',
	PublishExecutionResult = 'publishExecutionResult',
	RegisterTrigger = 'registerTrigger',
	SetTriggerState = 'setTriggerState',
	RemoveTrigger = 'removeTrigger',
	SetWorkflowDestinationPreferences = 'setWorkflowDestinationPreferences',
	DeleteSession = 'deleteSession',
	SelectWorkflow = 'selectWorkflow',
	RenameSession = 'renameSession',
	ExecuteToolCall = 'executeToolCall',
	RetryToolCall = 'retryToolCall',
	ResolveToolCall = 'resolveToolCall',
	ExecuteToolCalls = 'executeToolCalls',
	UpdateContinuationInput = 'updateContinuationInput',
	SetAutomationHold = 'setAutomationHold',
	PauseTurn = 'pauseTurn',
	ResumeTurn = 'resumeTurn',
	CancelTurn = 'cancelTurn',
	PauseExecution = 'pauseExecution',
	ResumeExecution = 'resumeExecution',
	CancelExecution = 'cancelExecution',
	ExecuteWorkItems = 'executeWorkItems',
	RetryWorkItem = 'retryWorkItem',
	OpenAppView = 'openAppView',
	ExecuteAppTool = 'executeAppTool',
	StageAppContext = 'stageAppContext',
}

interface WorkflowSessionCommandRetryBase<
	TKind extends WorkflowSessionCommandRetryKind = WorkflowSessionCommandRetryKind,
> {
	kind: TKind;
	sessionID: SessionID;
	commandID: CommandID;
	subjectKey?: string;
	draftIdentity?: string;
	continueAfterStaging?: boolean;
}

type RetainedWorkflowSessionOperationKind = Exclude<
	WorkflowSessionCommandRetryKind,
	| WorkflowSessionCommandRetryKind.ContinuationInput
	| WorkflowSessionCommandRetryKind.ContinueTurn
	| WorkflowSessionCommandRetryKind.ResolveTurnWait
	| WorkflowSessionCommandRetryKind.ResolveWorkflowWait
	| WorkflowSessionCommandRetryKind.PublishExecutionResult
	| WorkflowSessionCommandRetryKind.RegisterTrigger
	| WorkflowSessionCommandRetryKind.SetTriggerState
	| WorkflowSessionCommandRetryKind.RemoveTrigger
	| WorkflowSessionCommandRetryKind.SetWorkflowDestinationPreferences
	| WorkflowSessionCommandRetryKind.DeleteSession
>;

interface RetainedWorkflowSessionOperationRetry extends WorkflowSessionCommandRetryBase<RetainedWorkflowSessionOperationKind> {
	operation: () => Promise<WorkflowSessionCommandReceipt>;
}

export type WorkflowSessionCommandRetry =
	| RetainedWorkflowSessionOperationRetry
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.ContinuationInput;
			command: UpdateContinuationInputCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.ContinueTurn;
			command: ContinueTurnCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.ResolveTurnWait;
			command: ResolveWaitCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.ResolveWorkflowWait;
			command: WorkflowResolveWaitCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.PublishExecutionResult;
			command: WorkflowPublishExecutionResultCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.RegisterTrigger;
			command: WorkflowTriggerRegistrationCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.SetTriggerState;
			command: WorkflowSetTriggerRegistrationStateCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.RemoveTrigger;
			command: WorkflowRemoveTriggerRegistrationCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.SetWorkflowDestinationPreferences;
			command: WorkflowSetWorkflowDestinationPreferencesCommand;
	  })
	| (WorkflowSessionCommandRetryBase & {
			kind: WorkflowSessionCommandRetryKind.DeleteSession;
			command: WorkflowSessionDeleteCommand;
	  });

export type WorkflowSessionCommandRetryInput =
	| Omit<Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.ContinuationInput }>, 'commandID'>
	| Omit<Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.ContinueTurn }>, 'commandID'>
	| Omit<Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.ResolveTurnWait }>, 'commandID'>
	| Omit<
			Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.ResolveWorkflowWait }>,
			'commandID'
	  >
	| Omit<
			Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.PublishExecutionResult }>,
			'commandID'
	  >
	| Omit<Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.RegisterTrigger }>, 'commandID'>
	| Omit<Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.SetTriggerState }>, 'commandID'>
	| Omit<Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.RemoveTrigger }>, 'commandID'>
	| Omit<
			Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.SetWorkflowDestinationPreferences }>,
			'commandID'
	  >
	| Omit<Extract<WorkflowSessionCommandRetry, { kind: WorkflowSessionCommandRetryKind.DeleteSession }>, 'commandID'>;

interface WorkflowSessionCommandRetryMatch {
	kind: WorkflowSessionCommandRetryKind;
	sessionID: SessionID;
	subjectKey?: string;
}

type WorkflowSessionCommandRetryAPI = Pick<
	WorkflowSessionManagementAPI,
	| 'updateContinuationInput'
	| 'continueTurn'
	| 'resolveTurnWait'
	| 'resolveWorkflowWait'
	| 'publishExecutionResult'
	| 'registerWorkflowTriggers'
	| 'setTriggerRegistrationState'
	| 'removeTriggerRegistration'
	| 'setWorkflowDestinationPreferences'
	| 'deleteSession'
>;

/*
 * Retry values exist only while this renderer process is alive. Backend command
 * durability and recovery remain authoritative after navigation or restart.
 */
const retriesByCommandID = new Map<CommandID, WorkflowSessionCommandRetry>();
const runningByCommandID = new Map<CommandID, Promise<WorkflowSessionCommandReceipt>>();

export function cacheWorkflowSessionCommandRetry(input: WorkflowSessionCommandRetryInput): WorkflowSessionCommandRetry {
	for (const current of retriesByCommandID.values()) {
		if (
			current.commandID === input.command.meta.id ||
			(current.kind === input.kind && current.sessionID === input.sessionID && current.subjectKey === input.subjectKey)
		) {
			return current;
		}
	}

	const entry: WorkflowSessionCommandRetry = structuredClone({
		...input,
		commandID: input.command.meta.id,
	});

	retriesByCommandID.set(entry.commandID, entry);
	return entry;
}

/**
 * Retains an exact process-local command closure for controls whose command
 * type is not otherwise represented by the legacy typed retry union.
 *
 * The request value and command ID are captured before dispatch. The backend
 * command ledger remains authoritative after process restart.
 */
export function cacheRetainedWorkflowSessionOperation(input: {
	kind: RetainedWorkflowSessionOperationKind;
	sessionID: SessionID;
	commandID: CommandID;
	subjectKey?: string;
	draftIdentity?: string;
	operation: () => Promise<WorkflowSessionCommandReceipt>;
}): WorkflowSessionCommandRetry {
	for (const current of retriesByCommandID.values()) {
		if (
			current.commandID === input.commandID ||
			(current.kind === input.kind && current.sessionID === input.sessionID && current.subjectKey === input.subjectKey)
		) {
			return current;
		}
	}

	const entry: RetainedWorkflowSessionOperationRetry = {
		kind: input.kind,
		sessionID: input.sessionID,
		commandID: input.commandID,
		subjectKey: input.subjectKey,
		draftIdentity: input.draftIdentity,
		operation: input.operation,
	};
	retriesByCommandID.set(entry.commandID, entry);
	return entry;
}

export function findWorkflowSessionCommandRetry(
	match: WorkflowSessionCommandRetryMatch
): WorkflowSessionCommandRetry | undefined {
	return [...retriesByCommandID.values()]
		.toReversed()
		.find(
			entry =>
				entry.kind === match.kind &&
				entry.sessionID === match.sessionID &&
				(match.subjectKey === undefined || entry.subjectKey === match.subjectKey)
		);
}

export function removeWorkflowSessionCommandRetry(commandID: CommandID): void {
	retriesByCommandID.delete(commandID);
}

export function removeWorkflowSessionCommandRetriesForSession(sessionID: SessionID): void {
	for (const [commandID, entry] of retriesByCommandID) {
		if (entry.sessionID === sessionID) {
			retriesByCommandID.delete(commandID);
		}
	}
}

async function dispatchWorkflowSessionCommandRetry(
	api: WorkflowSessionCommandRetryAPI,
	entry: WorkflowSessionCommandRetry
): Promise<WorkflowSessionCommandReceipt> {
	if ('operation' in entry) {
		return entry.operation();
	}

	switch (entry.kind) {
		case WorkflowSessionCommandRetryKind.ContinuationInput:
			return api.updateContinuationInput(entry.command);

		case WorkflowSessionCommandRetryKind.ContinueTurn:
			return api.continueTurn(entry.command);

		case WorkflowSessionCommandRetryKind.ResolveTurnWait:
			return api.resolveTurnWait(entry.command);

		case WorkflowSessionCommandRetryKind.ResolveWorkflowWait:
			return api.resolveWorkflowWait(entry.command);

		case WorkflowSessionCommandRetryKind.PublishExecutionResult:
			return api.publishExecutionResult(entry.command);

		case WorkflowSessionCommandRetryKind.RegisterTrigger:
			return api.registerWorkflowTriggers(entry.command);

		case WorkflowSessionCommandRetryKind.SetTriggerState:
			return api.setTriggerRegistrationState(entry.command);

		case WorkflowSessionCommandRetryKind.RemoveTrigger:
			return api.removeTriggerRegistration(entry.command);

		case WorkflowSessionCommandRetryKind.SetWorkflowDestinationPreferences:
			return api.setWorkflowDestinationPreferences(entry.command);

		case WorkflowSessionCommandRetryKind.DeleteSession:
			return api.deleteSession(entry.command);
	}
}

export function executeWorkflowSessionCommandRetry(
	api: WorkflowSessionCommandRetryAPI,
	entry: WorkflowSessionCommandRetry
): Promise<WorkflowSessionCommandReceipt> {
	const existing = runningByCommandID.get(entry.commandID);
	if (existing) {
		return existing;
	}

	const pending = settleWorkflowSessionCommand(() => dispatchWorkflowSessionCommandRetry(api, entry));
	const running = pending.finally(() => {
		if (runningByCommandID.get(entry.commandID) === running) {
			runningByCommandID.delete(entry.commandID);
		}
	});

	runningByCommandID.set(entry.commandID, running);
	return running;
}

export async function executeAcceptedWorkflowSessionCommandRetry(
	api: WorkflowSessionCommandRetryAPI,
	entry: WorkflowSessionCommandRetry,
	operation: string
): Promise<WorkflowSessionCommandReceipt> {
	const receipt = await executeWorkflowSessionCommandRetry(api, entry);

	try {
		const accepted = requireAcceptedWorkflowSessionCommand(receipt, operation);
		removeWorkflowSessionCommandRetry(entry.commandID);
		return accepted;
	} catch (error) {
		if (error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending) {
			removeWorkflowSessionCommandRetry(entry.commandID);
		}

		throw error;
	}
}
