import type {
	Session,
	SessionCapturedInvocation,
	SessionConfiguration,
	SessionConversationBoundary,
	SessionConversationMessage,
	SessionInteractionScope,
	SessionMessageProvenance,
	SessionOperationResolutionSummary,
	SessionPreparedConversationInput,
	SessionRuntimeEvent,
	SessionSnapshot,
	SessionTurnExecutionPolicy,
	SessionTurnLimits,
	SessionTurnOwner,
	SessionTurnSnapshot,
	SessionUserInput,
} from '@/spec/session_base';
import type {
	AppInstanceID,
	CommandID,
	MessageID,
	ModelOperationID,
	SessionArtifactPin,
	SessionArtifactSelection,
	SessionID,
	SessionOpaqueJSON,
	SessionRevision,
	ToolAttemptID,
	ToolCallID,
	ToolResultID,
	TurnID,
	WaitID,
} from '@/spec/session_base_core';
import type { DirectToolInvocation, ToolExecutionResult } from '@/spec/session_base_tool';
import type { WorkflowSelectionRequest } from '@/spec/workflow';

/**
 * Durable Workflow extension and unified BaseSession plus Workflow contracts.
 */

export type WorkflowExecutionID = string;

type WorkflowActivityID = string;
type WorkflowProgramFrameID = string;
type WorkflowAttemptID = string;
type WorkflowTriggerID = string;
type WorkflowTriggerOccurrenceID = string;
type WorkflowEffectRecordID = string;

/**
 * Exact frontend projection of generated `workflowsession.WorkItemID`.
 *
 * The current backend exposes only the recovery work item as externally
 * addressable. Keep this as a closed enum until the backend adds additional
 * Wails-visible work item IDs. Do not convert this type to string only from
 * a future runtime implementation change.
 */
export enum WorkflowWorkItemID {
	RecoveryReview = 'recovery',
}

type WorkflowDuration = string;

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

export enum WorkflowAttemptState {
	Intent = 'intent',
	Dispatched = 'dispatched',
	Confirmed = 'confirmed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Cancelled = 'cancelled',
}

export enum WorkflowChildFrameLifetime {
	Attached = 'attached',
	Independent = 'independent',
}

export enum WorkflowCompensationErrorPolicy {
	Continue = 'continue',
	Stop = 'stop',
}

export enum WorkflowCompensationState {
	Pending = 'pending',
	Dispatching = 'dispatching',
	Completed = 'completed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Skipped = 'skipped',
}

export enum WorkflowEffectKind {
	Read = 'read',
	Idempotent = 'idempotent',
	Keyed = 'keyed',
	NonIdempotent = 'nonIdempotent',
}

