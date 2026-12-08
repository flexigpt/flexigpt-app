import type {
	CancelTurnCommand,
	CompleteCallAsErrorCommand,
	ContinueTurnCommand,
	DeleteSessionCommand,
	EditAndResendCommand,
	ExecuteCallsCommand,
	PauseTurnCommand,
	RenameSessionCommand,
	ResumeTurnCommand,
	RetryCallCommand,
	Session,
	SessionConfiguration,
	SessionConversationMessage,
	SessionInstructionSkillPreviewRequest,
	SessionInstructionSkillPreviewResult,
	SessionSnapshot,
	SessionTurnSnapshot,
	SessionUserInput,
	SessionUserMessageSkillTemplateCommand,
	SessionUserMessageSkillTemplateResult,
	SetAutomationHoldCommand,
	SkipCallCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
} from '@/spec/session';
import type {
	SessionCommandMeta,
	SessionID,
	SessionOperationResolutionSummary,
	SessionRevision,
	SessionWaitResolution,
	TurnID,
} from '@/spec/session_base';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/spec/session_mcp';
import type { SessionStoreConversationProjection } from '@/spec/sessionstore';

export type WorkflowSessionCanonicalValue = unknown;
export type WorkflowSessionID = SessionID;
export type WorkflowExecutionID = string;

export type SessionV3WorkItemID = string;
export type SessionV3ProgramFrameID = string;
export type SessionV3AttemptID = string;
export type SessionV3WaitID = string;
export type SessionV3ActivityID = string;
export type SessionV3TriggerID = string;
export type SessionV3TriggerOccurrenceID = string;
export type SessionV3Revision = SessionRevision;

export enum SessionV3ActionKind {
	Tool = 'tool',
}

export enum SessionV3ActivityKind {
	Action = 'action',
	Workflow = 'workflow',
	Wait = 'wait',
}

export enum SessionV3ActivityVisibility {
	User = 'user',
	Audit = 'audit',
	Both = 'both',
}

export enum SessionV3AttemptState {
	Intent = 'intent',
	Dispatched = 'dispatched',
	Confirmed = 'confirmed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Cancelled = 'cancelled',
}

export enum SessionV3ChildFrameLifetime {
	Attached = 'attached',
	Independent = 'independent',
}

export enum SessionV3CompensationErrorPolicy {
	Continue = 'continue',
	Stop = 'stop',
}

export enum SessionV3CompensationState {
	Pending = 'pending',
	Dispatching = 'dispatching',
	Completed = 'completed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Skipped = 'skipped',
}

export enum SessionV3EffectKind {
	Read = 'read',
	Idempotent = 'idempotent',
	Keyed = 'keyed',
	NonIdempotent = 'nonIdempotent',
}

export enum SessionV3EffectState {
	NotApplicable = 'notApplicable',
	NotStarted = 'notStarted',
	Dispatched = 'dispatched',
	ConfirmedApplied = 'confirmedApplied',
	ConfirmedNotApplied = 'confirmedNotApplied',
	Uncertain = 'uncertain',
	Compensating = 'compensating',
	Compensated = 'compensated',
	CompensationFailed = 'compensationFailed',
}

export enum SessionV3ErrorCategory {
	Validation = 'validation',
	Routing = 'routing',
	Execution = 'execution',
	Transient = 'transient',
	Timeout = 'timeout',
	Authorization = 'authorization',
	Limit = 'limit',
	Cancellation = 'cancellation',
	Uncertainty = 'uncertainty',
}

export enum SessionV3ExecutionChildLifetime {
	Root = 'root',
	Independent = 'independent',
}

