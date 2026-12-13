import type { CommandID, SessionID, TurnID } from '@/spec/session/base_core';
import type {
	UnifiedSessionReadState,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowExecutionID,
	WorkflowExecutionPresentation,
	WorkflowSessionEvent,
} from '@/spec/session/workflow';

export enum UIWorkflowSessionViewLifecycle {
	Draft = 'draft',
	Ready = 'ready',
	Closing = 'closing',
	Initializing = 'initializing',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
}

export enum UIWorkflowSessionPreferenceScope {
	Execution = 'execution',
	Session = 'session',
}

export enum UIWorkflowSessionLaunchState {
	Armed = 'armed',
	Disarmed = 'disarmed',
}

export enum UIWorkflowSessionAdmissionPhase {
	Preparing = 'preparing',
	Creating = 'creating',
	SavingPreferences = 'savingPreferences',
	Submitting = 'submitting',
	RetryRequired = 'retryRequired',
}

export interface UIWorkflowSessionPendingAdmission {
	commandID: CommandID;
	phase: UIWorkflowSessionAdmissionPhase;
	responseUnknown: boolean;
	preferencesSaved: boolean;
	message?: string;
}

export enum UIWorkflowAdditionalInputState {
	Unavailable = 'unavailable',
	Loading = 'loading',
	NotRequired = 'notRequired',
	Optional = 'optional',
	Defaulted = 'defaulted',
	Edited = 'edited',
	Incomplete = 'incomplete',
	Invalid = 'invalid',
}

export enum UIWorkflowInputOrigin {
	Omitted = 'omitted',
	Default = 'default',
	Edited = 'edited',
}

export enum UIWorkflowJSONType {
	Object = 'object',
	Array = 'array',
	String = 'string',
	Number = 'number',
	Integer = 'integer',
	Boolean = 'boolean',
	Null = 'null',
}

export interface UIWorkflowAdditionalInputValidation {
	state: UIWorkflowAdditionalInputState;
	error?: string;
	invalidProperty?: string;
}

export enum UIWorkflowSessionSnapshotObservationKind {
	Snapshot = 'snapshot',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
	Initializing = 'initializing',
	Closing = 'closing',
	Error = 'error',
}

export interface UIWorkflowSessionSnapshotObservation {
	kind: UIWorkflowSessionSnapshotObservationKind;
	snapshot?: UnifiedSessionSnapshot;
	event?: WorkflowSessionEvent;
	error?: unknown;
	readState?: UnifiedSessionReadState;
	message?: string;
}

export enum UIWorkflowSessionTurnObservationKind {
	Snapshot = 'snapshot',
	Unavailable = 'unavailable',
	Deleted = 'deleted',
	Error = 'error',
}

export interface UIWorkflowSessionTurnObservation {
	kind: UIWorkflowSessionTurnObservationKind;
	snapshot?: UnifiedTurnSnapshot;
	sessionID?: SessionID;
	turnID?: TurnID;
	event?: WorkflowSessionEvent;
	error?: unknown;
}

export enum UIWorkflowExecutionObservationKind {
	Snapshot = 'snapshot',
	Unavailable = 'unavailable',
	Error = 'error',
}

export interface UIWorkflowExecutionObservation {
	kind: UIWorkflowExecutionObservationKind;
	snapshot?: WorkflowExecutionPresentation;
	sessionID?: SessionID;
	executionID?: WorkflowExecutionID;
	event?: WorkflowSessionEvent;
	error?: unknown;
}
