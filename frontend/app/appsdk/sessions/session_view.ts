// appsdk/sessions/session_view.ts

import type { AppContentBlock, AppReasoningText } from '@/appsdk/contexts/app_content';
import type { AttachmentHandle } from '@/appsdk/contexts/attachment';
import type { JSONSchema, JSONValue } from '@/appsdk/jsonschema/json';
import type { InferenceUsage } from '@/appsdk/models/inference';
import type {
	OperationResolutionSummary,
	SessionConfiguration,
	SessionMessageRole,
	SessionTurnState,
} from '@/appsdk/sessions/base';
import type {
	AppInstanceID,
	MessageID,
	ModelOperationID,
	SessionID,
	SessionRevision,
	ToolCallID,
	ToolResultID,
	TurnID,
} from '@/appsdk/sessions/base_core';
import type { SessionToolCallSource, SessionToolResultKind } from '@/appsdk/sessions/base_tool';
import type { AppRuntimeAction } from '@/appsdk/sessions/session_action';
import type {
	WorkflowExecutionID,
	WorkflowExecutionProgress,
	WorkflowExecutionState,
} from '@/appsdk/sessions/workflow';
import type { WorkflowSelectionRequest } from '@/appsdk/sessions/workflow_base';

/** Safe read failure information without a raw transport exception. */
export interface AppViewProblem {
	readonly code: string;
	readonly message: string;
}

/** Temporary read failure must not be interpreted as deletion. */
export enum AppSessionViewState {
	Available = 'available',
	Initializing = 'initializing',
	Closing = 'closing',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
}

/** Common output lifecycle for rendering. */
export enum AppOutputState {
	Unknown = 'unknown',
	Pending = 'pending',
	Streaming = 'streaming',
	Completed = 'completed',
	Incomplete = 'incomplete',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

/** Identifies an existing Session-owned embedded application. */
export interface AppEmbeddedReference {
	readonly sessionID: SessionID;
	readonly turnID: TurnID;
	readonly appInstanceID: AppInstanceID;
	readonly displayName: string;
}

/** Common Tool activity states. These do not authorize execution. */
export enum AppToolState {
	Pending = 'pending',
	Running = 'running',
	Waiting = 'waiting',
	Succeeded = 'succeeded',
	Failed = 'failed',
	Skipped = 'skipped',
	Blocked = 'blocked',
	Uncertain = 'uncertain',
	Cancelled = 'cancelled',
}

/** The selected runtime result, not a result inferred from array order. */
export interface AppToolResultView {
	readonly resultID: ToolResultID;
	readonly callID: ToolCallID;
	readonly kind: SessionToolResultKind;
	readonly displayName: string;
	readonly content: readonly AppContentBlock[];
	readonly structured?: JSONValue;
	readonly embeddedApp?: AppEmbeddedReference;
	readonly problem?: AppViewProblem;
	readonly createdAt: string;
}

/**
 * Normalized Tool-call facts.
 *
 * Available actions come from backend descriptors.
 * automatic and source are recorded facts, not permission to execute.
 */
export interface AppToolCallView {
	readonly callID: ToolCallID;
	readonly displayName: string;
	readonly description?: string;
	readonly arguments?: JSONValue;
	readonly state: AppToolState;
	readonly automatic?: boolean;
	readonly providerManaged?: boolean;
	readonly source?: SessionToolCallSource;
	readonly selectedResult?: AppToolResultView;
	readonly actions: readonly AppRuntimeAction[];
	readonly problem?: AppViewProblem;
}

/** Distinguishes a recorded message from an operation-output projection. */
export enum AppMessageSource {
	Transcript = 'transcript',
	OperationOutput = 'operationOutput',
}

/**
 * Common consumer message.
 *
 * key is a stable rendering identity.
 * messageID exists only when an authoritative message record exists.
 *
 * The adapter handles streaming, terminal partial output, and deduplication.
 * Apps do not manufacture stream-placeholder identities.
 */
export interface AppMessageView {
	readonly key: string;
	readonly source: AppMessageSource;
	readonly messageID?: MessageID;
	readonly operationID?: ModelOperationID;
	readonly turnID?: TurnID;
	readonly executionID?: WorkflowExecutionID;

	readonly role: SessionMessageRole;
	readonly state: AppOutputState;
	readonly createdAt: string;
	readonly content: readonly AppContentBlock[];
	readonly reasoning: readonly AppReasoningText[];

