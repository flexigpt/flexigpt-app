import type { SessionConfiguration, SessionConversationMessage, SessionTurn, SessionUserInput } from '@/spec/session';
import type { SessionRevision, TurnID } from '@/spec/session_base';
import type {
	SessionV3AcceptTriggerEventCommand,
	SessionV3ArtifactSelection,
	SessionV3CancelExecutionCommand,
	SessionV3CanonicalValue,
	SessionV3CommandReceipt,
	SessionV3CreateSessionCommand,
	SessionV3DirectToolResponse,
	SessionV3ExecuteDirectToolCommand,
	SessionV3ExecuteWorkItemsCommand,
	SessionV3Execution,
	SessionV3ExecutionID,
	SessionV3ExecutionListItem,
	SessionV3ExecutionOutcome,
	SessionV3PauseExecutionCommand,
	SessionV3PublishConversationCommand,
	SessionV3ResolveDirectToolWaitCommand,
	SessionV3ResolveWorkflowWaitCommand,
	SessionV3ResumeExecutionCommand,
	SessionV3RetryWorkItemCommand,
	SessionV3RuntimeEvent,
	SessionV3SemanticSessionExport,
	SessionV3SessionCommandMeta,
	SessionV3SessionID,
	SessionV3SessionPage,
	SessionV3SetTriggerRegistrationStateCommand,
	SessionV3SignalExecutionCommand,
	SessionV3SubmitCommand,
	SessionV3SubmitLimits,
	SessionV3TurnWorkflowProvenance,
	SessionV3UnifiedSessionSnapshot,
	SessionV3Wait,
	SessionV3WorkflowCommandMeta,
	SessionV3WorkflowProjection,
	SessionV3WorkflowSelection,
	SessionV3WorkflowSelectionRequest,
	SessionV3WorkItem,
} from '@/spec/sessionv3';

export {
	SessionV3ActionKind as WorkflowActionKind,
	SessionV3ActivityKind as WorkflowActivityKind,
	SessionV3WorkflowActivityPhase as WorkflowActivityPhase,
	SessionV3ActivityVisibility as WorkflowActivityVisibility,
	SessionV3ExecutionOutcomeKind as WorkflowExecutionOutcomeKind,
	SessionV3WorkItemType as WorkflowWorkItemType,
} from '@/spec/sessionv3';

/**
 * Application-facing WorkflowSession terminology.
 *
 * Generated Go DTO names remain isolated below the Wails transport boundary.
 * Application code imports this module and does not consume versioned Session
 * contracts directly.
 */
export type WorkflowSessionID = SessionV3SessionID;
export type WorkflowExecutionID = SessionV3ExecutionID;
export type WorkflowSessionCanonicalValue = SessionV3CanonicalValue;

export type WorkflowSessionArtifactSelection = SessionV3ArtifactSelection;
export type WorkflowSessionSelectionRequest = SessionV3WorkflowSelectionRequest;
export type WorkflowSessionCommandMeta = SessionV3SessionCommandMeta;
export type WorkflowExecutionCommandMeta = SessionV3WorkflowCommandMeta;
export type WorkflowSessionSubmitLimits = SessionV3SubmitLimits;
export type WorkflowSessionSubmitCommand = SessionV3SubmitCommand;

