import type {
	ConversationMessage,
	ConversationProjection,
	SessionConfiguration,
	SessionRuntimeEventKind,
	SessionTurnState,
	UserInput,
} from '@/appsdk/sessions/base';
import type { MessageID, SessionID, SessionOpaqueJSON, SessionRevision } from '@/appsdk/sessions/base_core';
import type { SessionToolCall, TurnWait } from '@/appsdk/sessions/base_tool';
import type {
	WorkflowActionAuthority,
	WorkflowActionDescriptor,
	WorkflowClosing,
	WorkflowExecutionState,
	WorkflowSelection,
	WorkflowStepOutcomeStatus,
	WorkflowTriggerRegistrationPresentation,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWaitStatus,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/appsdk/sessions/workflow';
import type { WorkflowDestinationOverride, WorkflowDestinationPreferenceSet } from '@/appsdk/sessions/workflow_base';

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
	outcome?: {
		kind: string;
		code?: string;
		message?: string;
	};
}

/**
 * SessionRuntimeWorkflowWaitPresentation is the safe review projection for a
 * Workflow wait. It excludes private wait bindings and accepted payloads.
 */
export interface SessionRuntimeWorkflowWaitPresentation {
	id: string;
	workItemID: SessionRuntimeWorkItemID;
	status: WorkflowWaitStatus;
	kind: WorkflowWaitKind;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	allowedResolutions?: WorkflowWaitResolution[];
	deadline?: string;
	assignees?: {
		users?: string[];
		roles?: string[];
	};
	resolution?: WorkflowWaitResolution;
	resolvedBy?: {
		id: string;
		roles?: string[];
	};
	error?: SessionRuntimeOperationError;
}

export interface SessionRuntimeWorkItemPresentation {
	id: SessionRuntimeWorkItemID;
	frameID: string;
	type: WorkflowWorkItemType;
	state: WorkflowWorkItemState;
	displayName: string;
	attemptIDs?: string[];
	baseTurnID?: string;
	error?: SessionRuntimeOperationError;
	createdAt: string;
	updatedAt: string;
}

export interface SessionRuntimeStepOutcome {
	id: string;
	status: WorkflowStepOutcomeStatus;
	output?: SessionOpaqueJSON;
	target?: string;
	error?: SessionRuntimeOperationError;
}

export interface SessionRuntimeStepOutcomeProjection {
	executionID: SessionRuntimeExecutionID;
	frameID: string;
	outcomes: SessionRuntimeStepOutcome[];
}

/**
 * SessionRuntimeExecutionPresentation is the public incremental execution
 * view. It contains presentation state, not a raw Workflow Execution graph.
 */
export interface SessionRuntimeExecutionPresentation {
	executionID: SessionRuntimeExecutionID;
	revision: SessionRevision;
	state: WorkflowExecutionState;
	workflow?: {
		workflowName: string;
		workflowDescription?: string;
	};
	invocation?: {
		input: SessionOpaqueJSON;
		configuration: SessionConfiguration;
	};
	foreground: boolean;
	conversationScope: string;
	replacementMessageID?: MessageID;
	progress: {
		totalWorkItems: number;
		completedWorkItems: number;
		failedWorkItems: number;
		waitingWorkItems: number;
		runningWorkItems: number;
		pendingWaits: number;
		attemptCount: number;
	};
	workItems: SessionRuntimeWorkItemPresentation[];
	waits?: SessionRuntimeWorkflowWaitPresentation[];
	stepOutcomes?: SessionRuntimeStepOutcomeProjection[];
	result?: {
		present: boolean;
		value?: SessionOpaqueJSON;
		sourceFrameID?: string;
	};
	publications?: Array<{
		commandID: string;
		executionID?: SessionRuntimeExecutionID;
		state: string;
		messageIDs?: MessageID[];
		updatedAtUnixMilli: number;
	}>;
	actions: WorkflowActionDescriptor[];
	outcome?: {
		kind: string;
		code?: string;
		message?: string;
		error?: SessionRuntimeOperationError;
		completedAt: string;
	};
	createdAt: string;
	updatedAt: string;
}

export interface SessionRuntimeTimelineItem {
	kind: string;
	occurredAtUnixMilli: number;
	tieBreaker: string;
	message?: ConversationMessage;
	activity?: {
		id: string;
		kind: string;
		visibility: string;
		createdAt: string;
		executionID?: SessionRuntimeExecutionID;
		workItemID?: SessionRuntimeWorkItemID;
		action?: {
			title: string;
			summary?: string;
			outcome?: string;
			output?: SessionOpaqueJSON;
			error?: SessionRuntimeOperationError;
		};
	};
}

export interface SessionRuntimePresentation {
	authorityBoundary: WorkflowActionAuthority;
	timeline: SessionRuntimeTimelineItem[];
	executions: SessionRuntimeExecutionPresentation[];
	responses: SessionRuntimeResponsePresentation[];
	actions: WorkflowActionDescriptor[];
	waitRelations: Array<{
		baseTurnID: string;
		baseWaitID: string;
		executionID: SessionRuntimeExecutionID;
		workItemID: SessionRuntimeWorkItemID;
		workflowWaitID?: string;
	}>;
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
	initialization?: {
		commandID: string;
		completionCommandID: string;
		selection: WorkflowSelection;
		requestedAt: string;
		updatedAt: string;
	};
	closing?: WorkflowClosing;
	foregroundExecutionID?: SessionRuntimeExecutionID;
	composerConfiguration?: SessionComposerConfigurationPresentation;
}

/**
 * SessionRuntimeEvent is the typed Wails event emitted by
 * `workflow-session:event`.
 *
 * `sequence` is the Workflow event sequence. `responseSequence` is monotonic
 * only inside one response identified by executionID and workItemID.
 */
export interface SessionRuntimeEvent {
	sessionID: SessionID;
	executionID?: SessionRuntimeExecutionID;
	workItemID?: SessionRuntimeWorkItemID;
	sequence: number;
	sessionEventSequence?: number;
	responseSequence?: number;
	kind: SessionRuntimeEventKind;
	at: string;
	session: SessionRuntimeEventState;
	execution?: SessionRuntimeExecutionPresentation;
	message?: ConversationMessage;
	activity?: SessionRuntimeTimelineItem['activity'];
	responseDelta?: SessionRuntimeResponseDeltaEventData;
	responseCompleted?: SessionRuntimeResponseCompletedEventData;
	response?: SessionRuntimeResponsePresentation;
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
	composerConfiguration: SessionComposerConfigurationPresentation;
	selection?: WorkflowSelection;
	closing?: WorkflowClosing;
	sessionEventSequence: number;
	initialization?: SessionRuntimeEventState['initialization'];
	ready: boolean;
	foregroundExecutionID?: SessionRuntimeExecutionID;
	workflowEventSequence: number;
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
	workflow: {
		workflow: {
			rootID: string;
			artifactID: string;
			expectedRevision?: SessionRevision;
			expectedDigest?: string;
		};
		bindings?: Record<
			string,
			{
				rootID: string;
				artifactID: string;
				expectedRevision?: SessionRevision;
				expectedDigest?: string;
			}
		>;
	};
	limits?: {
		turn?: {
			maxModelOperations?: number;
			maxToolAttempts?: number;
		};
		execution?: SessionOpaqueJSON;
	};
	destinationOverrides?: WorkflowDestinationOverride[];
}

export function sessionResponseKey(
	sessionID: SessionID,
	executionID: SessionRuntimeExecutionID,
	workItemID: SessionRuntimeWorkItemID
): string {
	return `${sessionID}\u0000${executionID}\u0000${workItemID}`;
}
