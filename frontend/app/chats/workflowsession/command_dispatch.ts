import type { WorkflowSessionManagementAPI } from '@/apis/sessions/workflowsession_management';

import type { ContinueTurnCommand, ResolveWaitCommand, UpdateContinuationInputCommand } from '@/appsdk/sessions/base';
import type { CommandID, SessionID } from '@/appsdk/sessions/base_core';
import type {
	WorkflowPublishExecutionResultCommand,
	WorkflowRemoveTriggerRegistrationCommand,
	WorkflowResolveWaitCommand,
	WorkflowSessionCommandReceipt,
	WorkflowSessionDeleteCommand,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSetWorkflowDestinationPreferencesCommand,
	WorkflowTriggerRegistrationCommand,
} from '@/appsdk/sessions/workflow';
import { requireAcceptedWorkflowSessionCommand } from '@/chats/workflowsession/workflow_commands';

/*
 * This file intentionally keeps its existing exported names so current chat
 * controls do not need a large mechanical import migration.
 *
 * It is no longer a retry cache:
 *
 * - No command is stored across calls.
 * - No command is replayed automatically.
 * - No command is polled.
 * - No frontend command identity is retained after a call returns.
 *
 * Backend command ledgers remain the only idempotency and recovery authority.
 */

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

export function cacheWorkflowSessionCommandRetry(input: WorkflowSessionCommandRetryInput): WorkflowSessionCommandRetry {
	return structuredClone({
		...input,
		commandID: input.command.meta.id,
	}) as WorkflowSessionCommandRetry;
}

export function cacheRetainedWorkflowSessionOperation(input: {
	kind: RetainedWorkflowSessionOperationKind;
	sessionID: SessionID;
	commandID: CommandID;
	subjectKey?: string;
	draftIdentity?: string;
	operation: () => Promise<WorkflowSessionCommandReceipt>;
}): WorkflowSessionCommandRetry {
	return {
		kind: input.kind,
		sessionID: input.sessionID,
		commandID: input.commandID,
		subjectKey: input.subjectKey,
		draftIdentity: input.draftIdentity,
		operation: input.operation,
	};
}

/*
 * There is intentionally no retained frontend command state. A missing value
 * means the backend remains authoritative and the UI must observe snapshots.
 */
export function findWorkflowSessionCommandRetry(
	_match: WorkflowSessionCommandRetryMatch
): WorkflowSessionCommandRetry | undefined {
	return undefined;
}

export function removeWorkflowSessionCommandRetry(_commandID: CommandID): void {}

export function removeWorkflowSessionCommandRetriesForSession(_sessionID: SessionID): void {}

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
	return dispatchWorkflowSessionCommandRetry(api, entry);
}

export async function executeAcceptedWorkflowSessionCommandRetry(
	api: WorkflowSessionCommandRetryAPI,
	entry: WorkflowSessionCommandRetry,
	operation: string
): Promise<WorkflowSessionCommandReceipt> {
	const receipt = await executeWorkflowSessionCommandRetry(api, entry);

	return requireAcceptedWorkflowSessionCommand(receipt, operation);
}