export enum SessionV3ExecutionState {
	Queued = 'queued',
	Running = 'running',
	Waiting = 'waiting',
	Paused = 'paused',
	Cancelling = 'cancelling',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum SessionV3ExecutionOutcomeKind {
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum SessionV3FramePortDeliveryMode {
	Deliver = 'deliver',
	ForwardOnly = 'forwardOnly',
}

export enum SessionV3ProgramFrameState {
	Queued = 'queued',
	Running = 'running',
	Waiting = 'waiting',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum SessionV3ResourceWaitReason {
	Concurrency = 'concurrency',
	Keyed = 'keyed',
	Rate = 'rate',
}

export enum SessionV3RuntimeEventKind {
	SessionCreated = 'sessionCreated',
	SessionChanged = 'sessionChanged',
	SessionDeleted = 'sessionDeleted',
	ExecutionChanged = 'executionChanged',
	WorkChanged = 'workChanged',
	WaitChanged = 'waitChanged',
	RecoveryApplied = 'recoveryApplied',
}

export enum SessionV3RuntimeEventOwner {
	Base = 'base',
	Workflow = 'workflow',
}

export enum SessionV3TriggerOccurrenceState {
	Accepted = 'accepted',
	Started = 'started',
	Signalled = 'signalled',
	Queued = 'queued',
	Skipped = 'skipped',
	Replaced = 'replaced',
	Failed = 'failed',
}

export enum SessionV3TriggerRegistrationState {
	Active = 'active',
	Disabled = 'disabled',
}

export enum SessionV3WaitKind {
	Approval = 'approval',
	Manual = 'manual',
	Human = 'human',
	Timer = 'timer',
	Event = 'event',
	Channel = 'channel',
	Child = 'child',
	Recovery = 'recovery',
}

export enum SessionV3WaitResolution {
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

export enum SessionV3WaitStatus {
	Pending = 'pending',
	Resolving = 'resolving',
	Resolved = 'resolved',
	Expired = 'expired',
	Cancelled = 'cancelled',
	Invalid = 'invalid',
}

export enum SessionV3WorkItemState {
	Ready = 'ready',
	Binding = 'binding',
	Dispatched = 'dispatched',
	RetryWaiting = 'retryWaiting',
	ResourceWaiting = 'resourceWaiting',
	Waiting = 'waiting',
	Reconciling = 'reconciling',
	Completed = 'completed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Cancelled = 'cancelled',
	Blocked = 'blocked',
}

export enum SessionV3WorkItemType {
	BaseTurn = 'baseTurn',
	Tool = 'tool',
	ChildCall = 'childCall',
	Transform = 'transform',
	Condition = 'condition',
	StateUpdate = 'stateUpdate',
	Fork = 'fork',
	Join = 'join',
	TargetResolver = 'targetResolver',
	Wait = 'wait',
	Emit = 'emit',
	Compensation = 'compensation',
	Reconciliation = 'reconciliation',
}

export enum SessionV3WorkflowActivityPhase {
	Started = 'started',
	Signal = 'signal',
	Triggered = 'triggered',
	TriggerSignal = 'trigger-signal',
}

export enum SessionV3WorkflowPortAccess {
	Read = 'read',
	Write = 'write',
	ReadWrite = 'read-write',
}

export enum SessionV3WorkflowPortDirection {
	Input = 'input',
	Output = 'output',
}

export enum SessionV3WorkflowStepOutcomeStatus {
	Succeeded = 'succeeded',
	Skipped = 'skipped',
	Cancelled = 'cancelled',
	Failed = 'failed',
	Uncertain = 'uncertain',
}

export enum SessionV3WorkflowTriggerKind {
	Event = 'event',
	Schedule = 'schedule',
}

export interface SessionV3WorkflowCommandMeta {
	id: string;
	expectedSessionRevision?: SessionV3Revision;
	expectedExecutionRevision?: SessionV3Revision;
	expectedBindingGeneration?: SessionV3Revision;
}

/**
 * Maintains the existing workflow command import contract.
 */
export type SessionV3CommandMeta = SessionV3WorkflowCommandMeta;

export interface SessionV3SessionCommandMeta {
	id: string;
	expectedBaseRevision?: SessionV3Revision;
	expectedWorkflowRevision?: SessionV3Revision;
	expectedTurnRevision?: SessionV3Revision;
	expectedExecutionRevision?: SessionV3Revision;
	expectedBindingGeneration?: SessionV3Revision;
}

export interface SessionV3ArtifactSelection {
	rootID: string;
	artifactID: string;
	expectedRevision?: SessionV3Revision;
	expectedDigest?: string;
}

export interface SessionV3ArtifactPin {
	rootID: string;
	artifactID: string;
	revision: SessionV3Revision;
	digest: string;
}

export interface SessionV3SanitizedError {
	code: string;
	category?: SessionV3ErrorCategory;
	message: string;
	retryable?: boolean;
	stepPath?: string;
	effectState?: SessionV3EffectState;
	details?: WorkflowSessionCanonicalValue;
	causes?: SessionV3SanitizedError[];
}

export interface SessionV3ExternalReceipt {
	system: string;
	reference: string;
	confirmedAt: string;
	effectState?: SessionV3EffectState;
}

export interface SessionV3ExecutionBudgetCost {
	amount: number;
	currency: string;
}

export interface SessionV3ExecutionBudget {
	duration?: string;
	stepExecutions?: number;
	callAttempts?: number;
	workflowDepth?: number;
	concurrency?: number;
	modelTokens?: number;
	messageCount?: number;
	messageBytes?: number;
	eventCount?: number;
	eventBytes?: number;
	cleanupDuration?: string;
	cost?: SessionV3ExecutionBudgetCost;
}

export interface SessionV3ExecutionBudgetUsage {
	stepExecutions: number;
	callAttempts: number;
	modelTokens: number;
	messageCount: number;
	messageBytes: number;
	eventCount: number;
	eventBytes: number;
	cost: number;
}

export interface SessionV3EffectContract {
	kind: SessionV3EffectKind;
	idempotencyKey?: string;
	keyedNative?: boolean;
	reconcile?: boolean;
	compensate?: boolean;
}

export interface SessionV3Activity {
	id: SessionV3ActivityID;
	kind: SessionV3ActivityKind;
	visibility: SessionV3ActivityVisibility;
	createdAt: string;
	executionID?: WorkflowExecutionID;
	frameID?: SessionV3ProgramFrameID;
	workItemID?: SessionV3WorkItemID;
	attemptID?: SessionV3AttemptID;
	parentID?: SessionV3ActivityID;
	action?: {
		title: string;
		summary?: string;
		actionKind?: SessionV3ActionKind;
		outcome?: string;
		output?: WorkflowSessionCanonicalValue;
		error?: SessionV3SanitizedError;
		receipt?: SessionV3ExternalReceipt;
	};
	workflow?: {
		phase: SessionV3WorkflowActivityPhase;
		summary?: string;
		path?: string;
		output?: WorkflowSessionCanonicalValue;
		error?: SessionV3SanitizedError;
	};
	wait?: {
		waitID: SessionV3WaitID;
		status: SessionV3WaitStatus;
		summary?: string;
		resolution?: SessionV3WaitResolution;
		error?: SessionV3SanitizedError;
	};
	[key: string]: unknown;
}

export interface SessionV3PortPlan {
	name: string;
	direction: SessionV3WorkflowPortDirection;
	stream?: boolean;
	schema: WorkflowSessionCanonicalValue;
	channelSchema: WorkflowSessionCanonicalValue;
	channel: string;
	access: SessionV3WorkflowPortAccess;
	maxMessages?: number;
	maxBytes?: number;
	ownerFrameID?: SessionV3ProgramFrameID;
	parentFrameID?: SessionV3ProgramFrameID;
	declarationPath?: string;
}

export interface SessionV3PortInput {
	name: string;
	channel: string;
	cursor?: number;
	values?: WorkflowSessionCanonicalValue[];
	streamed?: boolean;
	captured?: boolean;
}

export interface SessionV3WaitRequest {
	kind: SessionV3WaitKind;
	summary?: WorkflowSessionCanonicalValue;
	inputSchema?: WorkflowSessionCanonicalValue;
	allowedResolutions: SessionV3WaitResolution[];
	deadline?: string;
	runtimeBound: boolean;
	correlation?: WorkflowSessionCanonicalValue;
	correlationSchema?: WorkflowSessionCanonicalValue;
	dataSchema?: WorkflowSessionCanonicalValue;
	eventSource?: string;
	subscription?: string;
	subscriptionFrameID?: SessionV3ProgramFrameID;
	signal?: string;
	channel?: string;
	cursor?: number;
	consume?: boolean;
	request?: WorkflowSessionCanonicalValue;
	[key: string]: unknown;
}

export interface SessionV3Wait {
	id: SessionV3WaitID;
	workItemID: SessionV3WorkItemID;
	status: SessionV3WaitStatus;
	request: SessionV3WaitRequest;
	resolution?: SessionV3WaitResolution;
	response?: WorkflowSessionCanonicalValue;
	createdAt: string;
	updatedAt: string;
	error?: SessionV3SanitizedError;
	[key: string]: unknown;
}

export interface SessionV3Attempt {
	id: SessionV3AttemptID;
	workItemID: SessionV3WorkItemID;
	state: SessionV3AttemptState;
	number: number;
	idempotencyKey?: string;
	effectState?: SessionV3EffectState;
	startedAt: string;
	deadline?: string;
	finishedAt?: string;
	receipt?: SessionV3ExternalReceipt;
	output?: WorkflowSessionCanonicalValue;
	error?: SessionV3SanitizedError;
	[key: string]: unknown;
}

export interface SessionV3WorkItem {
	id: SessionV3WorkItemID;
	frameID: SessionV3ProgramFrameID;
	type: SessionV3WorkItemType;
	originWorkItemID?: SessionV3WorkItemID;
	state: SessionV3WorkItemState;
	programPath?: string;
	declarationPath?: string;
	dependencies?: SessionV3WorkItemID[];
	attemptIDs?: SessionV3AttemptID[];
	deadline?: string;
	effect: SessionV3EffectContract;
	effectState?: SessionV3EffectState;
	automatic: boolean;
	budget?: SessionV3ExecutionBudget;
	budgetScopeID?: string;
	usage: SessionV3ExecutionBudgetUsage;
	cleanup?: boolean;
	sagaID?: string;
	requested: boolean;
	ports?: SessionV3PortPlan[];
	portInputs?: SessionV3PortInput[];
	input: Record<string, unknown>;
	output?: Record<string, unknown>;
	error?: SessionV3SanitizedError;
	createdAt: string;
	updatedAt: string;
	dispatchedAt?: string;
	completedAt?: string;
	waitID?: SessionV3WaitID;
	[key: string]: unknown;
}

export interface SessionV3ProgramFrame {
	id: SessionV3ProgramFrameID;
	parentFrameID?: SessionV3ProgramFrameID;
	lifetime?: SessionV3ChildFrameLifetime;
	cleanup?: boolean;
	depth?: number;
	program: {
		interpreterID: string;
		interpreterVersion: number;
		artifact?: SessionV3ArtifactPin;
		definitionDigest?: string;
		payload?: WorkflowSessionCanonicalValue;
	};
	state: {
		type: string;
		version: number;
		data?: WorkflowSessionCanonicalValue;
	};
	status: SessionV3ProgramFrameState;
	path?: string;
	cancellationRequested?: boolean;
	declarationPath?: string;
	createdAt: string;
	updatedAt: string;
	deadline?: string;
	budget?: SessionV3ExecutionBudget;
	usage: SessionV3ExecutionBudgetUsage;
	childFrameIDs?: SessionV3ProgramFrameID[];
	childExecutionIDs?: WorkflowExecutionID[];
	workItemIDs?: SessionV3WorkItemID[];
	ports?: SessionV3PortPlan[];
	portInputs?: SessionV3PortInput[];
	portDelivery?: SessionV3FramePortDeliveryMode;
	output?: WorkflowSessionCanonicalValue;
	receipt?: SessionV3ExternalReceipt;
	error?: SessionV3SanitizedError;
	[key: string]: unknown;
}

export interface SessionV3ExecutionOutcome {
	kind: SessionV3ExecutionOutcomeKind;
	code?: string;
	message?: string;
	error?: SessionV3SanitizedError;
	completedAt: string;
}

export interface SessionV3TriggerExecution {
	registrationID: SessionV3TriggerID;
	occurrenceID: SessionV3TriggerOccurrenceID;
	instanceKey?: string;
	occurredAt: string;
}

export interface SessionV3Execution {
	id: WorkflowExecutionID;
	sessionID: WorkflowSessionID;
	revision: SessionV3Revision;
	state: SessionV3ExecutionState;
	createdAt: string;
	updatedAt: string;
	parentExecutionID?: WorkflowExecutionID;
	rootExecutionID?: WorkflowExecutionID;
	parentFrameID?: SessionV3ProgramFrameID;
	lifetime?: SessionV3ExecutionChildLifetime;
	owner?: string;
	cancelWithParent?: boolean;
	childBudget: SessionV3ExecutionBudget;
	childExecutionIDs?: WorkflowExecutionID[];
	deadline?: string;
	budget: SessionV3ExecutionBudget;
	usage: SessionV3ExecutionBudgetUsage;
	programFrames: SessionV3ProgramFrame[];
	workItems: SessionV3WorkItem[];
	attempts: SessionV3Attempt[];
	effects?: Array<Record<string, unknown>>;
	trigger?: SessionV3TriggerExecution;
	waits: SessionV3Wait[];
	signals?: Array<Record<string, unknown>>;
	channels?: Array<Record<string, unknown>>;
	controls: {
		paused: boolean;
		cancellationRequested: boolean;
	};
	outcome?: SessionV3ExecutionOutcome;
	eventSequence: number;
	[key: string]: unknown;
}

export interface SessionV3TriggerOccurrence {
	id: SessionV3TriggerOccurrenceID;
	source: string;
	sourceID: string;
	occurredAt: string;
	acceptedAt: string;
	data?: WorkflowSessionCanonicalValue;
	correlation?: WorkflowSessionCanonicalValue;
	input: WorkflowSessionCanonicalValue;
	instanceKey?: string;
	state: SessionV3TriggerOccurrenceState;
	executionID?: WorkflowExecutionID;
	queuePosition?: number;
	error?: SessionV3SanitizedError;
}

export interface SessionV3TriggerRegistration {
	id: SessionV3TriggerID;
	workflow: SessionV3ArtifactPin;
	program: SessionV3ProgramFrame['program'];
	triggerName: string;
	kind: SessionV3WorkflowTriggerKind;
	state: SessionV3TriggerRegistrationState;
	nextOccurrence?: string;
	lastOccurrence?: string;
	lastLocalOccurrence?: string;
	nextLocalOccurrence?: string;
	localOccurrenceSlots?: string[];
	occurrences?: SessionV3TriggerOccurrence[];
	queue?: SessionV3TriggerOccurrenceID[];
	createdAt: string;
	updatedAt: string;
}

export interface SessionV3WorkflowSelection {
	workflow: SessionV3ArtifactSelection;
	bindings?: Record<string, SessionV3ArtifactSelection>;
	generation: SessionV3Revision;
	updatedAt: string;
	displayName?: string;
	description?: string;
}

export interface SessionV3WorkflowSelectionRequest {
	workflow: SessionV3ArtifactSelection;
	bindings?: Record<string, SessionV3ArtifactSelection>;
}

export interface SessionV3SessionClosing {
	commandID: string;
	baseDeleteCommandID: string;
	requestedAt: string;
	reason?: string;
}

export interface SessionV3WorkflowState {
	workflowInitialized: boolean;
	revision: SessionV3Revision;
	workflowSelection?: SessionV3WorkflowSelection;
	closing?: SessionV3SessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: string;
	activities?: SessionV3Activity[];
	executions?: SessionV3Execution[];
	triggers?: SessionV3TriggerRegistration[];
	eventSequence: number;
	commands?: SessionV3WorkflowCommandRecord[];
	[key: string]: unknown;
}

export interface SessionV3WorkflowSession {
	base: Session;
	workflowInitialized: boolean;
	workflowRevision: SessionV3Revision;
	workflowUpdatedAt: string;
	workflowSelection?: SessionV3WorkflowSelection;
	closing?: SessionV3SessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: string;
	timeline?: SessionV3Activity[];
	executions?: SessionV3Execution[];
	triggers?: SessionV3TriggerRegistration[];
	workflowEventSequence: number;
	workflowCommands?: SessionV3WorkflowCommandRecord[];
	[key: string]: unknown;
}

export interface SessionV3WorkflowProjection {
	schemaVersion: string;
	sessionID: WorkflowSessionID;
	sessionRevision: SessionV3Revision;
	activities: SessionV3Activity[];
	executions: SessionV3Execution[];
	stepOutcomes: SessionV3WorkflowStepOutcomeProjection[];
}

export interface SessionV3WorkflowStepOutcomeProjection {
	executionID: WorkflowExecutionID;
	frameID: SessionV3ProgramFrameID;
	outcomes: Array<{
		id: string;
		status: SessionV3WorkflowStepOutcomeStatus;
		output?: WorkflowSessionCanonicalValue;
		target?: string;
		receipt?: SessionV3ExternalReceipt;
		error?: SessionV3SanitizedError;
		effectState?: SessionV3EffectState;
		declarationPath?: string;
	}>;
}

export interface SessionV3UnifiedSessionSnapshot {
	base: SessionSnapshot;
	workflow: SessionV3WorkflowProjection;
	selection?: SessionV3WorkflowSelection;
	closing?: SessionV3SessionClosing;
	ready: boolean;
	foregroundExecutionID?: WorkflowExecutionID;
	baseEventSequence: number;
	workflowEventSequence: number;
}

export interface SessionV3TurnWorkflowProvenance {
	executionID: WorkflowExecutionID;
	workItemID: SessionV3WorkItemID;
	frameID: SessionV3ProgramFrameID;
	attemptIDs?: SessionV3AttemptID[];
	currentReference?: boolean;
}

export interface SessionV3UnifiedTurnSnapshot {
	base: SessionTurnSnapshot;
	workflow?: SessionV3TurnWorkflowProvenance[];
}

export type SessionV3ConversationProjection = SessionStoreConversationProjection;

export interface SessionV3SessionListItem {
	id: WorkflowSessionID;
	revision: SessionV3Revision;
	workflowRevision?: SessionV3Revision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	workflowUpdatedAt: string;
	executionCount: number;
	activeExecutionIDs?: WorkflowExecutionID[];
	turnCount?: number;
	activeTurnIDs?: TurnID[];
}

export interface SessionV3SessionPage {
	items: SessionV3SessionListItem[];
	nextPageToken?: string;
}

export interface SessionV3ExecutionListItem {
	id: WorkflowExecutionID;
	revision: SessionV3Revision;
	state: SessionV3ExecutionState;
	createdAt: string;
	updatedAt: string;
	outcome?: SessionV3ExecutionOutcome;
	waitCount: number;
}

export interface SessionV3CommandReceipt {
	commandID: string;
	accepted: boolean;
	duplicate?: boolean;
	/**
	 * Durable admission checkpoint status when the backend can report it.
	 */
	committed?: boolean;
	pending?: boolean;
	sessionID?: WorkflowSessionID;
	baseRevision?: SessionV3Revision;
	workflowRevision?: SessionV3Revision;
	sessionRevision?: SessionV3Revision;
	turnRevision?: SessionV3Revision;
	executionID?: WorkflowExecutionID;
	turnID?: TurnID;
	workflowEventSequence?: SessionV3Revision;
	executionRevision?: SessionV3Revision;
	messageIDs?: string[];
	activityIDs?: SessionV3ActivityID[];
	workItemIDs?: SessionV3WorkItemID[];
	waitIDs?: SessionV3WaitID[];
	appInstanceIDs?: string[];
	operationIDs?: string[];
	toolCallIDs?: string[];
	alreadyActiveToolCallIDs?: string[];
	starterText?: string;
	message?: string;
	rejection?: {
		code: string;
		message: string;
		owner?: 'base' | 'workflow' | 'turn' | 'execution' | 'binding' | 'conversation';
		retryable?: boolean;
		details?: WorkflowSessionCanonicalValue;
	};
	preparationFailure?: {
		code: string;
		message: string;
		resolution: SessionOperationResolutionSummary;
	};
}

export interface SessionV3WorkflowCommandRecord {
	id: string;
	fingerprint: string;
	receipt: SessionV3CommandReceipt;
	recordedAt: string;
}

export interface SessionV3SemanticSessionExport {
	base: Session;
	workflow?: SessionV3WorkflowState;
}

export interface SessionV3CreateSessionCommand {
	meta: SessionV3SessionCommandMeta;
	sessionID?: WorkflowSessionID;
	title?: string;
	defaults?: SessionConfiguration;
	workflow?: SessionV3WorkflowSelectionRequest;
}

export interface SessionV3SubmitInput {
	message?: SessionUserInput;
	data?: WorkflowSessionCanonicalValue;
}

export interface SessionV3SubmitLimits {
	turn?: {
		maxModelOperations?: number;
		maxToolAttempts?: number;
	};
	execution?: SessionV3ExecutionBudget;
}

export interface SessionV3SubmitCommand {
	meta: SessionV3SessionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	input: SessionV3SubmitInput;
	configuration?: SessionConfiguration;
	workflowSelection?: SessionV3WorkflowSelectionRequest;
	bindings?: Record<string, SessionV3ArtifactSelection>;
	limits?: SessionV3SubmitLimits;
	replaceMessageID?: string;
	carryForwardToolResultIDs?: string[];
}

export interface SessionV3SetTriggerRegistrationStateCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	triggerID: SessionV3TriggerID;
	state: SessionV3TriggerRegistrationState;
}

export interface SessionV3AcceptTriggerEventCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	source: string;
	eventID: string;
	name: string;
	data: WorkflowSessionCanonicalValue;
	correlation?: WorkflowSessionCanonicalValue;
	occurredAt: string;
}

export interface SessionV3SignalExecutionCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	signalID?: string;
	source?: string;
	name: string;
	correlation?: WorkflowSessionCanonicalValue;
	data: WorkflowSessionCanonicalValue;
}

export interface SessionV3ExecuteWorkItemsCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	workItemIDs: SessionV3WorkItemID[];
}

