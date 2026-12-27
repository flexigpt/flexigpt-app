import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type { WorkflowExecutionID, WorkflowWorkItemID } from '@/appsdk/sessions/spec/workflow';

type UIWorkflowSessionInvalidationReason =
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

export function uiSessionResponseKey(
	sessionID: SessionID,
	executionID: WorkflowExecutionID,
	workItemID: WorkflowWorkItemID
): string {
	return `${sessionID}\u0000${executionID}\u0000${workItemID}`;
}

/**
 * Tool call IDs are scoped to their owning Base Turn. This public key is
 * therefore composite and must be used for approvals and attention state.
 */
export function uiSessionToolCallKey(
	sessionID: SessionID,
	executionID: WorkflowExecutionID,
	workItemID: WorkflowWorkItemID,
	callID: string
): string {
	return `${uiSessionResponseKey(sessionID, executionID, workItemID)}\u0000${callID}`;
}
