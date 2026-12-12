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
}

interface WorkflowSessionCommandRetryBase {
	kind: WorkflowSessionCommandRetryKind;
	sessionID: SessionID;
	commandID: CommandID;
	subjectKey?: string;
	draftIdentity?: string;
}

export type WorkflowSessionCommandRetry =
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

export function cacheWorkflowSessionCommandRetry(input: WorkflowSessionCommandRetryInput): WorkflowSessionCommandRetry {
	const entry: WorkflowSessionCommandRetry = {
		...input,
		commandID: input.command.meta.id,
	} as WorkflowSessionCommandRetry;

	for (const [commandID, current] of retriesByCommandID) {
		if (
			current.commandID !== entry.commandID &&
			current.kind === entry.kind &&
			current.sessionID === entry.sessionID &&
			current.subjectKey === entry.subjectKey
		) {
			retriesByCommandID.delete(commandID);
		}
	}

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

export async function executeWorkflowSessionCommandRetry(
	api: WorkflowSessionCommandRetryAPI,
	entry: WorkflowSessionCommandRetry
): Promise<WorkflowSessionCommandReceipt> {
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
		if (error instanceof WorkflowSessionCommandError && !error.receipt.accepted) {
			removeWorkflowSessionCommandRetry(entry.commandID);
		}

		throw error;
	}
}