export interface SessionV3RetryWorkItemCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	workItemID: SessionV3WorkItemID;
}

export interface SessionV3PauseExecutionCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
}

export interface SessionV3ResumeExecutionCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
}

export interface SessionV3CancelExecutionCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	reason?: string;
}

export interface SessionV3ResolveWorkflowWaitCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	waitID: SessionV3WaitID;
	resolution: SessionV3WaitResolution;
	response?: WorkflowSessionCanonicalValue;
	actor?: {
		id: string;
		roles?: string[];
	};
}

export interface SessionV3PublishConversationCommand {
	meta: SessionV3WorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	boundary: {
		revision: number;
		epoch: number;
		messageID?: string;
	};
	source: {
		owner: {
			category?: string;
			id?: string;
		};
		turnID?: string;
		operationID?: string;
		messageIDs?: string[];
	};
	messages: SessionConversationMessage[];
}

export interface SessionV3DirectToolTarget {
	kind: 'artifact' | 'mcp';
	artifact?: SessionV3ArtifactSelection;
	mcpServer?: SessionV3ArtifactSelection;
	mcpToolName?: string;
}

export interface SessionV3ExecuteDirectToolCommand {
	invocationID?: string;
	origin?: 'model' | 'user' | 'app' | 'automation';
	target: SessionV3DirectToolTarget;
	arguments?: WorkflowSessionCanonicalValue;
}

