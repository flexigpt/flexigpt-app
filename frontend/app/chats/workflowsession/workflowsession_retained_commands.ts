import type { ContinueTurnCommand, ResolveWaitCommand, UpdateContinuationInputCommand } from '@/spec/session/base';
import type { CommandID, SessionID } from '@/spec/session/base_core';
import type {
	WorkflowPublishExecutionResultCommand,
	WorkflowRemoveTriggerRegistrationCommand,
	WorkflowResolveWaitCommand,
	WorkflowSessionCommandReceipt,
	WorkflowSessionDeleteCommand,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowTriggerRegistrationCommand,
} from '@/spec/session/workflow';

import type { WorkflowSessionManagementAPI } from '@/apis/workflowsession_management';

import type { WorkflowSessionReviewOwner } from '@/chats/workflowsession/workflow_review_types';

export enum WorkflowSessionRetainedCommandKind {
	ContinuationInput = 'continuationInput',
	ContinueTurn = 'continueTurn',
	ResolveTurnWait = 'resolveTurnWait',
	ResolveWorkflowWait = 'resolveWorkflowWait',
	PublishExecutionResult = 'publishExecutionResult',
	RegisterTrigger = 'registerTrigger',
	SetTriggerState = 'setTriggerState',
	RemoveTrigger = 'removeTrigger',
	DeleteSession = 'deleteSession',
}

interface WorkflowSessionRetainedCommandBase {
	kind: WorkflowSessionRetainedCommandKind;
	sessionID: SessionID;
	commandID: CommandID;
	subjectKey?: string;
	draftIdentity?: string;
	savedAt: string;
}

export type WorkflowSessionRetainedCommand =
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.ContinuationInput;
			command: UpdateContinuationInputCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.ContinueTurn;
			command: ContinueTurnCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.ResolveTurnWait;
			command: ResolveWaitCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.ResolveWorkflowWait;
			command: WorkflowResolveWaitCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.PublishExecutionResult;
			command: WorkflowPublishExecutionResultCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.RegisterTrigger;
			command: WorkflowTriggerRegistrationCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.SetTriggerState;
			command: WorkflowSetTriggerRegistrationStateCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.RemoveTrigger;
			command: WorkflowRemoveTriggerRegistrationCommand;
	  })
	| (WorkflowSessionRetainedCommandBase & {
			kind: WorkflowSessionRetainedCommandKind.DeleteSession;
			command: WorkflowSessionDeleteCommand;
	  });

type WorkflowSessionRetainedCommandInput =
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.ContinuationInput }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.ContinueTurn }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.ResolveTurnWait }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.ResolveWorkflowWait }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.PublishExecutionResult }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.RegisterTrigger }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.SetTriggerState }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.RemoveTrigger }>,
			'commandID' | 'savedAt'
	  >
	| Omit<
			Extract<WorkflowSessionRetainedCommand, { kind: WorkflowSessionRetainedCommandKind.DeleteSession }>,
			'commandID' | 'savedAt'
	  >;

interface WorkflowSessionReviewDraft {
	sessionID: SessionID;
	owner: WorkflowSessionReviewOwner;
	waitID: string;
	value: string;
	updatedAt: string;
}

interface WorkflowSessionRetainedState {
	version: 1;
	commands: WorkflowSessionRetainedCommand[];
	reviewDrafts: WorkflowSessionReviewDraft[];
}

interface WorkflowSessionRetainedCommandMatch {
	kind: WorkflowSessionRetainedCommandKind;
	sessionID: SessionID;
	subjectKey?: string;
}

const STORAGE_KEY = 'app.workflowsession.retained-commands.v1';

let cachedState: WorkflowSessionRetainedState | undefined;

function emptyState(): WorkflowSessionRetainedState {
	return {
		version: 1,
		commands: [],
		reviewDrafts: [],
	};
}

function storageAvailable(): boolean {
	return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function readState(): WorkflowSessionRetainedState {
	if (cachedState) {
		return cachedState;
	}

	if (!storageAvailable()) {
		cachedState = emptyState();
		return cachedState;
	}

	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) {
			cachedState = emptyState();
			return cachedState;
		}

		const parsed = JSON.parse(raw) as WorkflowSessionRetainedState;
		cachedState =
			parsed?.version === 1 && Array.isArray(parsed.commands) && Array.isArray(parsed.reviewDrafts)
				? parsed
				: emptyState();
		return cachedState;
	} catch {
		cachedState = emptyState();
		return cachedState;
	}
}

function writeState(next: WorkflowSessionRetainedState): void {
	cachedState = next;

	if (!storageAvailable()) {
		return;
	}

	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Local presentation recovery remains optional when browser storage is unavailable.
	}
}

