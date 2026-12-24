import type { SessionID, TurnID } from '@/appsdk/sessions/base_core';
import type {
	UnifiedTurnSnapshot,
	WorkflowExecutionID,
	WorkflowExecutionPresentation,
	WorkflowSessionEvent,
	WorkflowWorkItemID,
} from '@/appsdk/sessions/workflow';

export type UIWorkflowSessionInvalidationReason =
	'invalid-event' | 'listener-failure' | 'listener-detached' | 'listener-reattached';

/**
 * A frontend delivery failure, not a fabricated backend runtime event.
 * An omitted sessionID means that the bridge could not identify the affected
 * Session. Each attached Session must then recover independently.
 */
export interface UIWorkflowSessionInvalidation {
	sessionID?: SessionID;
	reason: UIWorkflowSessionInvalidationReason;
}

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

export function uiSessionResponseKey(
	sessionID: SessionID,
	executionID: WorkflowExecutionID,
	workItemID: WorkflowWorkItemID
): string {
	return `${sessionID}\u0000${executionID}\u0000${workItemID}`;
}
