import type {
	Session,
	SessionConfiguration,
	SessionConversationMessage,
	SessionSnapshot,
	SessionTurn,
	SessionTurnSnapshot,
	SessionUserInput,
} from '@/spec/session';
import type {
	SessionID,
	SessionOperationResolutionSummary,
	SessionRevision,
	SessionWaitResolution,
	TurnID,
} from '@/spec/session_base';
import type { SessionStoreConversationProjection } from '@/spec/sessionstore';

/**
 * Application-facing WorkflowSession terminology.
 *
 * Generated Go DTO names remain isolated below the Wails transport boundary.
 * Application code imports this module and does not consume versioned Session
 * contracts directly.
 */
export type WorkflowSessionID = SessionID;
export type WorkflowExecutionID = string;
export type WorkflowSessionCanonicalValue = unknown;

type WorkflowSessionRevision = SessionRevision;
type WorkflowSessionWorkItemID = string;
type WorkflowSessionProgramFrameID = string;
type WorkflowSessionAttemptID = string;
type WorkflowSessionWaitID = string;
type WorkflowSessionActivityID = string;
type WorkflowSessionTriggerID = string;
type WorkflowSessionTriggerOccurrenceID = string;

export enum WorkflowSessionActionKind {
	Tool = 'tool',
}

export enum WorkflowSessionActivityKind {
	Action = 'action',
	Workflow = 'workflow',
	Wait = 'wait',
}

export enum WorkflowSessionActivityVisibility {
	User = 'user',
	Audit = 'audit',
	Both = 'both',
}

export enum WorkflowSessionAttemptState {
	Intent = 'intent',
	Dispatched = 'dispatched',
	Confirmed = 'confirmed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Cancelled = 'cancelled',
}

export enum WorkflowSessionChildFrameLifetime {
	Attached = 'attached',
	Independent = 'independent',
}

export enum WorkflowSessionCompensationErrorPolicy {
	Continue = 'continue',
	Stop = 'stop',
}

export enum WorkflowSessionCompensationState {
	Pending = 'pending',
	Dispatching = 'dispatching',
	Completed = 'completed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Skipped = 'skipped',
}

export enum WorkflowSessionEffectKind {
	Read = 'read',
	Idempotent = 'idempotent',
	Keyed = 'keyed',
	NonIdempotent = 'nonIdempotent',
}