export type WorkflowAcceptTriggerEventCommand = SessionV3AcceptTriggerEventCommand;
export type WorkflowCancelExecutionCommand = SessionV3CancelExecutionCommand;
export type WorkflowCreateSessionCommand = SessionV3CreateSessionCommand;
export type WorkflowDirectToolResponse = SessionV3DirectToolResponse;
export type WorkflowExecuteDirectToolCommand = SessionV3ExecuteDirectToolCommand;
export type WorkflowExecuteWorkItemsCommand = SessionV3ExecuteWorkItemsCommand;
export type WorkflowPauseExecutionCommand = SessionV3PauseExecutionCommand;
export type WorkflowPublishConversationCommand = SessionV3PublishConversationCommand;
export type WorkflowResolveDirectToolWaitCommand = SessionV3ResolveDirectToolWaitCommand;
export type WorkflowResolveWorkflowWaitCommand = SessionV3ResolveWorkflowWaitCommand;
export type WorkflowResumeExecutionCommand = SessionV3ResumeExecutionCommand;
export type WorkflowRetryWorkItemCommand = SessionV3RetryWorkItemCommand;
export type WorkflowSetTriggerRegistrationStateCommand = SessionV3SetTriggerRegistrationStateCommand;
export type WorkflowSignalExecutionCommand = SessionV3SignalExecutionCommand;

export interface WorkflowSessionSelection extends SessionV3WorkflowSelection {
	/**
	 * Captured user-facing facts remain usable if the current catalog item
	 * becomes unavailable. Never render Artifact identifiers as a fallback.
	 */
	displayName?: string;
	description?: string;
}

export interface WorkflowSessionSnapshot extends Omit<SessionV3UnifiedSessionSnapshot, 'selection'> {
	selection?: WorkflowSessionSelection;
}

export interface WorkflowSessionTurnSnapshot {
	sessionID: WorkflowSessionID;
	baseRevision: SessionRevision;
	workflowRevision?: SessionRevision;
	turn: SessionTurn;
	provenance?: SessionV3TurnWorkflowProvenance[];
}

export type WorkflowSessionWorkflowProjection = SessionV3WorkflowProjection;
export type WorkflowExecution = SessionV3Execution;
export type WorkflowActivity = SessionV3WorkflowProjection['activities'][number];
export type WorkflowExecutionOutcome = SessionV3ExecutionOutcome;
export type WorkflowWorkItem = SessionV3WorkItem;
export type WorkflowWait = SessionV3Wait;
export type WorkflowSessionSemanticExport = SessionV3SemanticSessionExport;
export type WorkflowSessionListItem = SessionV3ExecutionListItem;
export type WorkflowSessionPage = SessionV3SessionPage;

export enum WorkflowSessionEventOwner {
	Base = 'base',
	Workflow = 'workflow',
}

export interface WorkflowSessionCommandRejection {
	code: string;
	message: string;
	owner?: 'base' | 'workflow' | 'turn' | 'execution' | 'binding' | 'conversation';
	retryable?: boolean;
	details?: WorkflowSessionCanonicalValue;
}

/**
 * Owner-aware notification metadata. Notifications request a snapshot refresh;
 * they never contain rendering state.
 */
export interface WorkflowSessionRuntimeEvent extends Omit<SessionV3RuntimeEvent, 'owner'> {
	owner: WorkflowSessionEventOwner;
	baseSequence?: number;
	workflowSequence?: number;
}

export interface WorkflowSessionCommandReceipt extends SessionV3CommandReceipt {
	rejection?: WorkflowSessionCommandRejection;

	/**
	 * True when the command reached its durable admission checkpoint.
	 *
	 * Older backend builds can omit this field. `accepted` remains the
	 * compatibility admission fact until all transports return it.
	 */
	committed?: boolean;

	turnID?: TurnID;
}

export enum WorkflowSessionSnapshotObservationKind {
	Snapshot = 'snapshot',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
	Error = 'error',
}

export interface WorkflowSessionSnapshotObservation {
	kind: WorkflowSessionSnapshotObservationKind;
	snapshot?: WorkflowSessionSnapshot;
	event?: WorkflowSessionRuntimeEvent;
	error?: unknown;
}

export enum WorkflowSessionTurnObservationKind {
	Snapshot = 'snapshot',
	Unavailable = 'unavailable',
	Deleted = 'deleted',
	Error = 'error',
}