export function retainWorkflowSessionCommand(
	input: WorkflowSessionRetainedCommandInput
): WorkflowSessionRetainedCommand {
	const entry: WorkflowSessionRetainedCommand = {
		...input,
		commandID: input.command.meta.id,
		savedAt: new Date().toISOString(),
	} as WorkflowSessionRetainedCommand;

	const state = readState();
	writeState({
		...state,
		commands: [
			...state.commands.filter(
				current =>
					current.commandID !== entry.commandID &&
					!(
						current.kind === entry.kind &&
						current.sessionID === entry.sessionID &&
						current.subjectKey === entry.subjectKey
					)
			),
			entry,
		],
	});

	return entry;
}

export function findRetainedWorkflowSessionCommand(
	match: WorkflowSessionRetainedCommandMatch
): WorkflowSessionRetainedCommand | undefined {
	return readState()
		.commands.toReversed()
		.find(
			entry =>
				entry.kind === match.kind &&
				entry.sessionID === match.sessionID &&
				(match.subjectKey === undefined || entry.subjectKey === match.subjectKey)
		);
}

export function removeRetainedWorkflowSessionCommand(commandID: CommandID): void {
	const state = readState();
	const commands = state.commands.filter(command => command.commandID !== commandID);

	if (commands.length === state.commands.length) {
		return;
	}

	writeState({
		...state,
		commands,
	});
}

export function removeRetainedWorkflowSessionCommandsForSession(sessionID: SessionID): void {
	const state = readState();
	const commands = state.commands.filter(command => command.sessionID !== sessionID);
	const reviewDrafts = state.reviewDrafts.filter(draft => draft.sessionID !== sessionID);

	if (commands.length === state.commands.length && reviewDrafts.length === state.reviewDrafts.length) {
		return;
	}

	writeState({
		...state,
		commands,
		reviewDrafts,
	});
}

export function readWorkflowSessionReviewDraft(args: {
	sessionID: SessionID;
	owner: WorkflowSessionReviewOwner;
	waitID: string;
}): string | undefined {
	return readState().reviewDrafts.find(
		draft => draft.sessionID === args.sessionID && draft.owner === args.owner && draft.waitID === args.waitID
	)?.value;
}

export function writeWorkflowSessionReviewDraft(args: {
	sessionID: SessionID;
	owner: WorkflowSessionReviewOwner;
	waitID: string;
	value: string;
}): void {
	const state = readState();
	const next: WorkflowSessionReviewDraft = {
		...args,
		updatedAt: new Date().toISOString(),
	};

	writeState({
		...state,
		reviewDrafts: [
			...state.reviewDrafts.filter(
				draft => !(draft.sessionID === next.sessionID && draft.owner === next.owner && draft.waitID === next.waitID)
			),
			next,
		],
	});
}

export async function executeRetainedWorkflowSessionCommand(
	api: Pick<
		WorkflowSessionManagementAPI,
		| 'updateContinuationInput'
		| 'continueTurn'
		| 'resolveTurnWait'
		| 'resolveWorkflowWait'
		| 'publishExecutionResult'
		| 'registerWorkflowTriggers'
		| 'setTriggerRegistrationState'
		| 'removeTriggerRegistration'
		| 'deleteSession'
	>,
	entry: WorkflowSessionRetainedCommand
): Promise<WorkflowSessionCommandReceipt> {
	switch (entry.kind) {
		case WorkflowSessionRetainedCommandKind.ContinuationInput:
			return api.updateContinuationInput(entry.command);

		case WorkflowSessionRetainedCommandKind.ContinueTurn:
			return api.continueTurn(entry.command);

		case WorkflowSessionRetainedCommandKind.ResolveTurnWait:
			return api.resolveTurnWait(entry.command);

		case WorkflowSessionRetainedCommandKind.ResolveWorkflowWait:
			return api.resolveWorkflowWait(entry.command);

		case WorkflowSessionRetainedCommandKind.PublishExecutionResult:
			return api.publishExecutionResult(entry.command);

		case WorkflowSessionRetainedCommandKind.RegisterTrigger:
			return api.registerWorkflowTriggers(entry.command);

		case WorkflowSessionRetainedCommandKind.SetTriggerState:
			return api.setTriggerRegistrationState(entry.command);

		case WorkflowSessionRetainedCommandKind.RemoveTrigger:
			return api.removeTriggerRegistration(entry.command);

		case WorkflowSessionRetainedCommandKind.DeleteSession:
			return api.deleteSession(entry.command);
	}
}