export enum WorkflowSessionEffectState {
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

export enum WorkflowSessionErrorCategory {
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

export enum WorkflowSessionExecutionChildLifetime {
	Root = 'root',
	Independent = 'independent',
}

export enum WorkflowSessionExecutionState {
	Queued = 'queued',
	Running = 'running',
	Waiting = 'waiting',
	Paused = 'paused',
	Cancelling = 'cancelling',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum WorkflowSessionExecutionOutcomeKind {
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum WorkflowSessionFramePortDeliveryMode {
	Deliver = 'deliver',
	ForwardOnly = 'forwardOnly',
}

export enum WorkflowSessionProgramFrameState {
	Queued = 'queued',
	Running = 'running',
	Waiting = 'waiting',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum WorkflowSessionResourceWaitReason {
	Concurrency = 'concurrency',
	Keyed = 'keyed',
	Rate = 'rate',
}

export enum WorkflowSessionRuntimeEventKind {
	SessionCreated = 'sessionCreated',
	SessionChanged = 'sessionChanged',
	SessionDeleted = 'sessionDeleted',
	ExecutionChanged = 'executionChanged',
	WorkChanged = 'workChanged',
	WaitChanged = 'waitChanged',
	RecoveryApplied = 'recoveryApplied',
}

export enum WorkflowSessionRuntimeEventOwner {
	Base = 'base',
	Workflow = 'workflow',
}

export enum WorkflowSessionTriggerOccurrenceState {
	Accepted = 'accepted',
	Started = 'started',
	Signalled = 'signalled',
	Queued = 'queued',
	Skipped = 'skipped',
	Replaced = 'replaced',
	Failed = 'failed',
}

export enum WorkflowSessionTriggerRegistrationState {
	Active = 'active',
	Disabled = 'disabled',
}

export enum WorkflowSessionWaitKind {
	Approval = 'approval',
	Manual = 'manual',
	Human = 'human',
	Timer = 'timer',
	Event = 'event',
	Channel = 'channel',
	Child = 'child',
	Recovery = 'recovery',
}

export enum WorkflowSessionWaitResolution {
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

export enum WorkflowSessionWaitStatus {
	Pending = 'pending',
	Resolving = 'resolving',
	Resolved = 'resolved',
	Expired = 'expired',
	Cancelled = 'cancelled',
	Invalid = 'invalid',
}

export enum WorkflowSessionWorkItemState {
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

export enum WorkflowSessionWorkItemType {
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

export enum WorkflowSessionWorkflowActivityPhase {
	Started = 'started',
	Signal = 'signal',
	Triggered = 'triggered',
	TriggerSignal = 'trigger-signal',
}

export enum WorkflowSessionWorkflowPortAccess {
	Read = 'read',
	Write = 'write',
	ReadWrite = 'read-write',
}

export enum WorkflowSessionWorkflowPortDirection {
	Input = 'input',
	Output = 'output',
}

export enum WorkflowSessionWorkflowStepOutcomeStatus {
	Succeeded = 'succeeded',
	Skipped = 'skipped',
	Cancelled = 'cancelled',
	Failed = 'failed',
	Uncertain = 'uncertain',
}

export enum WorkflowSessionWorkflowTriggerKind {
	Event = 'event',
	Schedule = 'schedule',
}

/**
 * Existing workflow-facing enum exports.
 */
export enum WorkflowActionKind {
	Tool = 'tool',
}

export enum WorkflowActivityKind {
	Action = 'action',
	Workflow = 'workflow',
	Wait = 'wait',
}

export enum WorkflowActivityPhase {
	Started = 'started',
	Signal = 'signal',
	Triggered = 'triggered',
	TriggerSignal = 'trigger-signal',
}

export enum WorkflowActivityVisibility {
	User = 'user',
	Audit = 'audit',
	Both = 'both',
}

export enum WorkflowExecutionOutcomeKind {
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum WorkflowWorkItemType {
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

export enum WorkflowSessionEventOwner {
	Base = 'base',
	Workflow = 'workflow',
}

export interface WorkflowSessionWorkflowCommandMeta {
	id: string;
	expectedSessionRevision?: WorkflowSessionRevision;
	expectedExecutionRevision?: WorkflowSessionRevision;
	expectedBindingGeneration?: WorkflowSessionRevision;
}

export interface WorkflowSessionSessionCommandMeta {
	id: string;
	expectedBaseRevision?: WorkflowSessionRevision;
	expectedWorkflowRevision?: WorkflowSessionRevision;
	expectedTurnRevision?: WorkflowSessionRevision;
	expectedExecutionRevision?: WorkflowSessionRevision;
	expectedBindingGeneration?: WorkflowSessionRevision;
}

export interface WorkflowSessionArtifactSelection {
	rootID: string;
	artifactID: string;
	expectedRevision?: WorkflowSessionRevision;
	expectedDigest?: string;
}

export interface WorkflowSessionSanitizedError {
	code: string;
	category?: WorkflowSessionErrorCategory;
	message: string;
	retryable?: boolean;
	stepPath?: string;
	effectState?: WorkflowSessionEffectState;
	details?: WorkflowSessionCanonicalValue;
	causes?: WorkflowSessionSanitizedError[];
}

export interface WorkflowSessionCommandRejection {
	code: string;
	message: string;
	owner?: 'base' | 'workflow' | 'turn' | 'execution' | 'binding' | 'conversation';
	retryable?: boolean;
	details?: WorkflowSessionCanonicalValue;
}

interface WorkflowSessionArtifactPin {
	rootID: string;
	artifactID: string;
	revision: WorkflowSessionRevision;
	digest: string;
}

interface WorkflowSessionExternalReceipt {
	system: string;
	reference: string;
	confirmedAt: string;
	effectState?: WorkflowSessionEffectState;
}

interface WorkflowSessionExecutionBudgetCost {
	amount: number;
	currency: string;
}

interface WorkflowSessionExecutionBudget {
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
	cost?: WorkflowSessionExecutionBudgetCost;
}

interface WorkflowSessionExecutionBudgetUsage {
	stepExecutions: number;
	callAttempts: number;
	modelTokens: number;
	messageCount: number;
	messageBytes: number;
	eventCount: number;
	eventBytes: number;
	cost: number;
}

interface WorkflowSessionEffectContract {
	kind: WorkflowSessionEffectKind;
	idempotencyKey?: string;
	keyedNative?: boolean;
	reconcile?: boolean;
	compensate?: boolean;
}

interface WorkflowSessionActivityAction {
	title: string;
	summary?: string;
	actionKind?: WorkflowSessionActionKind | WorkflowActionKind;
	outcome?: string;
	output?: WorkflowSessionCanonicalValue;
	error?: WorkflowSessionSanitizedError;
	receipt?: WorkflowSessionExternalReceipt;
}

interface WorkflowSessionActivityWorkflow {
	phase: WorkflowSessionWorkflowActivityPhase | WorkflowActivityPhase;
	summary?: string;
	path?: string;
	output?: WorkflowSessionCanonicalValue;
	error?: WorkflowSessionSanitizedError;
}

interface WorkflowSessionActivityWait {
	waitID: WorkflowSessionWaitID;
	status: WorkflowSessionWaitStatus;
	summary?: string;
	resolution?: WorkflowSessionWaitResolution;
	error?: WorkflowSessionSanitizedError;
}

interface WorkflowSessionPortPlan {
	name: string;
	direction: WorkflowSessionWorkflowPortDirection;
	stream?: boolean;
	schema: WorkflowSessionCanonicalValue;
	channelSchema: WorkflowSessionCanonicalValue;
	channel: string;
	access: WorkflowSessionWorkflowPortAccess;
	maxMessages?: number;
	maxBytes?: number;
	ownerFrameID?: WorkflowSessionProgramFrameID;
	parentFrameID?: WorkflowSessionProgramFrameID;
	declarationPath?: string;
}

interface WorkflowSessionPortInput {
	name: string;
	channel: string;
	cursor?: number;
	values?: WorkflowSessionCanonicalValue[];
	streamed?: boolean;
	captured?: boolean;
}

interface WorkflowSessionProgramFrameProgram {
	interpreterID: string;
	interpreterVersion: number;
	artifact?: WorkflowSessionArtifactPin;
	definitionDigest?: string;
	payload?: WorkflowSessionCanonicalValue;
}

interface WorkflowSessionProgramFrameRuntimeState {
	type: string;
	version: number;
	data?: WorkflowSessionCanonicalValue;
}

interface WorkflowSessionExecutionControls {
	paused: boolean;
	cancellationRequested: boolean;
}

interface WorkflowSessionTriggerExecution {
	registrationID: WorkflowSessionTriggerID;
	occurrenceID: WorkflowSessionTriggerOccurrenceID;
	instanceKey?: string;
	occurredAt: string;
}

interface WorkflowSessionWorkflowStepOutcome {
	id: string;
	status: WorkflowSessionWorkflowStepOutcomeStatus;
	output?: WorkflowSessionCanonicalValue;
	target?: string;
	receipt?: WorkflowSessionExternalReceipt;
	error?: WorkflowSessionSanitizedError;
	effectState?: WorkflowSessionEffectState;
	declarationPath?: string;
}

interface WorkflowSessionSessionClosing {
	commandID: string;
	baseDeleteCommandID: string;
	requestedAt: string;
	reason?: string;
}

interface WorkflowSessionPreparationFailure {
	code: string;
	message: string;
	resolution: SessionOperationResolutionSummary;
}

interface WorkflowSessionSubmitTurnLimits {
	maxModelOperations?: number;
	maxToolAttempts?: number;
}

interface WorkflowSessionWorkflowWaitActor {
	id: string;
	roles?: string[];
}

interface WorkflowSessionPublishConversationBoundary {
	revision: number;
	epoch: number;
	messageID?: string;
}

interface WorkflowSessionPublishConversationSourceOwner {
	category?: string;
	id?: string;
}

interface WorkflowSessionPublishConversationSource {
	owner: WorkflowSessionPublishConversationSourceOwner;
	turnID?: string;
	operationID?: string;
	messageIDs?: string[];
}

interface WorkflowSessionDirectToolTarget {
	kind: 'artifact' | 'mcp';
	artifact?: WorkflowSessionArtifactSelection;
	mcpServer?: WorkflowSessionArtifactSelection;
	mcpToolName?: string;
}

interface WorkflowSessionAttachmentDestinationDescription {
	key: string;
	displayName: string;
	description?: string;
}

interface WorkflowSessionTriggerDescription {
	name: string;
	displayName: string;
	description?: string;
}

interface WorkflowSessionPreparationParticipant {
	key: string;
	displayName: string;
	modelDisplayName?: string;
	modelSource?: string;
}

interface WorkflowSessionPreparationDiagnostic {
	code: string;
	message: string;
	severity: 'info' | 'warning' | 'error';
}

interface WorkflowSessionPreparationCommand {
	input: WorkflowSessionSubmitInput;
	configuration?: SessionConfiguration;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
	limits?: WorkflowSessionSubmitLimits;
	workflowSelection?: WorkflowSessionWorkflowSelectionRequest;
}

export interface WorkflowSessionActivity {
	id: WorkflowSessionActivityID;
	kind: WorkflowSessionActivityKind | WorkflowActivityKind;
	visibility: WorkflowSessionActivityVisibility | WorkflowActivityVisibility;
	createdAt: string;
	executionID?: WorkflowExecutionID;
	frameID?: WorkflowSessionProgramFrameID;
	workItemID?: WorkflowSessionWorkItemID;
	attemptID?: WorkflowSessionAttemptID;
	parentID?: WorkflowSessionActivityID;
	action?: WorkflowSessionActivityAction;
	workflow?: WorkflowSessionActivityWorkflow;
	wait?: WorkflowSessionActivityWait;
	[key: string]: unknown;
}

export interface WorkflowSessionWaitRequest {
	kind: WorkflowSessionWaitKind;
	summary?: WorkflowSessionCanonicalValue;
	inputSchema?: WorkflowSessionCanonicalValue;
	allowedResolutions: WorkflowSessionWaitResolution[];
	deadline?: string;
	runtimeBound: boolean;
	correlation?: WorkflowSessionCanonicalValue;
	correlationSchema?: WorkflowSessionCanonicalValue;
	dataSchema?: WorkflowSessionCanonicalValue;
	eventSource?: string;
	subscription?: string;
	subscriptionFrameID?: WorkflowSessionProgramFrameID;
	signal?: string;
	channel?: string;
	cursor?: number;
	consume?: boolean;
	request?: WorkflowSessionCanonicalValue;
	[key: string]: unknown;
}

export interface WorkflowSessionWait {
	id: WorkflowSessionWaitID;
	workItemID: WorkflowSessionWorkItemID;
	status: WorkflowSessionWaitStatus;
	request: WorkflowSessionWaitRequest;
	resolution?: WorkflowSessionWaitResolution;
	response?: WorkflowSessionCanonicalValue;
	createdAt: string;
	updatedAt: string;
	error?: WorkflowSessionSanitizedError;
	[key: string]: unknown;
}

export interface WorkflowSessionAttempt {
	id: WorkflowSessionAttemptID;
	workItemID: WorkflowSessionWorkItemID;
	state: WorkflowSessionAttemptState;
	number: number;
	idempotencyKey?: string;
	effectState?: WorkflowSessionEffectState;
	startedAt: string;
	deadline?: string;
	finishedAt?: string;
	receipt?: WorkflowSessionExternalReceipt;
	output?: WorkflowSessionCanonicalValue;
	error?: WorkflowSessionSanitizedError;
	[key: string]: unknown;
}

export interface WorkflowSessionWorkItem {
	id: WorkflowSessionWorkItemID;
	frameID: WorkflowSessionProgramFrameID;
	type: WorkflowSessionWorkItemType | WorkflowWorkItemType;
	originWorkItemID?: WorkflowSessionWorkItemID;
	state: WorkflowSessionWorkItemState;
	programPath?: string;
	declarationPath?: string;
	dependencies?: WorkflowSessionWorkItemID[];
	attemptIDs?: WorkflowSessionAttemptID[];
	deadline?: string;
	effect: WorkflowSessionEffectContract;
	effectState?: WorkflowSessionEffectState;
	automatic: boolean;
	budget?: WorkflowSessionExecutionBudget;
	budgetScopeID?: string;
	usage: WorkflowSessionExecutionBudgetUsage;
	cleanup?: boolean;
	sagaID?: string;
	requested: boolean;
	ports?: WorkflowSessionPortPlan[];
	portInputs?: WorkflowSessionPortInput[];
	input: Record<string, unknown>;
	output?: Record<string, unknown>;
	error?: WorkflowSessionSanitizedError;
	createdAt: string;
	updatedAt: string;
	dispatchedAt?: string;
	completedAt?: string;
	waitID?: WorkflowSessionWaitID;
	[key: string]: unknown;
}

export interface WorkflowSessionProgramFrame {
	id: WorkflowSessionProgramFrameID;
	parentFrameID?: WorkflowSessionProgramFrameID;
	lifetime?: WorkflowSessionChildFrameLifetime;
	cleanup?: boolean;
	depth?: number;
	program: WorkflowSessionProgramFrameProgram;
	state: WorkflowSessionProgramFrameRuntimeState;
	status: WorkflowSessionProgramFrameState;
	path?: string;
	cancellationRequested?: boolean;
	declarationPath?: string;
	createdAt: string;
	updatedAt: string;
	deadline?: string;
	budget?: WorkflowSessionExecutionBudget;
	usage: WorkflowSessionExecutionBudgetUsage;
	childFrameIDs?: WorkflowSessionProgramFrameID[];
	childExecutionIDs?: WorkflowExecutionID[];
	workItemIDs?: WorkflowSessionWorkItemID[];
	ports?: WorkflowSessionPortPlan[];
	portInputs?: WorkflowSessionPortInput[];
	portDelivery?: WorkflowSessionFramePortDeliveryMode;
	output?: WorkflowSessionCanonicalValue;
	receipt?: WorkflowSessionExternalReceipt;
	error?: WorkflowSessionSanitizedError;
	[key: string]: unknown;
}

export interface WorkflowSessionExecutionOutcome {
	kind: WorkflowSessionExecutionOutcomeKind | WorkflowExecutionOutcomeKind;
	code?: string;
	message?: string;
	error?: WorkflowSessionSanitizedError;
	completedAt: string;
}

export interface WorkflowSessionExecution {
	id: WorkflowExecutionID;
	sessionID: WorkflowSessionID;
	revision: WorkflowSessionRevision;
	state: WorkflowSessionExecutionState;
	createdAt: string;
	updatedAt: string;
	parentExecutionID?: WorkflowExecutionID;
	rootExecutionID?: WorkflowExecutionID;
	parentFrameID?: WorkflowSessionProgramFrameID;
	lifetime?: WorkflowSessionExecutionChildLifetime;
	owner?: string;
	cancelWithParent?: boolean;
	childBudget: WorkflowSessionExecutionBudget;
	childExecutionIDs?: WorkflowExecutionID[];
	deadline?: string;
	budget: WorkflowSessionExecutionBudget;
	usage: WorkflowSessionExecutionBudgetUsage;
	programFrames: WorkflowSessionProgramFrame[];
	workItems: WorkflowSessionWorkItem[];
	attempts: WorkflowSessionAttempt[];
	effects?: Record<string, unknown>[];
	trigger?: WorkflowSessionTriggerExecution;
	waits: WorkflowSessionWait[];
	signals?: Record<string, unknown>[];
	channels?: Record<string, unknown>[];
	controls: WorkflowSessionExecutionControls;
	outcome?: WorkflowSessionExecutionOutcome;
	eventSequence: number;
	[key: string]: unknown;
}

export interface WorkflowSessionTriggerOccurrence {
	id: WorkflowSessionTriggerOccurrenceID;
	source: string;
	sourceID: string;
	occurredAt: string;
	acceptedAt: string;
	data?: WorkflowSessionCanonicalValue;
	correlation?: WorkflowSessionCanonicalValue;
	input: WorkflowSessionCanonicalValue;
	instanceKey?: string;
	state: WorkflowSessionTriggerOccurrenceState;
	executionID?: WorkflowExecutionID;
	queuePosition?: number;
	error?: WorkflowSessionSanitizedError;
}

export interface WorkflowSessionTriggerRegistration {
	id: WorkflowSessionTriggerID;
	workflow: WorkflowSessionArtifactPin;
	program: WorkflowSessionProgramFrameProgram;
	triggerName: string;
	kind: WorkflowSessionWorkflowTriggerKind;
	state: WorkflowSessionTriggerRegistrationState;
	nextOccurrence?: string;
	lastOccurrence?: string;
	lastLocalOccurrence?: string;
	nextLocalOccurrence?: string;
	localOccurrenceSlots?: string[];
	occurrences?: WorkflowSessionTriggerOccurrence[];
	queue?: WorkflowSessionTriggerOccurrenceID[];
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowSessionWorkflowSelection {
	workflow: WorkflowSessionArtifactSelection;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
	generation: WorkflowSessionRevision;
	updatedAt: string;
	displayName?: string;
	description?: string;
}

export interface WorkflowSessionWorkflowSelectionRequest {
	workflow: WorkflowSessionArtifactSelection;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
}

export interface WorkflowSessionWorkflowState {
	workflowInitialized: boolean;
	revision: WorkflowSessionRevision;
	workflowSelection?: WorkflowSessionWorkflowSelection;
	closing?: WorkflowSessionSessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: string;
	activities?: WorkflowSessionActivity[];
	executions?: WorkflowSessionExecution[];
	triggers?: WorkflowSessionTriggerRegistration[];
	eventSequence: number;
	commands?: WorkflowSessionWorkflowCommandRecord[];
	[key: string]: unknown;
}

export interface WorkflowSessionWorkflowSession {
	base: Session;
	workflowInitialized: boolean;
	workflowRevision: WorkflowSessionRevision;
	workflowUpdatedAt: string;
	workflowSelection?: WorkflowSessionWorkflowSelection;
	closing?: WorkflowSessionSessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: string;
	timeline?: WorkflowSessionActivity[];
	executions?: WorkflowSessionExecution[];
	triggers?: WorkflowSessionTriggerRegistration[];
	workflowEventSequence: number;
	workflowCommands?: WorkflowSessionWorkflowCommandRecord[];
	[key: string]: unknown;
}

export interface WorkflowSessionWorkflowProjection {
	schemaVersion: string;
	sessionID: WorkflowSessionID;
	sessionRevision: WorkflowSessionRevision;
	activities: WorkflowSessionActivity[];
	executions: WorkflowSessionExecution[];
	stepOutcomes: WorkflowSessionWorkflowStepOutcomeProjection[];
}

export interface WorkflowSessionWorkflowStepOutcomeProjection {
	executionID: WorkflowExecutionID;
	frameID: WorkflowSessionProgramFrameID;
	outcomes: WorkflowSessionWorkflowStepOutcome[];
}

export interface WorkflowSessionUnifiedSessionSnapshot {
	base: SessionSnapshot;
	workflow: WorkflowSessionWorkflowProjection;
	selection?: WorkflowSessionWorkflowSelection;
	closing?: WorkflowSessionSessionClosing;
	ready: boolean;
	foregroundExecutionID?: WorkflowExecutionID;
	baseEventSequence: number;
	workflowEventSequence: number;
}

export interface WorkflowSessionTurnWorkflowProvenance {
	executionID: WorkflowExecutionID;
	workItemID: WorkflowSessionWorkItemID;
	frameID: WorkflowSessionProgramFrameID;
	attemptIDs?: WorkflowSessionAttemptID[];
	currentReference?: boolean;
}

export interface WorkflowSessionUnifiedTurnSnapshot {
	base: SessionTurnSnapshot;
	workflow?: WorkflowSessionTurnWorkflowProvenance[];
}

export type WorkflowSessionConversationProjection = SessionStoreConversationProjection;

export interface WorkflowSessionSessionListItem {
	id: WorkflowSessionID;
	revision: WorkflowSessionRevision;
	workflowRevision?: WorkflowSessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	workflowUpdatedAt: string;
	executionCount: number;
	activeExecutionIDs?: WorkflowExecutionID[];
	turnCount?: number;
	activeTurnIDs?: TurnID[];
}

export interface WorkflowSessionSessionPage {
	items: WorkflowSessionSessionListItem[];
	nextPageToken?: string;
}

export interface WorkflowSessionExecutionListItem {
	id: WorkflowExecutionID;
	revision: WorkflowSessionRevision;
	state: WorkflowSessionExecutionState;
	createdAt: string;
	updatedAt: string;
	outcome?: WorkflowSessionExecutionOutcome;
	waitCount: number;
}

export interface WorkflowSessionCommandReceipt {
	commandID: string;
	accepted: boolean;
	duplicate?: boolean;

	/**
	 * Durable admission checkpoint status when the backend can report it.
	 *
	 * Older backend builds can omit this field. `accepted` remains the
	 * compatibility admission fact until all transports return it.
	 */
	committed?: boolean;
	pending?: boolean;
	sessionID?: WorkflowSessionID;
	baseRevision?: WorkflowSessionRevision;
	workflowRevision?: WorkflowSessionRevision;
	sessionRevision?: WorkflowSessionRevision;
	turnRevision?: WorkflowSessionRevision;
	executionID?: WorkflowExecutionID;
	turnID?: TurnID;
	workflowEventSequence?: WorkflowSessionRevision;
	executionRevision?: WorkflowSessionRevision;
	messageIDs?: string[];
	activityIDs?: WorkflowSessionActivityID[];
	workItemIDs?: WorkflowSessionWorkItemID[];
	waitIDs?: WorkflowSessionWaitID[];
	appInstanceIDs?: string[];
	operationIDs?: string[];
	toolCallIDs?: string[];
	alreadyActiveToolCallIDs?: string[];
	starterText?: string;
	message?: string;
	rejection?: WorkflowSessionCommandRejection;
	preparationFailure?: WorkflowSessionPreparationFailure;
}

export interface WorkflowSessionWorkflowCommandRecord {
	id: string;
	fingerprint: string;
	receipt: WorkflowSessionCommandReceipt;
	recordedAt: string;
}

export interface WorkflowSessionSemanticExport {
	base: Session;
	workflow?: WorkflowSessionWorkflowState;
}

export interface WorkflowSessionCreateSessionCommand {
	meta: WorkflowSessionSessionCommandMeta;
	sessionID?: WorkflowSessionID;
	title?: string;
	defaults?: SessionConfiguration;
	workflow?: WorkflowSessionWorkflowSelectionRequest;
}

export interface WorkflowSessionSubmitInput {
	message?: SessionUserInput;
	data?: WorkflowSessionCanonicalValue;
}

export interface WorkflowSessionSubmitLimits {
	turn?: WorkflowSessionSubmitTurnLimits;
	execution?: WorkflowSessionExecutionBudget;
}

export interface WorkflowSessionSubmitCommand {
	meta: WorkflowSessionSessionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	input: WorkflowSessionSubmitInput;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSessionWorkflowSelectionRequest;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
	limits?: WorkflowSessionSubmitLimits;
	replaceMessageID?: string;
	carryForwardToolResultIDs?: string[];
}

export interface WorkflowSessionSetTriggerRegistrationStateCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	triggerID: WorkflowSessionTriggerID;
	state: WorkflowSessionTriggerRegistrationState;
}

export interface WorkflowSessionAcceptTriggerEventCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	source: string;
	eventID: string;
	name: string;
	data: WorkflowSessionCanonicalValue;
	correlation?: WorkflowSessionCanonicalValue;
	occurredAt: string;
}

export interface WorkflowSessionSignalExecutionCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	signalID?: string;
	source?: string;
	name: string;
	correlation?: WorkflowSessionCanonicalValue;
	data: WorkflowSessionCanonicalValue;
}

export interface WorkflowSessionExecuteWorkItemsCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	workItemIDs: WorkflowSessionWorkItemID[];
}

export interface WorkflowSessionRetryWorkItemCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	workItemID: WorkflowSessionWorkItemID;
}

export interface WorkflowSessionPauseExecutionCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowSessionResumeExecutionCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowSessionCancelExecutionCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	reason?: string;
}

export interface WorkflowSessionResolveWorkflowWaitCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	waitID: WorkflowSessionWaitID;
	resolution: WorkflowSessionWaitResolution;
	response?: WorkflowSessionCanonicalValue;
	actor?: WorkflowSessionWorkflowWaitActor;
}

export interface WorkflowSessionPublishConversationCommand {
	meta: WorkflowSessionWorkflowCommandMeta;
	sessionID: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	boundary: WorkflowSessionPublishConversationBoundary;
	source: WorkflowSessionPublishConversationSource;
	messages: SessionConversationMessage[];
}

export interface WorkflowSessionExecuteDirectToolCommand {
	invocationID?: string;
	origin?: 'model' | 'user' | 'app' | 'automation';
	target: WorkflowSessionDirectToolTarget;
	arguments?: WorkflowSessionCanonicalValue;
}

export interface WorkflowSessionResolveDirectToolWaitCommand {
	invocationID: string;
	resolution: SessionWaitResolution;
	input?: WorkflowSessionCanonicalValue;
}

export interface WorkflowSessionDirectToolResponse {
	invocationID: string;
	state: 'waiting' | 'completed';
	result?: Record<string, unknown>;
	wait?: Record<string, unknown>;
}

/**
 * Owner-aware notification metadata. Notifications request a snapshot refresh;
 * they never contain rendering state.
 */
export interface WorkflowSessionRuntimeEvent {
	sessionID: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	sequence: number;
	owner: WorkflowSessionRuntimeEventOwner | WorkflowSessionEventOwner;
	baseSequence?: number;
	workflowSequence?: number;
	kind: WorkflowSessionRuntimeEventKind;
	at: string;
}

/**
 * Existing workflow-facing contracts.
 */
export interface WorkflowSessionSelectionRequest {
	workflow: WorkflowSessionArtifactSelection;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
}

export interface WorkflowSessionCommandMeta {
	id: string;
	expectedBaseRevision?: SessionRevision;
	expectedWorkflowRevision?: SessionRevision;
	expectedTurnRevision?: SessionRevision;
	expectedExecutionRevision?: SessionRevision;
	expectedBindingGeneration?: SessionRevision;
}

export interface WorkflowExecutionCommandMeta {
	id: string;
	expectedSessionRevision?: SessionRevision;
	expectedExecutionRevision?: SessionRevision;
	expectedBindingGeneration?: SessionRevision;
}

export interface WorkflowSessionSelection {
	/**
	 * Captured user-facing facts remain usable if the current catalog item
	 * becomes unavailable. Never render Artifact identifiers as a fallback.
	 */
	workflow: WorkflowSessionArtifactSelection;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
	generation: SessionRevision;
	updatedAt: string;
	displayName?: string;
	description?: string;
}

export interface WorkflowSessionSnapshot {
	base: SessionSnapshot;
	workflow: WorkflowSessionWorkflowProjection;
	selection?: WorkflowSessionSelection;
	closing?: WorkflowSessionSessionClosing;
	ready: boolean;
	foregroundExecutionID?: WorkflowExecutionID;
	baseEventSequence: number;
	workflowEventSequence: number;
}

export interface WorkflowSessionTurnSnapshot {
	sessionID: WorkflowSessionID;
	baseRevision: SessionRevision;
	workflowRevision?: SessionRevision;
	turn: SessionTurn;
	provenance?: WorkflowSessionTurnWorkflowProvenance[];
}

export interface WorkflowExecution {
	id: WorkflowExecutionID;
	sessionID: WorkflowSessionID;
	revision: SessionRevision;
	state: WorkflowSessionExecutionState;
	createdAt: string;
	updatedAt: string;
	parentExecutionID?: WorkflowExecutionID;
	rootExecutionID?: WorkflowExecutionID;
	parentFrameID?: WorkflowSessionProgramFrameID;
	lifetime?: WorkflowSessionExecutionChildLifetime;
	owner?: string;
	cancelWithParent?: boolean;
	childBudget: WorkflowSessionExecutionBudget;
	childExecutionIDs?: WorkflowExecutionID[];
	deadline?: string;
	budget: WorkflowSessionExecutionBudget;
	usage: WorkflowSessionExecutionBudgetUsage;
	programFrames: WorkflowSessionProgramFrame[];
	workItems: WorkflowWorkItem[];
	attempts: WorkflowSessionAttempt[];
	effects?: Record<string, unknown>[];
	trigger?: WorkflowSessionTriggerExecution;
	waits: WorkflowWait[];
	signals?: Record<string, unknown>[];
	channels?: Record<string, unknown>[];
	controls: WorkflowSessionExecutionControls;
	outcome?: WorkflowExecutionOutcome;
	eventSequence: number;
	[key: string]: unknown;
}

export interface WorkflowActivity {
	id: WorkflowSessionActivityID;
	kind: WorkflowSessionActivityKind | WorkflowActivityKind;
	visibility: WorkflowSessionActivityVisibility | WorkflowActivityVisibility;
	createdAt: string;
	executionID?: WorkflowExecutionID;
	frameID?: WorkflowSessionProgramFrameID;
	workItemID?: WorkflowSessionWorkItemID;
	attemptID?: WorkflowSessionAttemptID;
	parentID?: WorkflowSessionActivityID;
	action?: WorkflowSessionActivityAction;
	workflow?: WorkflowSessionActivityWorkflow;
	wait?: WorkflowSessionActivityWait;
	[key: string]: unknown;
}

export interface WorkflowExecutionOutcome {
	kind: WorkflowSessionExecutionOutcomeKind | WorkflowExecutionOutcomeKind;
	code?: string;
	message?: string;
	error?: WorkflowSessionSanitizedError;
	completedAt: string;
}

export interface WorkflowWorkItem {
	id: WorkflowSessionWorkItemID;
	frameID: WorkflowSessionProgramFrameID;
	type: WorkflowSessionWorkItemType | WorkflowWorkItemType;
	originWorkItemID?: WorkflowSessionWorkItemID;
	state: WorkflowSessionWorkItemState;
	programPath?: string;
	declarationPath?: string;
	dependencies?: WorkflowSessionWorkItemID[];
	attemptIDs?: WorkflowSessionAttemptID[];
	deadline?: string;
	effect: WorkflowSessionEffectContract;
	effectState?: WorkflowSessionEffectState;
	automatic: boolean;
	budget?: WorkflowSessionExecutionBudget;
	budgetScopeID?: string;
	usage: WorkflowSessionExecutionBudgetUsage;
	cleanup?: boolean;
	sagaID?: string;
	requested: boolean;
	ports?: WorkflowSessionPortPlan[];
	portInputs?: WorkflowSessionPortInput[];
	input: Record<string, unknown>;
	output?: Record<string, unknown>;
	error?: WorkflowSessionSanitizedError;
	createdAt: string;
	updatedAt: string;
	dispatchedAt?: string;
	completedAt?: string;
	waitID?: WorkflowSessionWaitID;
	[key: string]: unknown;
}

export interface WorkflowWait {
	id: WorkflowSessionWaitID;
	workItemID: WorkflowSessionWorkItemID;
	status: WorkflowSessionWaitStatus;
	request: WorkflowSessionWaitRequest;
	resolution?: WorkflowSessionWaitResolution;
	response?: WorkflowSessionCanonicalValue;
	createdAt: string;
	updatedAt: string;
	error?: WorkflowSessionSanitizedError;
	[key: string]: unknown;
}

export interface WorkflowSessionListItem {
	id: WorkflowExecutionID;
	revision: SessionRevision;
	state: WorkflowSessionExecutionState;
	createdAt: string;
	updatedAt: string;
	outcome?: WorkflowExecutionOutcome;
	waitCount: number;
}

export interface WorkflowSessionPage {
	items: WorkflowSessionSessionListItem[];
	nextPageToken?: string;
}

export interface WorkflowAcceptTriggerEventCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	source: string;
	eventID: string;
	name: string;
	data: WorkflowSessionCanonicalValue;
	correlation?: WorkflowSessionCanonicalValue;
	occurredAt: string;
}

export interface WorkflowCancelExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	reason?: string;
}

export interface WorkflowCreateSessionCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID?: WorkflowSessionID;
	title?: string;
	defaults?: SessionConfiguration;
	workflow?: WorkflowSessionSelectionRequest;
}

export interface WorkflowDirectToolResponse {
	invocationID: string;
	state: 'waiting' | 'completed';
	result?: Record<string, unknown>;
	wait?: Record<string, unknown>;
}

export interface WorkflowExecuteDirectToolCommand {
	invocationID?: string;
	origin?: 'model' | 'user' | 'app' | 'automation';
	target: WorkflowSessionDirectToolTarget;
	arguments?: WorkflowSessionCanonicalValue;
}

export interface WorkflowExecuteWorkItemsCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	workItemIDs: WorkflowSessionWorkItemID[];
}