export interface WorkflowSessionTurnObservation {
	kind: WorkflowSessionTurnObservationKind;
	snapshot?: WorkflowSessionTurnSnapshot;
	sessionID?: WorkflowSessionID;
	turnID?: TurnID;
	event?: WorkflowSessionRuntimeEvent;
	error?: unknown;
}

export type WorkflowSessionTurnObserver = (observation: WorkflowSessionTurnObservation) => void;

export enum WorkflowExecutionObservationKind {
	Snapshot = 'snapshot',
	Unavailable = 'unavailable',
	Error = 'error',
}

export interface WorkflowExecutionObservation {
	kind: WorkflowExecutionObservationKind;
	snapshot?: WorkflowExecution;
	sessionID?: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	event?: WorkflowSessionRuntimeEvent;
	error?: unknown;
}

export type WorkflowSessionSnapshotObserver = (observation: WorkflowSessionSnapshotObservation) => void;
export type WorkflowExecutionObserver = (observation: WorkflowExecutionObservation) => void;

/**
 * Public workflow discovery and entry-description contract.
 *
 * The interface defines the frontend requirement. The attached generated
 * transport does not yet expose these methods, so the current composer uses
 * the effective Base Workflow fallback without fabricating a workflow ID.
 */
export interface WorkflowSessionWorkflowOption {
	/**
	 * Omitted selection represents the configured default, which resolves to
	 * Base Workflow when the application has no other default.
	 */
	selection?: WorkflowSessionSelectionRequest;
	displayName: string;
	description?: string;
	available: boolean;
	availabilityReason?: string;
	isDefault?: boolean;
}

export interface WorkflowSessionParticipantDescription {
	key: string;
	displayName: string;
	description?: string;
	kind: 'agent' | 'model' | 'tool' | 'workflow' | 'step';
	replaceable: boolean;
}

export interface WorkflowSessionAdditionalInputDescription {
	schema?: WorkflowSessionCanonicalValue;
	defaultValue?: WorkflowSessionCanonicalValue;
	required: boolean;
	primaryTextDestination?: string;
	supportsJSON: boolean;
}

export interface WorkflowSessionEntryDescription {
	workflow: WorkflowSessionWorkflowOption;
	additionalInput?: WorkflowSessionAdditionalInputDescription;
	participants: WorkflowSessionParticipantDescription[];
	supportedAttachmentDestinations?: Array<{
		key: string;
		displayName: string;
		description?: string;
	}>;
	triggerDescriptions?: Array<{
		name: string;
		displayName: string;
		description?: string;
	}>;
}

export interface WorkflowSessionPreparationSummary {
	workflow: WorkflowSessionWorkflowOption;
	effectiveModelCount: number;
	participants: Array<{
		key: string;
		displayName: string;
		modelDisplayName?: string;
		modelSource?: string;
	}>;
	diagnostics?: Array<{
		code: string;
		message: string;
		severity: 'info' | 'warning' | 'error';
	}>;
}

export interface WorkflowSessionDiscoveryAPI {
	listWorkflowOptions(): Promise<WorkflowSessionWorkflowOption[]>;
	getWorkflowEntryDescription(selection?: WorkflowSessionSelectionRequest): Promise<WorkflowSessionEntryDescription>;
	prepareSubmission(
		command: Pick<WorkflowSessionSubmitCommand, 'input' | 'configuration' | 'bindings' | 'limits' | 'workflowSelection'>
	): Promise<WorkflowSessionPreparationSummary>;
}

export interface WorkflowSessionSubmissionDraft {
	/**
	 * This is a local preparation draft. It does not establish a Session,
	 * Execution, or persisted Workflow selection until a durable command.
	 */
	message?: SessionUserInput;
	data?: WorkflowSessionCanonicalValue;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSessionSelectionRequest;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
	limits?: WorkflowSessionSubmitLimits;
}

export interface WorkflowSessionPublicationDraft {
	messages: SessionConversationMessage[];
	sourceDescription?: string;
}