	readonly attachments: readonly AttachmentHandle[];
	readonly toolCalls: readonly AppToolCallView[];
	readonly toolResults: readonly AppToolResultView[];

	readonly configuration?: OperationResolutionSummary;
	readonly usage?: InferenceUsage;
	readonly problem?: AppViewProblem;
}

/** Human-attention categories independent of internal wait ownership. */
export enum AppAttentionKind {
	Approval = 'approval',
	ManualExecution = 'manualExecution',
	UserInput = 'userInput',
	Authentication = 'authentication',
	Configuration = 'configuration',
	ContinuationReview = 'continuationReview',
	Recovery = 'recovery',
}

/**
 * One logical request appears once.
 *
 * Existing wait relations are used to remove duplicate representations.
 * Informational dependencies are not human requests unless an explicit
 * response is offered.
 */
export interface AppAttentionItem {
	readonly key: string;
	readonly kind: AppAttentionKind;
	readonly title: string;
	readonly summary?: JSONValue;
	readonly inputSchema?: JSONSchema;
	readonly workflowDisplayName?: string;
	readonly participantDisplayName?: string;
	readonly createdAt: string;
	readonly expiresAt?: string;
	readonly actions: readonly AppRuntimeAction[];
}

/**
 * Existing structured execution result, normalized once at the boundary.
 *
 * present=false means no result.
 * value=null is a present JSON value.
 * Text is not automatically parsed as JSON.
 */
export interface AppExecutionResultView {
	readonly present: boolean;
	readonly value?: JSONValue;
	readonly content: readonly AppContentBlock[];
}

/** Common execution information without interpreter frames or raw work records. */
export interface AppExecutionView {
	readonly sessionID: SessionID;
	readonly executionID: WorkflowExecutionID;
	readonly revision: SessionRevision;
	readonly state: WorkflowExecutionState;
	readonly displayName: string;
	readonly description?: string;
	readonly foreground: boolean;
	readonly progress: WorkflowExecutionProgress;
	readonly result: AppExecutionResultView;
	readonly responseIDs: readonly TurnID[];
	readonly actions: readonly AppRuntimeAction[];
	readonly attention: readonly AppAttentionItem[];
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly problem?: AppViewProblem;
}

/** Read-only summary of accepted staged continuation input. */
export interface AppContinuationView {
	readonly revision: SessionRevision;
	readonly unconsumed: boolean;
	readonly text?: string;
	readonly attachments: readonly AttachmentHandle[];
	readonly appContextUpdateCount: number;
	readonly configuration?: SessionConfiguration;
}

/** One response, including an authorized private participant response. */
export interface AppResponseView {
	readonly sessionID: SessionID;
	readonly turnID: TurnID;
	readonly state: SessionTurnState;
	readonly isolated: boolean;
	readonly processing: boolean;
	readonly configuration: SessionConfiguration;
	readonly continuation: AppContinuationView;
	readonly messages: readonly AppMessageView[];
	readonly toolCalls: readonly AppToolCallView[];
	readonly attention: readonly AppAttentionItem[];
	readonly actions: readonly AppRuntimeAction[];
}

/**
 * Normal application Session view.
 *
 * It excludes provider protocol unions, command ledgers, interpreter frames,
 * and backend runtime configuration.
 *
 * Chat-specific message placement, footers, tabs, scrolling, and drafts remain
 * presentation concerns.
 */
export interface AppSessionView {
	readonly sessionID: SessionID;
	readonly title: string;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly configuration: SessionConfiguration;
	readonly workflowSelection?: WorkflowSelectionRequest;
	readonly foregroundExecutionID?: WorkflowExecutionID;

	readonly processing: boolean;
	readonly needsAttention: boolean;
	readonly messages: readonly AppMessageView[];
	readonly executions: readonly AppExecutionView[];
	readonly attention: readonly AppAttentionItem[];
	readonly actions: readonly AppRuntimeAction[];
}

/** Closing and initializing reads can include a usable historical view. */
export interface AppSessionViewRead {
	readonly state: AppSessionViewState;
	readonly view?: AppSessionView;
	readonly message?: string;
}

/** Failed observation reads are distinct from authoritative deletion. */
export enum AppViewObservationKind {
	Snapshot = 'snapshot',
	Unavailable = 'unavailable',
	Deleted = 'deleted',
	Error = 'error',
}

/** Snapshot requires value. Error requires problem. */
export interface AppViewObservation<T> {
	readonly kind: AppViewObservationKind;
	readonly value?: T;
	readonly problem?: AppViewProblem;
}