export interface SessionV3ResolveDirectToolWaitCommand {
	invocationID: string;
	resolution: SessionWaitResolution;
	input?: WorkflowSessionCanonicalValue;
}

export interface SessionV3DirectToolResponse {
	invocationID: string;
	state: 'waiting' | 'completed';
	result?: Record<string, unknown>;
	wait?: Record<string, unknown>;
}

export interface SessionV3RuntimeEvent {
	sessionID: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	sequence: number;
	owner: SessionV3RuntimeEventOwner;
	baseSequence?: number;
	workflowSequence?: number;
	kind: SessionV3RuntimeEventKind;
	at: string;
}

export enum SessionV3SnapshotObservationKind {
	Snapshot = 'snapshot',
	Error = 'error',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
}

export interface SessionV3SnapshotObservation {
	kind: SessionV3SnapshotObservationKind;
	snapshot?: SessionV3UnifiedSessionSnapshot;
	event?: SessionV3RuntimeEvent;
	error?: unknown;
}

export enum SessionV3ExecutionObservationKind {
	Snapshot = 'snapshot',
	Unavailable = 'unavailable',
	Error = 'error',
}

export interface SessionV3ExecutionObservation {
	kind: SessionV3ExecutionObservationKind;
	snapshot?: SessionV3Execution;
	sessionID?: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	event?: SessionV3RuntimeEvent;
	error?: unknown;
}

