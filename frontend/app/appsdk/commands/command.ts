// appsdk/commands/command.ts

import type { CommandID, SessionID } from '@/appsdk/sessions/base_core';
import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';

/** Existing mutation operations covered by the client command journal. */
export enum AppCommandOperation {
	CreateSession = 'createSession',
	UpdateSessionConfiguration = 'updateSessionConfiguration',
	RenameSession = 'renameSession',
	DeleteSession = 'deleteSession',

	UpdateContinuationInput = 'updateContinuationInput',
	ContinueTurn = 'continueTurn',
	ExecuteCalls = 'executeCalls',
	RetryCall = 'retryCall',
	SkipCall = 'skipCall',
	CompleteCallAsError = 'completeCallAsError',
	ResolveTurnWait = 'resolveTurnWait',
	SetAutomationHold = 'setAutomationHold',
	PauseTurn = 'pauseTurn',
	ResumeTurn = 'resumeTurn',
	CancelTurn = 'cancelTurn',

	Submit = 'submit',
	ApplySessionPreferencesAndSubmit = 'applySessionPreferencesAndSubmit',
	EditAndResend = 'editAndResend',
	SelectWorkflow = 'selectWorkflow',
	SetWorkflowDestinationPreferences = 'setWorkflowDestinationPreferences',

	RegisterWorkflowTriggers = 'registerWorkflowTriggers',
	RemoveTriggerRegistration = 'removeTriggerRegistration',
	SetTriggerRegistrationState = 'setTriggerRegistrationState',
	AcceptTriggerEvent = 'acceptTriggerEvent',
	SignalExecution = 'signalExecution',

	ExecuteWorkItems = 'executeWorkItems',
	RetryWorkItem = 'retryWorkItem',
	PauseExecution = 'pauseExecution',
	ResumeExecution = 'resumeExecution',
	CancelExecution = 'cancelExecution',
	ResolveWorkflowWait = 'resolveWorkflowWait',
	PublishExecutionResult = 'publishExecutionResult',

	OpenAppView = 'openAppView',
	ExecuteAppTool = 'executeAppTool',
	StageAppContext = 'stageAppContext',
}

/** These describe command delivery/admission, not execution completion. */
export enum AppCommandState {
	NotRetained = 'notRetained',
	Retained = 'retained',
	InFlight = 'inFlight',
	Pending = 'pending',
	Committed = 'committed',
	Rejected = 'rejected',
	OutcomeUnknown = 'outcomeUnknown',
	FailedBeforeDispatch = 'failedBeforeDispatch',
}

/** This increment does not introduce a durable frontend outbox. */
export enum AppCommandRetention {
	Memory = 'memory',
}

/** Safe client delivery failure information. */
export interface AppCommandProblem {
	readonly code: string;
	readonly message: string;
}

/**
 * Public command status.
 *
 * Exact transmitted request content is retained privately.
 *
 * Committed requires an accepted and committed existing receipt.
 * Rejected requires a definitive rejection.
 * Pending means the backend reports unfinished admission.
 * OutcomeUnknown must never be treated as rejection.
 *
 * Inconsistent receipts are reported as uncertain/protocol failures rather
 * than converted into a false rejection.
 */
export interface AppCommandRecord {
	readonly runtimeID: string;
	readonly commandID: CommandID;
	readonly sessionID?: SessionID;
	readonly operation?: AppCommandOperation;
	readonly state: AppCommandState;
	readonly retention: AppCommandRetention;
	readonly receipt?: WorkflowSessionCommandReceipt;
	readonly problem?: AppCommandProblem;
	readonly canRetrySameCommand: boolean;
}

/** Replay is enabled only for command families with verified backend semantics. */
export interface AppCommandRecoveryCapabilities {
	readonly retention: AppCommandRetention;
	readonly replaySupportedOperations: readonly AppCommandOperation[];
}
