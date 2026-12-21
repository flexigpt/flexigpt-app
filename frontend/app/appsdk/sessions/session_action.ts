// appsdk/sessions/session_action.ts

import type { JSONSchema, JSONValue } from '@/appsdk/jsonschema/json';

/** Common meanings for existing backend-offered actions. */
export enum AppRuntimeActionKind {
	Pause = 'pause',
	Resume = 'resume',
	Cancel = 'cancel',
	Execute = 'execute',
	Retry = 'retry',
	Skip = 'skip',
	UseError = 'useError',
	Continue = 'continue',
	Respond = 'respond',
}

/** Explicit scope prevents confusing scheduling control with response control. */
export enum AppRuntimeActionScope {
	Execution = 'execution',
	Response = 'response',
	ToolCall = 'toolCall',
	WorkflowStep = 'workflowStep',
	Request = 'request',
}

/** Existing decision meanings are preserved. */
export enum AppWaitDecision {
	ApproveOnce = 'approveOnce',
	ApproveAlways = 'approveAlways',
	DenyOnce = 'denyOnce',
	DenyAlways = 'denyAlways',
	Continue = 'continue',
	Cancel = 'cancel',
	Execute = 'execute',
	Respond = 'respond',
	Signal = 'signal',
}

/**
 * SDK-local reference to a captured backend action descriptor.
 *
 * It is valid only in the issuing runtime.
 * It is not a server authorization token and must not be persisted by apps.
 */
export interface AppRuntimeActionRef {
	readonly runtimeID: string;
	readonly id: string;
}

/** Backend-derived availability and consequences for one consumer action. */
export interface AppRuntimeAction {
	readonly reference: AppRuntimeActionRef;
	readonly kind: AppRuntimeActionKind;
	readonly scope: AppRuntimeActionScope;
	readonly label: string;
	readonly available: boolean;
	readonly disabledReason?: string;
	readonly consequence?: string;
	readonly inputSchema?: JSONSchema;
	readonly decisions?: readonly AppWaitDecision[];
	readonly supportsResponseContinuation?: boolean;
}

/**
 * Parameters are interpreted according to the captured action.
 *
 * Respond uses decision and optional input.
 * UseError uses errorText.
 * Cancel can use reason.
 * Execute can use continueResponse where advertised.
 *
 * Irrelevant parameters are rejected rather than silently ignored.
 */
export interface AppRuntimeActionRequest {
	readonly action: AppRuntimeActionRef;
	readonly decision?: AppWaitDecision;
	readonly input?: JSONValue;
	readonly errorText?: string;
	readonly reason?: string;
	readonly continueResponse?: boolean;
}