export type SessionV3SnapshotObserver = (observation: SessionV3SnapshotObservation) => void;

export type SessionV3ExecutionObserver = (observation: SessionV3ExecutionObservation) => void;

export type SessionV3BaseCommand =
	| UpdateSessionConfigurationCommand
	| RenameSessionCommand
	| DeleteSessionCommand
	| ContinueTurnCommand
	| ExecuteCallsCommand
	| RetryCallCommand
	| SkipCallCommand
	| CompleteCallAsErrorCommand
	| PauseTurnCommand
	| ResumeTurnCommand
	| CancelTurnCommand
	| EditAndResendCommand
	| UpdateContinuationInputCommand
	| SetAutomationHoldCommand;

export type SessionV3SkillTemplateCommand = SessionUserMessageSkillTemplateCommand;
export type SessionV3SkillTemplateResult = SessionUserMessageSkillTemplateResult;
export type SessionV3InstructionPreviewRequest = SessionInstructionSkillPreviewRequest;
export type SessionV3InstructionPreviewResult = SessionInstructionSkillPreviewResult;

export type SessionV3AppOpenCommand = MCPAppOpenViewCommand;
export type SessionV3AppExecuteToolCommand = MCPAppExecuteToolCommand;
export type SessionV3AppStageContextCommand = MCPAppStageContextCommand;
export type SessionV3AppReadResourceRequest = MCPAppReadResourceRequest;
export type SessionV3AppReadResourceResult = MCPAppResourceReadResult;

export type SessionV3BaseCommandMeta = SessionCommandMeta;
