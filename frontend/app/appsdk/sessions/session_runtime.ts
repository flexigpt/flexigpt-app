import type {
	ConversationBoundary,
	ConversationMessage,
	ConversationProjection,
	SessionConfiguration,
	SessionRuntimeEventKind,
	SessionTurnState,
	TurnOutcome,
	UserInput,
} from '@/appsdk/sessions/base';
import type { MessageID, SessionID, SessionOpaqueJSON, SessionRevision } from '@/appsdk/sessions/base_core';
import type { SessionToolCall, TurnWait } from '@/appsdk/sessions/base_tool';
import type {
	WorkflowActionAuthority,
	WorkflowActionDescriptor,
	WorkflowActivity,
	WorkflowClosing,
	WorkflowExecutionPresentation,
	WorkflowSelection,
	WorkflowSessionInitialization,
	WorkflowStepOutcome,
	WorkflowStepOutcomeProjection,
	WorkflowSubmissionLimits,
	WorkflowTriggerRegistrationPresentation,
	WorkflowWaitPresentation,
	WorkflowWorkItemPresentation,
} from '@/appsdk/sessions/workflow';
import type {
	WorkflowDestinationOverride,
	WorkflowDestinationPreferenceSet,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/workflow_base';
import type {
	WorkflowResponseAppPresentation,
	WorkflowResponseAppToolResult,
} from '@/appsdk/sessions/workflow_response';

export type SessionRuntimeExecutionID = string;
export type SessionRuntimeWorkItemID = string;

/**
 * SessionRuntimeReadState describes the result of one explicit public Session
 * read. Runtime events must not trigger this read during normal operation.
 */
export enum SessionRuntimeReadState {
	Available = 'available',
	Initializing = 'initializing',
	Closing = 'closing',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
}

/**
 * SessionComposerConfigurationPresentation contains safe, durable Composer
 * selection state. It intentionally excludes opaque Session metadata because
 * Composer restoration does not require it and metadata can be application
 * private.
 */
export interface SessionComposerConfigurationPresentation {
	configuration: SessionConfiguration;
}

/**
 * SessionRuntimeOperationError is the public operation error shape used by
 * response presentation and completion events.
 */
export interface SessionRuntimeOperationError {
	code: string;
	message: string;
}

/**
 * SessionRuntimeResponseDeltaEventData is one provider stream callback
 * projected through the owning Workflow WorkItem. Event kind identifies text
 * versus thinking.
 */
export interface SessionRuntimeResponseDeltaEventData {
	text: string;
	/**
	 * ByteOffset is the UTF-8 byte offset within this response's text or
	 * thinking stream. Each stream has its own offsets.
	 */
	byteOffset: number;
}

/**
 * SessionRuntimeResponseCompletedEventData is the complete user-visible
 * response. Text and Thinking replace locally accumulated delta buffers.
 * Provider protocol output and attachment representation content are not
 * included.
 */
export interface SessionRuntimeResponseCompletedEventData {
	messageID?: MessageID;
	messageStatus?: string;
	text: string;
	thinking?: string;
	usable: boolean;
	error?: SessionRuntimeOperationError;
	toolCallIDs?: string[];
}

/**
 * SessionRuntimeResponseContinuationPresentation is the currently staged
 * continuation input for one response. Attachment handles are preserved, but
 * command-only attachment references and provider replay data are excluded.
 */
export interface SessionRuntimeResponseContinuationPresentation {
	revision: SessionRevision;
	consumedRevision?: SessionRevision;
	text?: string;
	attachments?: UserInput['attachments'];
	appContext?: UserInput['appContext'];
	defaults?: SessionConfiguration;
	updatedAt?: string;
}

/**
 * SessionRuntimeResponsePresentation is the public state of one response
 * WorkItem.
 *
 * A response is internally executed by BaseSession, but callers use only the
 * Workflow Execution and WorkItem identities. It deliberately excludes Base
 * Turn IDs, provider protocol values, attachment content, Tool binding data,
 * and rich binary Tool output.
 */
export interface SessionRuntimeResponsePresentation {
	executionID: SessionRuntimeExecutionID;
	workItemID: SessionRuntimeWorkItemID;
	/**
	 * Identifies the operation represented by text, thinking, and messageID.
	 * Older backends can omit it. In that case the UI also uses the stored
	 * message's modelOperationID.
	 */
	responseID?: string;
	revision: SessionRevision;
	responseSequence: number;
	state: SessionTurnState;
	messageID?: MessageID;
	status?: string;
	text?: string;
	thinking?: string;
	error?: SessionRuntimeOperationError;
	continuation: SessionRuntimeResponseContinuationPresentation;
	toolCalls?: SessionToolCall[];
	waits?: TurnWait[];
	outcome?: TurnOutcome;
}

/**
 * SessionRuntimeWorkflowWaitPresentation is the safe review projection for a
 * Workflow wait. It excludes private wait bindings and accepted payloads.
 */
export type SessionRuntimeWorkflowWaitPresentation = WorkflowWaitPresentation;
export type SessionRuntimeWorkItemPresentation = WorkflowWorkItemPresentation;
export type SessionRuntimeStepOutcome = WorkflowStepOutcome;
export type SessionRuntimeStepOutcomeProjection = WorkflowStepOutcomeProjection;

/**
 * SessionRuntimeExecutionPresentation is the public incremental execution
 * view. It contains presentation state, not a raw Workflow Execution graph.
 */
export type SessionRuntimeExecutionPresentation = WorkflowExecutionPresentation;

export interface SessionRuntimeTimelineItem {
	kind: string;
	occurredAtUnixMilli: number;
	tieBreaker: string;
	message?: ConversationMessage;
	activity?: WorkflowActivity;
}

export interface SessionRuntimePresentation {
	authorityBoundary: WorkflowActionAuthority;
	timeline: SessionRuntimeTimelineItem[];
	executions: SessionRuntimeExecutionPresentation[];
	responses: SessionRuntimeResponsePresentation[];
	apps: WorkflowResponseAppPresentation[];
	actions: WorkflowActionDescriptor[];
}

/**
 * SessionRuntimeEventState is lightweight Session state included with each
 * Workflow event. It is not a Session snapshot and contains no attachment
 * representation content.
 */
export interface SessionRuntimeEventState {
	revision: SessionRevision;
	workflowRevision: SessionRevision;
	conversationRevision: SessionRevision;
	conversationEpoch: SessionRevision;
	title?: string;
	selection?: WorkflowSelection;
	initialization?: WorkflowSessionInitialization;
	closing?: WorkflowClosing;
	foregroundExecutionID?: SessionRuntimeExecutionID;
	composerConfiguration?: SessionComposerConfigurationPresentation;
}

/**
 * SessionRuntimeEvent is the typed Wails event emitted by
 * `workflow-session:event`.
 *
 * `eventStreamID` changes when Workflow Runtime restarts. `eventSequence` is
 * contiguous per Session for public delivery. A gap or resyncRequired
 * requires a new public Session snapshot.
 *
 * `sequence`, `sessionEventSequence`, and `responseSequence` are state
 * cursors, not contiguous public delivery counters.
 */
export interface SessionRuntimeEvent {
	sessionID: SessionID;
	executionID?: SessionRuntimeExecutionID;
	workItemID?: SessionRuntimeWorkItemID;
	/** Changes when Workflow Runtime restarts. */
	eventStreamID: string;
	/** Contiguous per Session public delivery sequence. */
	eventSequence: number;
	sequence: number;
	sessionEventSequence?: number;
	responseSequence?: number;
	/** Identifies one model operation or retry inside the response. */
	responseID?: string;
	kind: SessionRuntimeEventKind;
	at: string;
	session: SessionRuntimeEventState;
	execution?: SessionRuntimeExecutionPresentation;
	message?: ConversationMessage;
	activity?: WorkflowActivity;
	responseDelta?: SessionRuntimeResponseDeltaEventData;
	responseCompleted?: SessionRuntimeResponseCompletedEventData;
	/**
	 * Apps are upserts keyed by AppInstanceID. AppToolResult is present for
	 * an originating or App-initiated MCP Tool result.
	 */
	apps?: WorkflowResponseAppPresentation[];
	appToolResult?: WorkflowResponseAppToolResult;
	response?: SessionRuntimeResponsePresentation;
}

export type SessionRuntimeInvalidationReason =
	'invalid-event' | 'listener-failure' | 'listener-detached' | 'listener-reattached';

/**
 * A frontend delivery failure, not a fabricated backend runtime event.
 * An omitted sessionID means that the bridge could not identify the affected
 * Session. Each attached Session must then recover independently.
 */
export interface SessionRuntimeInvalidation {
	sessionID?: SessionID;
	reason: SessionRuntimeInvalidationReason;
}

/**
 * SessionRuntimeSnapshot is the one public full Session view used for initial
 * hydration and recovery after a detected cursor gap.
 *
 * It intentionally does not expose BaseSession, raw Turns, raw Workflow
 * executions, provider protocol state, attachment content, or native handles.
 */
export interface SessionRuntimeSnapshot {
	schemaVersion: string;
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	workflowRevision: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	conversation: ConversationProjection;
	/**
	 * Optional until the backend exposes the publication boundary in its
	 * public hydration result. This must be backend-authored.
	 */
	conversationBoundary?: ConversationBoundary;
	composerConfiguration: SessionComposerConfigurationPresentation;
	selection?: WorkflowSelection;
	closing?: WorkflowClosing;
	sessionEventSequence: number;
	initialization?: WorkflowSessionInitialization;
	ready: boolean;
	foregroundExecutionID?: SessionRuntimeExecutionID;
	workflowEventSequence: number;
	/** Public event stream identity at the snapshot watermark. */
	eventStreamID: string;
	/** Public event sequence represented by the snapshot watermark. */
	eventSequence: number;
	destinationPreferences: WorkflowDestinationPreferenceSet[];
	triggers: WorkflowTriggerRegistrationPresentation[];
	stepOutcomes: SessionRuntimeStepOutcomeProjection[];
	presentation: SessionRuntimePresentation;
}

export interface SessionRuntimeReadResult {
	state: SessionRuntimeReadState;
	snapshot?: SessionRuntimeSnapshot;
	message?: string;
}

/**
 * SessionMessageEditDraft is the complete safe input required to open an
 * edit-and-resend UI. It contains no provider replay data, attachment source
 * reference, Base Turn identity, private Tool binding, or credential.
 */
export interface SessionMessageEditDraft {
	sessionID: SessionID;
	messageID: MessageID;
	executionID: SessionRuntimeExecutionID;
	executionRevision: SessionRevision;
	message: UserInput;
	data: SessionOpaqueJSON;
	configuration: SessionConfiguration;
	workflow: WorkflowSelectionRequest;
	limits?: WorkflowSubmissionLimits;
	destinationOverrides?: WorkflowDestinationOverride[];
}

export function sessionResponseKey(
	sessionID: SessionID,
	executionID: SessionRuntimeExecutionID,
	workItemID: SessionRuntimeWorkItemID
): string {
	return `${sessionID}\u0000${executionID}\u0000${workItemID}`;
}