export enum WorkflowEffectState {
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

export enum WorkflowErrorCategory {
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

/**
 * Deliberately distinct from `SessionTurnState`.
 */
export enum WorkflowExecutionState {
	Queued = 'queued',
	Running = 'running',
	Waiting = 'waiting',
	Paused = 'paused',
	Cancelling = 'cancelling',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum WorkflowExecutionChildLifetime {
	Root = 'root',
	Independent = 'independent',
}

/**
 * Deliberately distinct from `SessionTurnOutcomeKind`.
 */
export enum WorkflowExecutionOutcomeKind {
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum WorkflowFramePortDeliveryMode {
	Deliver = 'deliver',
	ForwardOnly = 'forwardOnly',
}

export enum WorkflowProgramFrameState {
	Queued = 'queued',
	Running = 'running',
	Waiting = 'waiting',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum WorkflowResourceWaitReason {
	Concurrency = 'concurrency',
	Keyed = 'keyed',
	Rate = 'rate',
}

export enum WorkflowTriggerOccurrenceState {
	Accepted = 'accepted',
	Started = 'started',
	Signalled = 'signalled',
	Queued = 'queued',
	Skipped = 'skipped',
	Replaced = 'replaced',
	Failed = 'failed',
}

export enum WorkflowTriggerRegistrationState {
	Active = 'active',
	Disabled = 'disabled',
}

export enum WorkflowWaitKind {
	Approval = 'approval',
	Manual = 'manual',
	Human = 'human',
	Timer = 'timer',
	Event = 'event',
	Channel = 'channel',
	Child = 'child',
	Recovery = 'recovery',
}

/** @public */
export enum WorkflowWaitStatus {
	Pending = 'pending',
	Resolving = 'resolving',
	Resolved = 'resolved',
	Expired = 'expired',
	Cancelled = 'cancelled',
	Invalid = 'invalid',
}

export enum WorkflowWaitResolution {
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

export enum WorkflowWorkItemState {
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

export enum WorkflowPortAccess {
	Read = 'read',
	Write = 'write',
	ReadWrite = 'read-write',
}

export enum WorkflowPortDirection {
	Input = 'input',
	Output = 'output',
}

export enum WorkflowStepOutcomeStatus {
	Succeeded = 'succeeded',
	Skipped = 'skipped',
	Cancelled = 'cancelled',
	Failed = 'failed',
	Uncertain = 'uncertain',
}

export enum WorkflowTriggerKind {
	Event = 'event',
	Schedule = 'schedule',
}

/** @public */
export enum SessionWorkflowSubmissionState {
	PendingInput = 'pendingInput',
	Starting = 'starting',
	Started = 'started',
	Failed = 'failed',
}

/** @public */
export enum SessionWorkflowPublicationState {
	Pending = 'pending',
	Delivered = 'delivered',
	Failed = 'failed',
}

export enum WorkflowRuntimeEventKind {
	SessionCreated = 'sessionCreated',
	SessionChanged = 'sessionChanged',
	ExecutionChanged = 'executionChanged',
	WorkChanged = 'workChanged',
	WaitChanged = 'waitChanged',
	RecoveryApplied = 'recoveryApplied',
}

export enum WorkflowSessionEventOwner {
	Base = 'base',
	Workflow = 'workflow',
}

export interface WorkflowSanitizedError {
	code: string;
	category?: WorkflowErrorCategory;
	message: string;
	retryable?: boolean;
	stepPath?: string;
	effectState?: WorkflowEffectState;
	details?: SessionOpaqueJSON;
	causes?: WorkflowSanitizedError[];
}

/** @public */
export interface WorkflowExternalReceipt {
	system: string;
	reference: string;
	confirmedAt: string;
	effectState?: WorkflowEffectState;
}

/** @public */
export interface WorkflowExecutionBudgetCost {
	amount: number;
	currency: string;
}

/** @public */
export interface WorkflowExecutionBudget {
	duration?: WorkflowDuration;
	stepExecutions?: number;
	callAttempts?: number;
	workflowDepth?: number;
	concurrency?: number;
	modelTokens?: number;
	messageCount?: number;
	messageBytes?: number;
	eventCount?: number;
	eventBytes?: number;
	cleanupDuration?: WorkflowDuration;
	cost?: WorkflowExecutionBudgetCost;
}

/** @public */
export interface WorkflowExecutionBudgetUsage {
	stepExecutions: number;
	callAttempts: number;
	modelTokens: number;
	messageCount: number;
	messageBytes: number;
	eventCount: number;
	eventBytes: number;
	cost: number;
}

/** @public */
export interface WorkflowCleanupState {
	active: boolean;
	startedAt?: string;
	deadline?: string;
	stopping?: boolean;
	expired?: boolean;
	primary?: WorkflowSanitizedError;
}

/** @public */
export interface WorkflowEffectContract {
	kind: WorkflowEffectKind;
	idempotencyKey?: string;
	keyedNative?: boolean;
	reconcile?: boolean;
	compensate?: boolean;
}

interface WorkflowActionActivity {
	title: string;
	summary?: string;
	actionKind?: WorkflowActionKind;
	outcome?: string;
	output?: SessionOpaqueJSON;
	error?: WorkflowSanitizedError;
	receipt?: WorkflowExternalReceipt;
}

interface WorkflowActivityDetail {
	phase: WorkflowActivityPhase;
	summary?: string;
	path?: string;
	output?: SessionOpaqueJSON;
	error?: WorkflowSanitizedError;
}

interface WorkflowWaitActivity {
	waitID: WaitID;
	status: WorkflowWaitStatus;
	summary?: string;
	resolution?: WorkflowWaitResolution;
	error?: WorkflowSanitizedError;
}

export interface WorkflowActivity {
	id: WorkflowActivityID;
	kind: WorkflowActivityKind;
	visibility: WorkflowActivityVisibility;
	createdAt: string;
	executionID?: WorkflowExecutionID;
	frameID?: WorkflowProgramFrameID;
	workItemID?: WorkflowWorkItemID;
	attemptID?: WorkflowAttemptID;
	parentID?: WorkflowActivityID;
	action?: WorkflowActionActivity;
	workflow?: WorkflowActivityDetail;
	wait?: WorkflowWaitActivity;
}

interface WorkflowPortPlan {
	name: string;
	direction: WorkflowPortDirection;
	stream?: boolean;
	schema: SessionOpaqueJSON;
	channelSchema: SessionOpaqueJSON;
	channel: string;
	access: WorkflowPortAccess;
	maxMessages?: number;
	maxBytes?: number;
	ownerFrameID?: WorkflowProgramFrameID;
	parentFrameID?: WorkflowProgramFrameID;
	declarationPath?: string;
}

interface WorkflowPortInput {
	name: string;
	channel: string;
	cursor?: number;
	values?: SessionOpaqueJSON[];
	streamed?: boolean;
	captured?: boolean;
}

interface WorkflowPortStream {
	name: string;
	nextSequence: number;
	attemptID?: WorkflowAttemptID;
}

interface WorkflowProgramSnapshot {
	interpreterID: string;
	interpreterVersion: number;
	artifact?: SessionArtifactPin;
	definitionDigest?: string;
	payload?: SessionOpaqueJSON;
}

interface WorkflowProgramState {
	type: string;
	version: number;
	data?: SessionOpaqueJSON;
}

interface WorkflowEvaluationBoundary {
	declarationPath: string;
	logicalTime: string;
	messages?: SessionOpaqueJSON;
}

interface WorkflowCompletionHandle {
	workItemID?: WorkflowWorkItemID;
	frameID?: WorkflowProgramFrameID;
	executionID?: WorkflowExecutionID;
}

interface WorkflowTimerWait {
	scheduledAt: string;
	fireAt: string;
}

interface WorkflowWaitAssignees {
	users?: string[];
	roles?: string[];
}

export interface WorkflowWaitRequest {
	kind: WorkflowWaitKind;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	allowedResolutions: WorkflowWaitResolution[];
	deadline?: string;
	runtimeBound: boolean;
	correlation?: SessionOpaqueJSON;
	correlationSchema?: SessionOpaqueJSON;
	dataSchema?: SessionOpaqueJSON;
	eventSource?: string;
	/**
	 * Generated `WorkflowWaitFilter` contains interpreter state and program
	 * expressions. It is intentionally removed from the frontend read model
	 * until the backend exposes a dedicated safe projection.
	 */
	subscription?: string;
	subscriptionFrameID?: WorkflowProgramFrameID;
	signal?: string;
	channel?: string;
	cursor?: number;
	consume?: boolean;
	completion?: WorkflowCompletionHandle;
	timer?: WorkflowTimerWait;
	assignees?: WorkflowWaitAssignees;
	request?: SessionOpaqueJSON;
}

interface WorkflowHumanActor {
	id: string;
	roles?: string[];
}

interface WorkflowWaitResolutionIntent {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	waitID: WaitID;
	resolution: WorkflowWaitResolution;
	response?: SessionOpaqueJSON;
	actor?: WorkflowHumanActor;
	receipt: WorkflowCommandReceipt;
	requestedAt: string;
}

export interface WorkflowWait {
	id: WaitID;
	workItemID: WorkflowWorkItemID;
	status: WorkflowWaitStatus;
	request: WorkflowWaitRequest;
	resolution?: WorkflowWaitResolution;
	response?: SessionOpaqueJSON;
	createdAt: string;
	updatedAt: string;
	resolvedBy?: WorkflowHumanActor;
	error?: WorkflowSanitizedError;
	resolutionIntent?: WorkflowWaitResolutionIntent;
}

export interface WorkflowAttempt {
	id: WorkflowAttemptID;
	workItemID: WorkflowWorkItemID;
	state: WorkflowAttemptState;
	baseTurnID?: TurnID;
	number: number;
	idempotencyKey?: string;
	effectState?: WorkflowEffectState;
	startedAt: string;
	deadline?: string;
	finishedAt?: string;
	receipt?: WorkflowExternalReceipt;
	output?: WorkflowWorkItemOutput;
	error?: WorkflowSanitizedError;
}

interface WorkflowBaseTurnAdmission {
	foreground?: boolean;
	conversation?: SessionConversationBoundary;
	currentMessageID?: MessageID;
	reuseConversationInput?: boolean;
	currentContext?: string[];
	limits?: SessionTurnLimits;
	owner: SessionTurnOwner;
	scope: SessionInteractionScope;
	policy: SessionTurnExecutionPolicy;
	defaults: SessionConfiguration;
	capturedInvocation?: SessionCapturedInvocation;
	history?: SessionConversationMessage[];
	current: SessionConversationMessage;
}

/** @public */
export enum WorkflowBaseTurnControlKind {
	Cancel = 'cancel',
}

/** @public */
export enum WorkflowBaseTurnControlState {
	Pending = 'pending',
	Delivered = 'delivered',
	Failed = 'failed',
}

interface WorkflowBaseTurnControl {
	kind: WorkflowBaseTurnControlKind;
	commandID: CommandID;
	state: WorkflowBaseTurnControlState;
	error?: string;
}

interface WorkflowBaseTurnOperationUsage {
	operationID: ModelOperationID;
	tokens: number;
	settled: boolean;
}

interface WorkflowBaseTurnReference {
	turnID: TurnID;
	commandID: CommandID;
	admitted: boolean;
	controls?: WorkflowBaseTurnControl[];
	constraintError?: WorkflowSanitizedError;
	accountedOperations?: WorkflowBaseTurnOperationUsage[];
	accountedToolAttempts?: ToolAttemptID[];
}

interface WorkflowConversationHandoffIntent {
	id: string;
	conversationID: string;
	owner?: string;
	targetAgent: SessionArtifactPin;
	restoreOnCompletion: boolean;
}

interface WorkflowBaseTurnWork {
	admission?: WorkflowBaseTurnAdmission;
	reference?: WorkflowBaseTurnReference;
	handoff?: WorkflowConversationHandoffIntent;
	retrySourceTurnID?: TurnID;
}

interface WorkflowBaseTurnOutput {
	turnID: TurnID;
	operationID?: ModelOperationID;
	text?: string;
}

interface WorkflowToolWork {
	invocation: DirectToolInvocation;
}

interface WorkflowChildCallWork {
	target: string;
	input: SessionOpaqueJSON;
	context?: SessionOpaqueJSON;
	completion: WorkflowCompletionHandle;
}

interface WorkflowTransformWork {
	input: SessionOpaqueJSON;
	outputSchema?: SessionOpaqueJSON;
}

interface WorkflowConditionWork {
	input: SessionOpaqueJSON;
}

interface WorkflowStateAssignment {
	path: string;
	value: SessionOpaqueJSON;
}

interface WorkflowStateUpdateWork {
	stateOwnerID: string;
	base: SessionOpaqueJSON;
	schema?: SessionOpaqueJSON;
	assignments?: WorkflowStateAssignment[];
	removePaths?: string[];
}

interface WorkflowForkWork {
	childFrames: WorkflowProgramFrameID[];
}

export enum WorkflowJoinWorkPolicy {
	ChildSettled = 'child-settled',
}

interface WorkflowJoinWork {
	childFrames: WorkflowProgramFrameID[];
	policy: WorkflowJoinWorkPolicy;
	quorum?: number;
}

interface WorkflowTargetResolverWork {
	targetSet: string;
	members: string[];
}

interface WorkflowTargetResolverOutput {
	targetSet: string;
	members: string[];
}

interface WorkflowWaitWork {
	request: WorkflowWaitRequest;
}

interface WorkflowEmitDestination {
	channel?: string;
	event?: string;
}

interface WorkflowEmitWork {
	destination: WorkflowEmitDestination;
	kind?: string;
	data: SessionOpaqueJSON;
	correlation?: SessionOpaqueJSON;
	deduplicationKey?: string;
	eventSource?: string;
	dataSchema?: SessionOpaqueJSON;
	correlationSchema?: SessionOpaqueJSON;
	maxMessages?: number;
	maxBytes?: number;
}

interface WorkflowCompensationWork {
	originalWorkItemID: WorkflowWorkItemID;
	effectID: WorkflowEffectRecordID;
	input?: SessionOpaqueJSON;
	compensationFrameID: WorkflowProgramFrameID;
	completed: SessionOpaqueJSON;
}

/** @public */
export interface WorkflowOperationTargetFacts {
	name: string;
	workItemType: WorkflowWorkItemType;
	binding?: WorkflowSemanticBinding;
}

/** @public */
export interface WorkflowOperationFacts {
	workItemID: WorkflowWorkItemID;
	attemptID?: WorkflowAttemptID;
	input: SessionOpaqueJSON;
	target: WorkflowOperationTargetFacts;
	idempotencyKey?: string;
	receipt?: WorkflowExternalReceipt;
	uncertainty?: WorkflowSanitizedError;
}

interface WorkflowReconciliationWork {
	originalWorkItemID: WorkflowWorkItemID;
	operation: WorkflowOperationFacts;
}

interface WorkflowWorkItemInput {
	baseTurn?: WorkflowBaseTurnWork;
	tool?: WorkflowToolWork;
	childCall?: WorkflowChildCallWork;
	transform?: WorkflowTransformWork;
	condition?: WorkflowConditionWork;
	stateUpdate?: WorkflowStateUpdateWork;
	fork?: WorkflowForkWork;
	join?: WorkflowJoinWork;
	targetResolver?: WorkflowTargetResolverWork;
	wait?: WorkflowWaitWork;
	emit?: WorkflowEmitWork;
	compensation?: WorkflowCompensationWork;
	reconciliation?: WorkflowReconciliationWork;
}

/** @public */
export interface WorkflowSemanticBinding {
	version: string;
	artifacts?: SessionArtifactPin[];
	targetFingerprint: string;
	boundAt: string;
}

interface WorkflowEmitReceipt {
	id: string;
	destination: WorkflowEmitDestination;
	sequence?: number;
	deduplicationKey?: string;
	acceptedAt: string;
}

interface WorkflowWorkItemOutput {
	baseTurn?: WorkflowBaseTurnOutput;
	tool?: ToolExecutionResult;
	value?: SessionOpaqueJSON;
	emit?: WorkflowEmitReceipt;
	targetResolver?: WorkflowTargetResolverOutput;
	receipt?: WorkflowExternalReceipt;
}

interface WorkflowRetryState {
	scheduledAt: string;
	nextAttemptAt: string;
	lastError?: WorkflowSanitizedError;
}

interface WorkflowRetryBackoff {
	initial: WorkflowDuration;
	maximum?: WorkflowDuration;
	multiplier?: number;
	jitter?: number;
}

interface WorkflowRetryMatcher {
	categories?: WorkflowErrorCategory[];
	codes?: string[];
	retryable?: boolean;
	effectStates?: WorkflowEffectState[];
	schema?: SessionOpaqueJSON;
}

interface WorkflowRetryPolicy {
	maxAttempts: number;
	match: WorkflowRetryMatcher;
	backoff: WorkflowRetryBackoff;
	perAttemptTimeout: WorkflowDuration;
}

interface WorkflowResourceClaim {
	resource: string;
	units: number;
	key?: string;
}

interface WorkflowResourceWaitState {
	reason: WorkflowResourceWaitReason;
	wakeAt?: string;
	generation: number;
}

export interface WorkflowWorkItem {
	id: WorkflowWorkItemID;
	frameID: WorkflowProgramFrameID;
	type: WorkflowWorkItemType;
	originWorkItemID?: WorkflowWorkItemID;
	state: WorkflowWorkItemState;
	programPath?: string;
	declarationPath?: string;
	dependencies?: WorkflowWorkItemID[];
	attemptIDs?: WorkflowAttemptID[];
	deadline?: string;
	effect: WorkflowEffectContract;
	effectState?: WorkflowEffectState;
	/**
	 * Generated `WorkflowEffectPlan` contains interpreter declarations and is
	 * intentionally excluded from the frontend read model pending backend API
	 * review.
	 */
	automatic: boolean;
	retry?: WorkflowRetryPolicy;
	retryState?: WorkflowRetryState;
	budget?: WorkflowExecutionBudget;
	budgetScopeID?: string;
	usage: WorkflowExecutionBudgetUsage;
	cleanup?: boolean;
	sagaID?: string;
	compensationPolicy?: WorkflowCompensationErrorPolicy;
	requested: boolean;
	retainClaimsForFrame?: boolean;
	retainClaimsForFrameID?: WorkflowProgramFrameID;
	stepExecutionReserved?: boolean;
	claims?: WorkflowResourceClaim[];
	resourceWait?: WorkflowResourceWaitState;
	budgetConcurrencyWait?: boolean;
	ports?: WorkflowPortPlan[];
	portInputs?: WorkflowPortInput[];
	portStreams?: WorkflowPortStream[];
	input: WorkflowWorkItemInput;
	binding?: WorkflowSemanticBinding;
	consumedByWorkItemID?: WorkflowWorkItemID;
	output?: WorkflowWorkItemOutput;
	error?: WorkflowSanitizedError;
	createdAt: string;
	updatedAt: string;
	dispatchedAt?: string;
	completedAt?: string;
	waitID?: WaitID;
	evaluation?: WorkflowEvaluationBoundary;
}

interface WorkflowForkBoundary {
	workItemID: WorkflowWorkItemID;
	frames: WorkflowProgramFrameIntent[];
	continueParent?: boolean;
}

/** @public */
export interface WorkflowJoinBoundary {
	workItemID: WorkflowWorkItemID;
	childFrameID: WorkflowProgramFrameID;
}

/** @public */
export enum WorkflowProgramFramePortBoundary {
	PublishedWorkflow = 'publishedWorkflow',
}

interface WorkflowChildExecutionOwnership {
	owner?: string;
	cancelWithParent: boolean;
	budget: WorkflowExecutionBudget;
}

interface WorkflowProgramFrameIntent {
	id?: WorkflowProgramFrameID;
	executionID?: WorkflowExecutionID;
	path?: string;
	declarationPath?: string;
	program: WorkflowProgramSnapshot;
	deadline?: string;
	budget?: WorkflowExecutionBudget;
	lifetime?: WorkflowChildFrameLifetime;
	workflowNesting?: boolean;
	cleanup?: boolean;
	ownership?: WorkflowChildExecutionOwnership;
	claims?: WorkflowResourceClaim[];
	ports?: WorkflowPortPlan[];
	portDelivery?: WorkflowFramePortDeliveryMode;
	portBoundary?: WorkflowProgramFramePortBoundary;
	portInputs?: WorkflowPortInput[];
	budgetScopeID?: string;
	evaluation?: WorkflowEvaluationBoundary;
}

export interface WorkflowProgramFrame {
	id: WorkflowProgramFrameID;
	parentFrameID?: WorkflowProgramFrameID;
	lifetime?: WorkflowChildFrameLifetime;
	cleanup?: boolean;
	depth?: number;
	program: WorkflowProgramSnapshot;
	state: WorkflowProgramState;
	status: WorkflowProgramFrameState;
	path?: string;
	cancellationRequested?: boolean;
	declarationPath?: string;
	createdAt: string;
	updatedAt: string;
	deadline?: string;
	budget?: WorkflowExecutionBudget;
	usage: WorkflowExecutionBudgetUsage;
	childFrameIDs?: WorkflowProgramFrameID[];
	budgetScopeID?: string;
	childExecutionIDs?: WorkflowExecutionID[];
	workItemIDs?: WorkflowWorkItemID[];
	ports?: WorkflowPortPlan[];
	portInputs?: WorkflowPortInput[];
	portDelivery?: WorkflowFramePortDeliveryMode;
	output?: SessionOpaqueJSON;
	receipt?: WorkflowExternalReceipt;
	error?: WorkflowSanitizedError;
	fork?: WorkflowForkBoundary;
	joins?: WorkflowJoinBoundary[];
	evaluation?: WorkflowEvaluationBoundary;
}

interface WorkflowExecutionOrigin {
	workflow: SessionArtifactPin;
	bindingGeneration: SessionRevision;
	bindings?: Record<string, SessionArtifactSelection>;
	foreground?: boolean;
	inputMessageID?: MessageID;
	replacesMessageID?: MessageID;
	replacesExecutionID?: WorkflowExecutionID;
}

interface WorkflowTriggerExecution {
	registrationID: WorkflowTriggerID;
	occurrenceID: WorkflowTriggerOccurrenceID;
	instanceKey?: string;
	occurredAt: string;
}

export interface WorkflowExecutionControls {
	paused: boolean;
	cancellationRequested: boolean;
}

export interface WorkflowExecutionOutcome {
	kind: WorkflowExecutionOutcomeKind;
	code?: string;
	message?: string;
	error?: WorkflowSanitizedError;
	completedAt: string;
}

interface WorkflowExecutionBudgetScope {
	id: string;
	ownerFrameID: WorkflowProgramFrameID;
	parentID?: string;
	budget: WorkflowExecutionBudget;
	usage: WorkflowExecutionBudgetUsage;
}

interface WorkflowResourceDefinition {
	name: string;
	concurrency?: number;
	rate?: WorkflowResourceRate;
	keyed?: boolean;
}

interface WorkflowResourceRate {
	units: number;
	per: WorkflowDuration;
	burst?: number;
}

interface WorkflowSubscriptionConsumption {
	frameID: WorkflowProgramFrameID;
	subscription: string;
}

/** @public */
export interface WorkflowResourceLease {
	workItemID?: WorkflowWorkItemID;
	frameID?: WorkflowProgramFrameID;
	resource: string;
	units: number;
	key?: string;
	acquiredAt: string;
}

interface WorkflowResourceRateWindow {
	resource: string;
	windowStarted: string;
	unitsConsumed: number;
}

/** @public */
export interface WorkflowExecutionSignal {
	id: string;
	name: string;
	source?: string;
	data: SessionOpaqueJSON;
	correlation?: SessionOpaqueJSON;
	createdAt: string;
	consumedBy?: WaitID[];
	ownerWorkItemID?: WorkflowWorkItemID;
	ownerFrameID?: WorkflowProgramFrameID;
	consumedSubscriptions?: string[];
	subscriptionConsumptions?: WorkflowSubscriptionConsumption[];
}

interface WorkflowConversationParticipant {
	owner?: string;
	executionID?: WorkflowExecutionID;
	frameID?: WorkflowProgramFrameID;
	turnID?: TurnID;
	agent?: SessionArtifactPin;
}

interface WorkflowConversationOwnershipState {
	conversationID: string;
	owner: WorkflowConversationParticipant;
	previousOwner?: WorkflowConversationParticipant;
	activeHandoffID?: string;
	restoreOnCompletion: boolean;
	updatedAt: string;
	completedAt?: string;
}

/** @public */
export interface WorkflowChannelMessage {
	id: string;
	sequence: number;
	channel: string;
	kind?: string;
	data: SessionOpaqueJSON;
	correlation?: SessionOpaqueJSON;
	deduplicationKey?: string;
	createdAt: string;
	consumedBy?: WaitID[];
	ownerWorkItemID?: WorkflowWorkItemID;
	ownerFrameID?: WorkflowProgramFrameID;
	attemptID?: WorkflowAttemptID;
}

/** @public */
export interface WorkflowChannelLog {
	name: string;
	nextSequence: number;
	maxMessages?: number;
	maxBytes?: number;
	bytes?: number;
	messages: WorkflowChannelMessage[];
}

/** @public */
export interface WorkflowChannelForward {
	sourceChannel: string;
	targetExecutionID: WorkflowExecutionID;
	targetChannel: string;
	portName: string;
	stream?: boolean;
	schema: SessionOpaqueJSON;
	channelSchema: SessionOpaqueJSON;
	maxMessages?: number;
	maxBytes?: number;
	receivingWorkItemID?: WorkflowWorkItemID;
	receivingFrameID?: WorkflowProgramFrameID;
	receivingBudgetScope?: string;
}

/** @public */
export interface WorkflowCompletedOperationFacts {
	originalWorkItemID: WorkflowWorkItemID;
	originalAttemptID: WorkflowAttemptID;
	originalFrameID: WorkflowProgramFrameID;
	effectID: WorkflowEffectRecordID;
	target: WorkflowOperationTargetFacts;
	effect: WorkflowEffectContract;
	effectState: WorkflowEffectState;
	input: SessionOpaqueJSON;
	output: SessionOpaqueJSON;
	idempotencyKey: string;
	compensationWorkItemID: WorkflowWorkItemID;
	compensationFrameID: WorkflowProgramFrameID;
	receipt?: WorkflowExternalReceipt;
}

/** @public */
export interface WorkflowEffectRecord {
	id: WorkflowEffectRecordID;
	originalWorkItemID: WorkflowWorkItemID;
	originalFrameID: WorkflowProgramFrameID;
	sagaID: string;
	confirmationOrder: number;
	dependencies?: WorkflowWorkItemID[];
	completed: WorkflowCompletedOperationFacts;
	/**
	 * Generated `WorkflowBlock` compensation declarations are intentionally
	 * excluded from the frontend read model pending backend API review.
	 */
	compensationPolicy: WorkflowCompensationErrorPolicy;
	state: WorkflowCompensationState;
	compensationWorkItemID?: WorkflowWorkItemID;
	compensationFrameID?: WorkflowProgramFrameID;
	receipt?: WorkflowExternalReceipt;
	error?: WorkflowSanitizedError;
}

export interface WorkflowExecution {
	id: WorkflowExecutionID;
	sessionID: SessionID;
	origin?: WorkflowExecutionOrigin;
	revision: SessionRevision;
	state: WorkflowExecutionState;
	createdAt: string;
	updatedAt: string;
	parentExecutionID?: WorkflowExecutionID;
	rootExecutionID?: WorkflowExecutionID;
	parentFrameID?: WorkflowProgramFrameID;
	lifetime?: WorkflowExecutionChildLifetime;
	owner?: string;
	cancelWithParent?: boolean;
	childBudget: WorkflowExecutionBudget;
	childExecutionIDs?: WorkflowExecutionID[];
	deadline?: string;
	budget: WorkflowExecutionBudget;
	usage: WorkflowExecutionBudgetUsage;
	budgetScopes?: WorkflowExecutionBudgetScope[];
	cleanup: WorkflowCleanupState;
	programFrames: WorkflowProgramFrame[];
	workItems: WorkflowWorkItem[];
	attempts: WorkflowAttempt[];
	effects?: WorkflowEffectRecord[];
	trigger?: WorkflowTriggerExecution;
	waits: WorkflowWait[];
	signals?: WorkflowExecutionSignal[];
	channels?: WorkflowChannelLog[];
	channelForwards?: WorkflowChannelForward[];
	resources?: WorkflowResourceDefinition[];
	resourceLeases?: WorkflowResourceLease[];
	resourceRates?: WorkflowResourceRateWindow[];
	emitReceipts?: WorkflowEmitReceipt[];
	controls: WorkflowExecutionControls;
	outcome?: WorkflowExecutionOutcome;
	eventSequence: number;
}

export interface WorkflowTriggerOccurrence {
	id: WorkflowTriggerOccurrenceID;
	source: string;
	sourceID: string;
	occurredAt: string;
	acceptedAt: string;
	data?: SessionOpaqueJSON;
	correlation?: SessionOpaqueJSON;
	input: SessionOpaqueJSON;
	instanceKey?: string;
	state: WorkflowTriggerOccurrenceState;
	executionID?: WorkflowExecutionID;
	queuePosition?: number;
	error?: WorkflowSanitizedError;
}

export interface WorkflowTriggerRegistration {
	id: WorkflowTriggerID;
	workflow: SessionArtifactPin;
	program: WorkflowProgramSnapshot;
	triggerName: string;
	kind: WorkflowTriggerKind;
	state: WorkflowTriggerRegistrationState;
	nextOccurrence?: string;
	lastOccurrence?: string;
	lastLocalOccurrence?: string;
	nextLocalOccurrence?: string;
	localOccurrenceSlots?: string[];
	occurrences?: WorkflowTriggerOccurrence[];
	queue?: WorkflowTriggerOccurrenceID[];
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowSessionSelection {
	workflow: SessionArtifactSelection;
	bindings?: Record<string, SessionArtifactSelection>;
	generation: SessionRevision;
	updatedAt: string;
}

interface SessionWorkflowClosing {
	commandID: CommandID;
	baseDeleteCommandID: CommandID;
	requestedAt: string;
	reason?: string;
}

interface SessionWorkflowSubmission {
	commandID: CommandID;
	executionID: WorkflowExecutionID;
	inputCommandID?: CommandID;
	startCommandID: CommandID;
	origin: WorkflowExecutionOrigin;
	program: WorkflowProgramSnapshot;
	executionLimits?: WorkflowExecutionBudget;
	preparedInput?: SessionPreparedConversationInput;
	admittedInputBoundary?: SessionConversationBoundary;
	state: SessionWorkflowSubmissionState;
	error?: WorkflowSanitizedError;
	createdAt: string;
	updatedAt: string;
}

interface SessionWorkflowConversationPublication {
	commandID: CommandID;
	baseCommandID: CommandID;
	executionID?: WorkflowExecutionID;
	boundary: SessionConversationBoundary;
	source: SessionMessageProvenance;
	messages: SessionConversationMessage[];
	messageIDs?: MessageID[];
	state: SessionWorkflowPublicationState;
	error?: WorkflowSanitizedError;
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowCommandMeta {
	id: CommandID;
	expectedSessionRevision?: SessionRevision;
	expectedExecutionRevision?: SessionRevision;
	expectedBindingGeneration?: SessionRevision;
}

export interface WorkflowCommandReceipt {
	commandID: CommandID;
	accepted: boolean;
	pending?: boolean;
	duplicate?: boolean;
	sessionID?: SessionID;
	executionID?: WorkflowExecutionID;
	sessionRevision?: SessionRevision;
	executionRevision?: SessionRevision;
	activityIDs?: WorkflowActivityID[];
	workItemIDs?: WorkflowWorkItemID[];
	messageIDs?: MessageID[];
	waitIDs?: WaitID[];
	appInstanceIDs?: AppInstanceID[];
	message?: string;
}

export interface WorkflowCommandRecord {
	id: CommandID;
	fingerprint: string;
	receipt: WorkflowCommandReceipt;
	recordedAt: string;
}

export interface WorkflowState {
	workflowInitialized: boolean;
	revision: SessionRevision;
	workflowSelection?: WorkflowSelectionRequest;
	closing?: SessionWorkflowClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: CommandID;
	submissions?: SessionWorkflowSubmission[];
	publications?: SessionWorkflowConversationPublication[];
	updatedAt?: string;
	activities?: WorkflowActivity[];
	executions?: WorkflowExecution[];
	conversationOwnership?: WorkflowConversationOwnershipState[];
	triggers?: WorkflowTriggerRegistration[];
	eventSequence: number;
	commands?: WorkflowCommandRecord[];
}

/**
 * Process-local composite WorkflowSession view.
 *
 * BaseSession remains nested under `base`, exactly as exposed by
 * `workflowsession.Session`.
 */
export interface WorkflowSession {
	base: Session;
	workflowInitialized: boolean;
	workflowRevision: SessionRevision;
	workflowUpdatedAt: string;
	workflowSelection?: WorkflowSelectionRequest;
	closing?: SessionWorkflowClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: CommandID;
	submissions?: SessionWorkflowSubmission[];
	publications?: SessionWorkflowConversationPublication[];
	timeline?: WorkflowActivity[];
	executions?: WorkflowExecution[];
	conversationOwnership?: WorkflowConversationOwnershipState[];
	triggers?: WorkflowTriggerRegistration[];
	workflowEventSequence: number;
	workflowCommands?: WorkflowCommandRecord[];
}

/**
 * Application event emitted by the Wails wrapper.
 *
 * This is not the raw Workflow runtime event. It carries either one BaseSession
 * event or one Workflow runtime event, selected by `owner`.
 */
export interface WorkflowSessionEvent {
	owner: WorkflowSessionEventOwner;
	sessionID: SessionID;
	base?: SessionRuntimeEvent;
	workflow?: WorkflowRuntimeEvent;
}

/** @public */
export interface WorkflowStepOutcome {
	id: string;
	status: WorkflowStepOutcomeStatus;
	output?: SessionOpaqueJSON;
	target?: string;
	receipt?: WorkflowExternalReceipt;
	error?: WorkflowSanitizedError;
	effectState?: WorkflowEffectState;
	declarationPath?: string;
}

export interface WorkflowStepOutcomeProjection {
	executionID: WorkflowExecutionID;
	frameID: WorkflowProgramFrameID;
	outcomes: WorkflowStepOutcome[];
}

export interface WorkflowProjection {
	schemaVersion: string;
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	activities: WorkflowActivity[];
	executions: WorkflowExecution[];
	stepOutcomes: WorkflowStepOutcomeProjection[];
}

export interface UnifiedSessionSnapshot {
	base: SessionSnapshot;
	workflow: WorkflowProjection;
	selection?: WorkflowSessionSelection;
	closing?: SessionWorkflowClosing;
	ready: boolean;
	foregroundExecutionID?: WorkflowExecutionID;
	baseEventSequence: number;
	workflowEventSequence: number;
}

/** @public */
export interface SessionWorkflowTurnProvenance {
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
	frameID: WorkflowProgramFrameID;
	attemptIDs?: WorkflowAttemptID[];
	currentReference?: boolean;
}

export interface UnifiedTurnSnapshot {
	base: SessionTurnSnapshot;
	workflow?: SessionWorkflowTurnProvenance[];
}

/**
 * Application-facing command metadata for coordinated BaseSession and Workflow
 * Session commands.
 */
export interface WorkflowSessionCommandMeta {
	id: CommandID;
	expectedBaseRevision?: SessionRevision;
	expectedWorkflowRevision?: SessionRevision;
	expectedTurnRevision?: SessionRevision;
	expectedExecutionRevision?: SessionRevision;
	expectedBindingGeneration?: SessionRevision;
}

/** @public */
export enum WorkflowSessionCommandRejectionOwner {
	Base = 'base',
	Workflow = 'workflow',
	Turn = 'turn',
	Execution = 'execution',
	Binding = 'binding',
	UIConversation = 'conversation',
}

/** @public */
export enum WorkflowSessionCommandRejectionCode {
	Rejected = 'rejected',
	Conflict = 'conflict',
	Closed = 'closed',
}

/** @public */
export interface SessionWorkflowCommandRejection {
	code: WorkflowSessionCommandRejectionCode;
	owner: WorkflowSessionCommandRejectionOwner;
	message: string;
	retryable?: boolean;
	details?: SessionOpaqueJSON;
}

/** @public */
export interface WorkflowSessionPreparationFailure {
	code: string;
	message: string;
	resolution: SessionOperationResolutionSummary;
}

export interface WorkflowSessionCommandReceipt {
	commandID: CommandID;
	accepted: boolean;
	committed: boolean;
	duplicate?: boolean;
	pending?: boolean;
	sessionID?: SessionID;
	baseRevision?: SessionRevision;
	workflowRevision?: SessionRevision;
	turnID?: TurnID;
	turnRevision?: SessionRevision;
	executionID?: WorkflowExecutionID;
	executionRevision?: SessionRevision;
	workflowEventSequence?: number;
	messageIDs?: MessageID[];
	operationIDs?: ModelOperationID[];
	toolCallIDs?: ToolCallID[];
	alreadyActiveToolCallIDs?: ToolCallID[];
	waitIDs?: WaitID[];
	activityIDs?: WorkflowActivityID[];
	workItemIDs?: WorkflowWorkItemID[];
	appInstanceIDs?: AppInstanceID[];
	rejection?: SessionWorkflowCommandRejection;
	preparationFailure?: WorkflowSessionPreparationFailure;
	message?: string;
}

export interface WorkflowSessionCreateCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID?: SessionID;
	title?: string;
	defaults?: SessionConfiguration;
	workflow?: WorkflowSelectionRequest;
}

/** @public */
export interface WorkflowSessionDeleteCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	reason?: string;
}

export interface WorkflowSubmitInput {
	message?: SessionUserInput;
	data?: SessionOpaqueJSON;
}

export interface WorkflowSubmitLimits {
	turn?: SessionTurnLimits;
	execution?: WorkflowExecutionBudget;
}

export interface WorkflowSubmitCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	input: WorkflowSubmitInput;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSelectionRequest;
	bindings?: Record<string, SessionArtifactSelection>;
	limits?: WorkflowSubmitLimits;
	replaceMessageID?: MessageID;
	carryForwardToolResultIDs?: ToolResultID[];
}

export interface WorkflowPreparationRequest {
	sessionID?: SessionID;
	input: WorkflowSubmitInput;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSelectionRequest;
	bindings?: Record<string, SessionArtifactSelection>;
	limits?: WorkflowSubmitLimits;
}

export interface WorkflowSetTriggerRegistrationStateCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	triggerID: WorkflowTriggerID;
	state: WorkflowTriggerRegistrationState;
}

export interface WorkflowAcceptTriggerEventCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	source: string;
	eventID: string;
	name: string;
	data: SessionOpaqueJSON;
	correlation?: SessionOpaqueJSON;
	occurredAt: string;
}

export interface WorkflowSignalExecutionCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	signalID?: string;
	source?: string;
	name: string;
	correlation?: SessionOpaqueJSON;
	data: SessionOpaqueJSON;
}

export interface WorkflowExecuteWorkItemsCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	workItemIDs: WorkflowWorkItemID[];
}

export interface WorkflowRetryWorkItemCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
}

export interface WorkflowPauseExecutionCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowResumeExecutionCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
}

export interface WorkflowCancelExecutionCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	reason?: string;
}

export interface WorkflowResolveWaitCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	waitID: WaitID;
	resolution: WorkflowWaitResolution;
	response?: SessionOpaqueJSON;
	actor?: WorkflowHumanActor;
}

export interface WorkflowPublishConversationCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	boundary: SessionConversationBoundary;
	source: SessionMessageProvenance;
	messages: SessionConversationMessage[];
}

export interface WorkflowRuntimeEvent {
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	sequence: number;
	kind: WorkflowRuntimeEventKind;
	at: string;
}

export enum UIWorkflowSessionSnapshotObservationKind {
	Snapshot = 'snapshot',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
	Error = 'error',
}

export interface UIWorkflowSessionSnapshotObservation {
	kind: UIWorkflowSessionSnapshotObservationKind;
	snapshot?: UnifiedSessionSnapshot;
	event?: WorkflowSessionEvent;
	error?: unknown;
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
	snapshot?: WorkflowExecution;
	sessionID?: SessionID;
	executionID?: WorkflowExecutionID;
	event?: WorkflowSessionEvent;
	error?: unknown;
}
