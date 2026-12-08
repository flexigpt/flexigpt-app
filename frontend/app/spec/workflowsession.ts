import type {
	Session,
	SessionConfiguration,
	SessionConversationMessage,
	SessionSnapshot,
	SessionTurn,
	SessionTurnLimits,
	SessionTurnSnapshot,
	SessionUserInput,
} from '@/spec/session';
import type {
	SessionID,
	SessionOpaqueJSON,
	SessionOperationPreparationFailureDetails,
	SessionRevision,
	SessionWaitResolution,
	SessionWaitStatus,
	TurnID,
} from '@/spec/session_base';

export type WorkflowExecutionID = string;

type WorkflowSessionWorkItemID = string;
type WorkflowSessionProgramFrameID = string;
type WorkflowSessionAttemptID = string;
type WorkflowSessionWaitID = string;
type WorkflowSessionActivityID = string;
type WorkflowSessionTriggerID = string;
type WorkflowSessionTriggerOccurrenceID = string;

export enum WorkflowActionKind {
	Tool = 'tool',
}

export enum WorkflowActivityKind {
	Action = 'action',
	Workflow = 'workflow',
	Wait = 'wait',
}

export enum WorkflowActivityVisibility {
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

export enum WorkflowSessionEventOwner {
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

export enum WorkflowActivityPhase {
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

export enum WorkflowExecutionOutcomeKind {
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export interface WorkflowSessionArtifactSelection {
	rootID: string;
	artifactID: string;
	expectedRevision?: SessionRevision;
	expectedDigest?: string;
}

export interface WorkflowSessionSanitizedError {
	code: string;
	category?: WorkflowSessionErrorCategory;
	message: string;
	retryable?: boolean;
	stepPath?: string;
	effectState?: WorkflowSessionEffectState;
	details?: SessionOpaqueJSON;
	causes?: WorkflowSessionSanitizedError[];
}

interface WorkflowSessionCommandRejection {
	code: string;
	message: string;
	owner?: 'base' | 'workflow' | 'turn' | 'execution' | 'binding' | 'conversation';
	retryable?: boolean;
	details?: SessionOpaqueJSON;
}

interface WorkflowSessionArtifactPin {
	rootID: string;
	artifactID: string;
	revision: SessionRevision;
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
	actionKind?: WorkflowActionKind;
	outcome?: string;
	output?: SessionOpaqueJSON;
	error?: WorkflowSessionSanitizedError;
	receipt?: WorkflowSessionExternalReceipt;
}

interface WorkflowSessionActivityWorkflow {
	phase: WorkflowActivityPhase;
	summary?: string;
	path?: string;
	output?: SessionOpaqueJSON;
	error?: WorkflowSessionSanitizedError;
}

interface WorkflowSessionActivityWait {
	waitID: WorkflowSessionWaitID;
	status: SessionWaitStatus;
	summary?: string;
	resolution?: WorkflowSessionWaitResolution;
	error?: WorkflowSessionSanitizedError;
}

interface WorkflowSessionPortPlan {
	name: string;
	direction: WorkflowSessionWorkflowPortDirection;
	stream?: boolean;
	schema: SessionOpaqueJSON;
	channelSchema: SessionOpaqueJSON;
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
	values?: SessionOpaqueJSON[];
	streamed?: boolean;
	captured?: boolean;
}

interface WorkflowSessionProgramFrameProgram {
	interpreterID: string;
	interpreterVersion: number;
	artifact?: WorkflowSessionArtifactPin;
	definitionDigest?: string;
	payload?: SessionOpaqueJSON;
}

interface WorkflowSessionProgramFrameRuntimeState {
	type: string;
	version: number;
	data?: SessionOpaqueJSON;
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
	output?: SessionOpaqueJSON;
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

export interface WorkflowSessionWaitRequest {
	kind: WorkflowSessionWaitKind;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	allowedResolutions: WorkflowSessionWaitResolution[];
	deadline?: string;
	runtimeBound: boolean;
	correlation?: SessionOpaqueJSON;
	correlationSchema?: SessionOpaqueJSON;
	dataSchema?: SessionOpaqueJSON;
	eventSource?: string;
	subscription?: string;
	subscriptionFrameID?: WorkflowSessionProgramFrameID;
	signal?: string;
	channel?: string;
	cursor?: number;
	consume?: boolean;
	request?: SessionOpaqueJSON;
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
	output?: SessionOpaqueJSON;
	error?: WorkflowSessionSanitizedError;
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
	output?: SessionOpaqueJSON;
	receipt?: WorkflowSessionExternalReceipt;
	error?: WorkflowSessionSanitizedError;
	[key: string]: unknown;
}

export interface WorkflowSessionTriggerOccurrence {
	id: WorkflowSessionTriggerOccurrenceID;
	source: string;
	sourceID: string;
	occurredAt: string;
	acceptedAt: string;
	data?: SessionOpaqueJSON;
	correlation?: SessionOpaqueJSON;
	input: SessionOpaqueJSON;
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

export interface WorkflowSessionWorkflowState {
	workflowInitialized: boolean;
	revision: SessionRevision;
	workflowSelection?: WorkflowSessionSelection;
	closing?: WorkflowSessionSessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: string;
	activities?: WorkflowActivity[];
	executions?: WorkflowExecution[];
	triggers?: WorkflowSessionTriggerRegistration[];
	eventSequence: number;
	commands?: WorkflowSessionWorkflowCommandRecord[];
	[key: string]: unknown;
}

export interface WorkflowSessionWorkflowSession {
	base: Session;
	workflowInitialized: boolean;
	workflowRevision: SessionRevision;
	workflowUpdatedAt: string;
	workflowSelection?: WorkflowSessionSelection;
	closing?: WorkflowSessionSessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: string;
	timeline?: WorkflowActivity[];
	executions?: WorkflowExecution[];
	triggers?: WorkflowSessionTriggerRegistration[];
	workflowEventSequence: number;
	workflowCommands?: WorkflowSessionWorkflowCommandRecord[];
	[key: string]: unknown;
}

export interface WorkflowSessionWorkflowProjection {
	schemaVersion: string;
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	activities: WorkflowActivity[];
	executions: WorkflowExecution[];
	stepOutcomes: WorkflowSessionWorkflowStepOutcomeProjection[];
}

export interface WorkflowSessionWorkflowStepOutcomeProjection {
	executionID: WorkflowExecutionID;
	frameID: WorkflowSessionProgramFrameID;
	outcomes: WorkflowSessionWorkflowStepOutcome[];
}

interface WorkflowSessionTurnWorkflowProvenance {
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

export interface WorkflowSessionSessionListItem {
	id: SessionID;
	revision: SessionRevision;
	workflowRevision?: SessionRevision;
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

export interface WorkflowExecutionOutcome {
	kind: WorkflowExecutionOutcomeKind;
	code?: string;
	message?: string;
	error?: WorkflowSessionSanitizedError;
	completedAt: string;
}

export interface WorkflowSessionExecutionListItem {
	id: WorkflowExecutionID;
	revision: SessionRevision;
	state: WorkflowSessionExecutionState;
	createdAt: string;
	updatedAt: string;
	outcome?: WorkflowExecutionOutcome;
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
	sessionID?: SessionID;
	baseRevision?: SessionRevision;
	workflowRevision?: SessionRevision;
	sessionRevision?: SessionRevision;
	turnRevision?: SessionRevision;
	executionID?: WorkflowExecutionID;
	turnID?: TurnID;
	workflowEventSequence?: SessionRevision;
	executionRevision?: SessionRevision;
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
	preparationFailure?: SessionOperationPreparationFailureDetails;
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

export interface WorkflowSessionSubmitInput {
	message?: SessionUserInput;
	data?: SessionOpaqueJSON;
}

export interface WorkflowSessionSubmitLimits {
	turn?: SessionTurnLimits;
	execution?: WorkflowSessionExecutionBudget;
}

export interface WorkflowSessionCommandMeta {
	id: string;
	expectedBaseRevision?: SessionRevision;
	expectedWorkflowRevision?: SessionRevision;
	expectedTurnRevision?: SessionRevision;
	expectedExecutionRevision?: SessionRevision;
	expectedBindingGeneration?: SessionRevision;
}

export interface WorkflowSessionSubmitCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	input: WorkflowSessionSubmitInput;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSessionSelectionRequest;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
	limits?: WorkflowSessionSubmitLimits;
	replaceMessageID?: string;
	carryForwardToolResultIDs?: string[];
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
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	sequence: number;
	owner: WorkflowSessionEventOwner;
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
	sessionID: SessionID;
	baseRevision: SessionRevision;
	workflowRevision?: SessionRevision;
	turn: SessionTurn;
	provenance?: WorkflowSessionTurnWorkflowProvenance[];
}

export interface WorkflowExecution {
	id: WorkflowExecutionID;
	sessionID: SessionID;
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
	kind: WorkflowActivityKind;
	visibility: WorkflowActivityVisibility;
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

export interface WorkflowWorkItem {
	id: WorkflowSessionWorkItemID;
	frameID: WorkflowSessionProgramFrameID;
	type: WorkflowWorkItemType;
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
	status: SessionWaitStatus;
	request: WorkflowSessionWaitRequest;
	resolution?: WorkflowSessionWaitResolution;
	response?: SessionOpaqueJSON;
	createdAt: string;
	updatedAt: string;
	error?: WorkflowSessionSanitizedError;
	[key: string]: unknown;
}

export interface WorkflowAcceptTriggerEventCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	source: string;
	eventID: string;
	name: string;
	data: SessionOpaqueJSON;
	correlation?: SessionOpaqueJSON;
	occurredAt: string;
}

export interface WorkflowCancelExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	reason?: string;
}

export interface WorkflowCreateSessionCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID?: SessionID;
	title?: string;
	defaults?: SessionConfiguration;
	workflow?: WorkflowSessionSelectionRequest;
}

export interface WorkflowExecuteDirectToolCommand {
	invocationID?: string;
	origin?: 'model' | 'user' | 'app' | 'automation';
	target: WorkflowSessionDirectToolTarget;
	arguments?: SessionOpaqueJSON;
}

export interface WorkflowExecuteWorkItemsCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	workItemIDs: WorkflowSessionWorkItemID[];
}

export interface WorkflowPauseExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowPublishConversationCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	boundary: WorkflowSessionPublishConversationBoundary;
	source: WorkflowSessionPublishConversationSource;
	messages: SessionConversationMessage[];
}

export interface WorkflowResolveDirectToolWaitCommand {
	invocationID: string;
	resolution: SessionWaitResolution;
	input?: SessionOpaqueJSON;
}

export interface WorkflowResolveWorkflowWaitCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	waitID: WorkflowSessionWaitID;
	resolution: WorkflowSessionWaitResolution;
	response?: SessionOpaqueJSON;
	actor?: WorkflowSessionWorkflowWaitActor;
}

export interface WorkflowResumeExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowRetryWorkItemCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	workItemID: WorkflowSessionWorkItemID;
}

export interface WorkflowSetTriggerRegistrationStateCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	triggerID: WorkflowSessionTriggerID;
	state: WorkflowSessionTriggerRegistrationState;
}

export interface WorkflowSignalExecutionCommand {
	meta: WorkflowExecutionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	signalID?: string;
	source?: string;
	name: string;
	correlation?: SessionOpaqueJSON;
	data: SessionOpaqueJSON;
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
	sessionID?: SessionID;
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
	sessionID?: SessionID;
	executionID?: WorkflowExecutionID;
	event?: WorkflowSessionRuntimeEvent;
	error?: unknown;
}