export interface WorkflowPauseExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowPublishConversationCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID?: WorkflowExecutionID;
	boundary: WorkflowSessionPublishConversationBoundary;
	source: WorkflowSessionPublishConversationSource;
	messages: SessionConversationMessage[];
}

export interface WorkflowResolveDirectToolWaitCommand {
	invocationID: string;
	resolution: SessionWaitResolution;
	input?: WorkflowSessionCanonicalValue;
}

export interface WorkflowResolveWorkflowWaitCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	waitID: WorkflowSessionWaitID;
	resolution: WorkflowSessionWaitResolution;
	response?: WorkflowSessionCanonicalValue;
	actor?: WorkflowSessionWorkflowWaitActor;
}

export interface WorkflowResumeExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowRetryWorkItemCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	workItemID: WorkflowSessionWorkItemID;
}

export interface WorkflowSetTriggerRegistrationStateCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	triggerID: WorkflowSessionTriggerID;
	state: WorkflowSessionTriggerRegistrationState;
}

export interface WorkflowSignalExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: WorkflowSessionID;
	executionID: WorkflowExecutionID;
	signalID?: string;
	source?: string;
	name: string;
	correlation?: WorkflowSessionCanonicalValue;
	data: WorkflowSessionCanonicalValue;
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
	supportedAttachmentDestinations?: WorkflowSessionAttachmentDestinationDescription[];
	triggerDescriptions?: WorkflowSessionTriggerDescription[];
}

export interface WorkflowSessionPreparationSummary {
	workflow: WorkflowSessionWorkflowOption;
	effectiveModelCount: number;
	participants: WorkflowSessionPreparationParticipant[];
	diagnostics?: WorkflowSessionPreparationDiagnostic[];
}

export interface WorkflowSessionDiscoveryAPI {
	listWorkflowOptions(): Promise<WorkflowSessionWorkflowOption[]>;
	getWorkflowEntryDescription(selection?: WorkflowSessionSelectionRequest): Promise<WorkflowSessionEntryDescription>;
	prepareSubmission(command: WorkflowSessionPreparationCommand): Promise<WorkflowSessionPreparationSummary>;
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

export type WorkflowSessionSnapshotObserver = (observation: WorkflowSessionSnapshotObservation) => void;

export type WorkflowExecutionObserver = (observation: WorkflowExecutionObservation) => void;

export type WorkflowSessionTurnObserver = (observation: WorkflowSessionTurnObservation) => void;
