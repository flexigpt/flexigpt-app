import type { AttachmentHandle } from '@/appsdk/contexts/attachment';
import type { MCPContent, MCPRuntimeServerID } from '@/appsdk/mcps/mcp';
import type { ToolOutputItemUnion } from '@/appsdk/models/inference';
import type {
	CapturedInvocation,
	Continuation,
	ConversationBoundary,
	ConversationMessage,
	ConversationProjection,
	InteractionScope,
	MessageProvenance,
	OperationError,
	OperationResolutionSummary,
	PreparedConversationInput,
	SessionAutomationHoldScope,
	SessionConfiguration,
	SessionRuntimeEventKind,
	SessionTurnState,
	TurnExecutionPolicy,
	TurnLimits,
	TurnOutcome,
	TurnOwner,
	UnifiedSessionReadState,
	UserInput,
} from '@/appsdk/sessions/base';
import type {
	AppInstanceID,
	AppViewID,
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
} from '@/appsdk/sessions/base_core';
import type { MCPAppContextUpdate } from '@/appsdk/sessions/base_mcp';
import type {
	DirectToolInvocation,
	SessionToolCall,
	SessionWaitResolution,
	ToolExecutionResult,
	TurnWait,
} from '@/appsdk/sessions/base_tool';
import type {
	WorkflowAdditionalInputPreparation,
	WorkflowAttachmentSubmissionInput,
	WorkflowBindingDescriptor,
	WorkflowCatalogOption,
	WorkflowDestinationOverride,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationRef,
	WorkflowEntryAttachmentDestination,
	WorkflowEntryDestination,
	WorkflowEntryInput,
	WorkflowEntryParticipant,
	WorkflowPreparationAttachmentEligibility,
	WorkflowPreparationDestination,
	WorkflowPreparationDiagnostic,
	WorkflowPreparationParticipant,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/workflow_base';

/**
 * Durable Workflow extension and unified BaseSession plus Workflow contracts.
 */

export type WorkflowExecutionID = string;

export type WorkflowActivityID = string;
export type WorkflowProgramFrameID = string;
export type WorkflowAttemptID = string;
export type WorkflowTriggerID = string;
export type WorkflowTriggerOccurrenceID = string;
export type WorkflowEffectRecordID = string;

export type WorkflowWorkItemID = string;

export const WorkflowRecoveryWorkItemID: WorkflowWorkItemID = 'recovery';

export type WorkflowDuration = string;

export enum WorkflowActivityActionKind {
	Tool = 'tool',
}

export enum WorkflowActionAuthority {
	LocalOnly = 'localOnly',
}

export enum WorkflowActionKind {
	PauseExecution = 'pauseExecution',
	ResumeExecution = 'resumeExecution',
	CancelExecution = 'cancelExecution',
	ExecuteWorkItem = 'executeWorkItem',
	RetryWorkItem = 'retryWorkItem',
	ResolveWait = 'resolveWait',
	PauseTurn = 'pauseTurn',
	ResumeTurn = 'resumeTurn',
	CancelTurn = 'cancelTurn',
	ContinueTurn = 'continueTurn',
	ExecuteToolCall = 'executeToolCall',
	RetryToolCall = 'retryToolCall',
	SkipToolCall = 'skipToolCall',
	CompleteToolAsError = 'completeToolAsError',
}

export enum WorkflowActionOwner {
	Execution = 'execution',
	WorkItem = 'workItem',
	Turn = 'turn',
	ToolCall = 'toolCall',
	Wait = 'wait',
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
	Removed = 'removed',
}

export enum WorkflowTriggerBehavior {
	Start = 'start',
	Signal = 'signal',
	StartOrSignal = 'start-or-signal',
}

export interface WorkflowTriggerMissed {
	mode?: WorkflowTriggerMissedMode;
	maxOccurrences?: number;
}

export enum WorkflowTriggerMissedMode {
	Skip = 'skip',
	Latest = 'latest',
	CatchUp = 'catch-up',
}

export enum WorkflowTriggerOverlap {
	Allow = 'allow',
	Skip = 'skip',
	Queue = 'queue',
	Replace = 'replace',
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

export enum WorkflowSubmissionState {
	PendingInput = 'pendingInput',
	Starting = 'starting',
	Started = 'started',
	Failed = 'failed',
}

export enum WorkflowConversationPublicationState {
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
 * WorkflowResponseDeltaEventData is one provider stream callback
 * projected through the owning Workflow WorkItem. Event kind identifies text
 * versus thinking.
 */
export interface WorkflowResponseDeltaEventData {
	text: string;
	/**
	 * ByteOffset is the UTF-8 byte offset within this response's text or
	 * thinking stream. Each stream has its own offsets.
	 */
	byteOffset: number;
}

/**
 * WorkflowResponseCompletedEventData is the complete user-visible
 * response. Text and Thinking replace locally accumulated delta buffers.
 * Provider protocol output and attachment representation content are not
 * included.
 */
export interface WorkflowResponseCompletedEventData {
	messageID?: MessageID;
	messageStatus?: string;
	text: string;
	thinking?: string;
	usable: boolean;
	error?: OperationError;
	toolCallIDs?: string[];
}

/**
 * WorkflowResponseContinuationPresentation is the currently staged
 * continuation input for one response. Attachment handles are preserved, but
 * command-only attachment references and provider replay data are excluded.
 */
export interface WorkflowResponseContinuationPresentation {
	revision: SessionRevision;
	consumedRevision?: SessionRevision;
	text?: string;
	attachments?: AttachmentHandle[];
	appContext?: MCPAppContextUpdate[];
	defaults?: SessionConfiguration;
	updatedAt?: string;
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

export interface WorkflowExternalReceipt {
	system: string;
	reference: string;
	confirmedAt: string;
	effectState?: WorkflowEffectState;
}

export interface WorkflowActionDescriptor {
	kind: WorkflowActionKind;
	owner: WorkflowActionOwner;
	authority: WorkflowActionAuthority;
	available: boolean;
	disabledReason?: string;
	consequence?: string;
	inputSchema?: SessionOpaqueJSON;
	allowedResolutions?: WorkflowWaitResolution[];
	executionID?: WorkflowExecutionID;
	workItemID?: WorkflowWorkItemID;
	turnID?: TurnID;
	toolCallID?: ToolCallID;
	waitID?: WaitID;
	expectedBaseRevision?: SessionRevision;
	expectedWorkflowRevision?: SessionRevision;
	expectedTurnRevision?: SessionRevision;
	expectedExecutionRevision?: SessionRevision;
}

export interface WorkflowExecutionBudgetCost {
	amount: number;
	currency: string;
}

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

export interface WorkflowCleanupState {
	active: boolean;
	startedAt?: string;
	deadline?: string;
	stopping?: boolean;
	expired?: boolean;
	primary?: WorkflowSanitizedError;
}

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
	actionKind?: WorkflowActivityActionKind;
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

export interface WorkflowWaitAssignees {
	users?: string[];
	roles?: string[];
}

interface WorkflowWaitRequest {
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

export interface WorkflowHumanActor {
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

/**
 * WorkflowWaitPresentation is the public review contract for a Workflow wait.
 * It excludes runtime-private wait bindings and accepted response payloads.
 */
export interface WorkflowWaitPresentation {
	id: WaitID;
	workItemID: WorkflowWorkItemID;
	status: WorkflowWaitStatus;
	kind: WorkflowWaitKind;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	allowedResolutions?: WorkflowWaitResolution[];
	deadline?: string;
	assignees?: WorkflowWaitAssignees;
	resolution?: WorkflowWaitResolution;
	resolvedBy?: WorkflowHumanActor;
	error?: WorkflowSanitizedError;
}

interface WorkflowAttempt {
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
	conversation?: ConversationBoundary;
	currentMessageID?: MessageID;
	reuseConversationInput?: boolean;
	currentContext?: string[];
	limits?: TurnLimits;
	owner: TurnOwner;
	scope: InteractionScope;
	policy: TurnExecutionPolicy;
	defaults: SessionConfiguration;
	capturedInvocation?: CapturedInvocation;
	history?: ConversationMessage[];
	current?: ConversationMessage;
}

export enum WorkflowBaseTurnControlKind {
	Cancel = 'cancel',
}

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
	usageUnavailable?: boolean;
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

export interface WorkflowOperationTargetFacts {
	name: string;
	workItemType: WorkflowWorkItemType;
	binding?: WorkflowSemanticBinding;
}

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

export interface WorkflowWorkItemOutput {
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

export interface WorkflowJoinBoundary {
	workItemID: WorkflowWorkItemID;
	childFrameID: WorkflowProgramFrameID;
}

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

interface WorkflowProgramFrame {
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

export enum WorkflowTargetKind {
	Tool = 'tool',
	MCPTool = 'mcpTool',
	Workflow = 'workflow',
	Agent = 'agent',
	Model = 'model',
	ProviderTool = 'providerTool',
}

export interface WorkflowDestinationDisplay {
	destination: WorkflowDestinationRef;
	displayName: string;
	description?: string;
	targetKind: WorkflowTargetKind;
}

export interface WorkflowExecutionDisplay {
	workflowName: string;
	workflowDescription?: string;
	destinations?: WorkflowDestinationDisplay[];
}

export interface WorkflowInvocation {
	input: SessionOpaqueJSON;
	configuration: SessionConfiguration;
	destinationOverrides?: WorkflowDestinationOverride[];
	turnLimits?: TurnLimits;
	executionLimits?: WorkflowExecutionBudget;
}

/**
 * Immutable workflow-data attachment handles captured by an execution.
 *
 * This is intentionally separate from `WorkflowAttachmentSubmissionInput`.
 * Reuse drafts never return mutable attachment references.
 */
export interface WorkflowAttachmentInput {
	destination: string;
	attachments: AttachmentHandle[];
}

export interface WorkflowExecutionOrigin {
	workflow: SessionArtifactPin;
	bindingGeneration: SessionRevision;
	bindings?: Record<string, SessionArtifactSelection>;
	/**
	 * Exact binding pins captured during admission.
	 *
	 * Older executions can omit this field. Those executions are not safe
	 * reuse candidates and the backend returns an unavailable reuse draft.
	 */
	bindingPins?: Record<string, SessionArtifactPin>;
	bindingsCaptured?: boolean;
	foreground?: boolean;
	inputMessageID?: MessageID;
	replacesMessageID?: MessageID;
	invocation?: WorkflowInvocation;
	display?: WorkflowExecutionDisplay;
}

interface WorkflowTriggerExecution {
	registrationID: WorkflowTriggerID;
	occurrenceID: WorkflowTriggerOccurrenceID;
	instanceKey?: string;
	occurredAt: string;
}

interface WorkflowExecutionControls {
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

export interface WorkflowChannelLog {
	name: string;
	nextSequence: number;
	maxMessages?: number;
	maxBytes?: number;
	bytes?: number;
	messages: WorkflowChannelMessage[];
}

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

interface WorkflowExecution {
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

interface WorkflowTriggerOccurrence {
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

interface WorkflowTriggerRegistration {
	id: WorkflowTriggerID;
	workflow: SessionArtifactPin;
	program: WorkflowProgramSnapshot;
	triggerName: string;
	kind: WorkflowTriggerKind;
	state: WorkflowTriggerRegistrationState;
	revision: number;
	invocation?: WorkflowTriggerInvocation;
	replacedBy?: WorkflowTriggerID;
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

export interface WorkflowTriggerEventPresentation {
	event: string;
	behavior?: WorkflowTriggerBehavior;
}

export interface WorkflowTriggerSchedulePresentation {
	calendar?: string;
	interval?: WorkflowDuration;
	timeZone?: string;
	overlap?: WorkflowTriggerOverlap;
	missed: WorkflowTriggerMissed;
	nextOccurrence?: string;
	lastOccurrence?: string;
}

export interface WorkflowTriggerRegistrationPresentation {
	id: WorkflowTriggerID;
	revision: number;
	triggerName: string;
	displayName: string;
	kind: WorkflowTriggerKind;
	state: WorkflowTriggerRegistrationState;
	event?: WorkflowTriggerEventPresentation;
	schedule?: WorkflowTriggerSchedulePresentation;
	invocation?: WorkflowTriggerInvocation;
	replacedBy?: WorkflowTriggerID;
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowResultMedia {
	workItemID: WorkflowWorkItemID;
	sourceStepID: string;
	contents: ToolOutputItemUnion[];
}

export interface WorkflowExecutionResultPresentation {
	present: boolean;
	value?: SessionOpaqueJSON;
	sourceFrameID?: WorkflowProgramFrameID;
	media?: WorkflowResultMedia[];
}

export interface WorkflowExecutionProgress {
	totalWorkItems: number;
	completedWorkItems: number;
	failedWorkItems: number;
	waitingWorkItems: number;
	runningWorkItems: number;
	pendingWaits: number;
	attemptCount: number;
}

export interface WorkflowWorkItemPresentation {
	id: WorkflowWorkItemID;
	frameID: WorkflowProgramFrameID;
	type: WorkflowWorkItemType;
	state: WorkflowWorkItemState;
	displayName: string;
	attemptIDs?: WorkflowAttemptID[];
	baseTurnID?: TurnID;
	error?: WorkflowSanitizedError;
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowExecutionPresentation {
	executionID: WorkflowExecutionID;
	revision: SessionRevision;
	state: WorkflowExecutionState;
	workflow?: WorkflowExecutionDisplay;
	invocation?: WorkflowInvocation;
	foreground: boolean;
	conversationScope: string;
	replacementMessageID?: MessageID;
	progress: WorkflowExecutionProgress;
	workItems: WorkflowWorkItemPresentation[];
	waits?: WorkflowWaitPresentation[];
	stepOutcomes?: WorkflowStepOutcomeProjection[];
	result?: WorkflowExecutionResultPresentation;
	publications?: WorkflowConversationPublicationProjection[];
	actions: WorkflowActionDescriptor[];
	outcome?: WorkflowExecutionOutcome;
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowSelection {
	workflow: SessionArtifactSelection;
	bindings?: Record<string, SessionArtifactSelection>;
	generation: SessionRevision;
	updatedAt: string;
}

export interface WorkflowSessionCloseProgress {
	pendingSubmissions: number;
	activeExecutions: number;
	pendingPublications: number;
	activeTurns: number;
}

export enum WorkflowSessionClosingPhase {
	Cancelling = 'cancelling',
	Settling = 'settling',
	Deleting = 'deleting',
	Failed = 'failed',
}

export interface SessionClosing {
	commandID: CommandID;
	baseDeleteCommandID: CommandID;
	updatedAt: string;
	phase: WorkflowSessionClosingPhase;
	progress: WorkflowSessionCloseProgress;
	failure?: WorkflowSanitizedError;
	retryable: boolean;
	retryCommandID?: CommandID;
	requestedAt: string;
	reason?: string;
}

/**
 * SessionLifecycleReadResult is a narrow lifecycle recovery read. It is safe
 * for deletion observers because it does not hydrate conversation or graph
 * state.
 */
export interface SessionLifecycleReadResult {
	sessionID: SessionID;
	state: UnifiedSessionReadState;
	closing?: SessionClosing;
	eventStreamID?: string;
	eventSequence: number;
	message?: string;
}

/**
 * Narrow durable command receipt lookup.
 *
 * This does not hydrate conversation data, executions, or raw Session state.
 */
export interface SessionCommandOutcomeReadResult {
	sessionID: SessionID;
	commandID: CommandID;
	state: UnifiedSessionReadState;
	found: boolean;
	receipt?: WorkflowSessionCommandReceipt;
	message?: string;
}

export interface SessionInitialization {
	commandID: CommandID;
	completionCommandID: CommandID;
	selection: WorkflowSelection;
	requestedAt: string;
	updatedAt: string;
}

interface WorkflowSubmission {
	commandID: CommandID;
	executionID: WorkflowExecutionID;
	inputCommandID?: CommandID;
	startCommandID: CommandID;
	origin: WorkflowExecutionOrigin;
	program: WorkflowProgramSnapshot;
	executionLimits?: WorkflowExecutionBudget;
	preparedInput?: PreparedConversationInput;
	admittedInputBoundary?: ConversationBoundary;
	sessionDefaults?: SessionConfiguration;
	sessionDefaultsCommandID?: CommandID;
	sessionDefaultsExpectedBaseRevision?: SessionRevision;
	destinationPreferenceChanges?: WorkflowDestinationOverride[];
	state: WorkflowSubmissionState;
	error?: WorkflowSanitizedError;
	createdAt: string;
	updatedAt: string;
}

interface WorkflowConversationPublication {
	commandID: CommandID;
	baseCommandID: CommandID;
	executionID?: WorkflowExecutionID;
	boundary: ConversationBoundary;
	source: MessageProvenance;
	messages: ConversationMessage[];
	messageIDs?: MessageID[];
	state: WorkflowConversationPublicationState;
	error?: WorkflowSanitizedError;
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowConversationPublicationProjection {
	commandID: CommandID;
	executionID?: WorkflowExecutionID;
	boundary: ConversationBoundary;
	state: WorkflowConversationPublicationState;
	messageIDs?: MessageID[];
	error?: WorkflowSanitizedError;
	updatedAtUnixMilli: number;
}

export interface WorkflowCommandMeta {
	id: CommandID;
	expectedWorkflowRevision?: SessionRevision;
	expectedExecutionRevision?: SessionRevision;
	expectedBindingGeneration?: SessionRevision;
}

export interface WorkflowCommandReceipt {
	commandID: CommandID;
	accepted: boolean;
	pending?: boolean;
	duplicate?: boolean;
	committed: boolean;
	derivedIndexPending?: boolean;
	sessionID?: SessionID;
	executionID?: WorkflowExecutionID;
	workflowRevision?: SessionRevision;
	executionRevision?: SessionRevision;
	activityIDs?: WorkflowActivityID[];
	workItemIDs?: WorkflowWorkItemID[];
	messageIDs?: MessageID[];
	waitIDs?: WaitID[];
	appInstanceIDs?: AppInstanceID[];
	triggerIDs?: WorkflowTriggerID[];
	message?: string;
}

interface WorkflowCommandRecord {
	id: CommandID;
	fingerprint: string;
	receipt: WorkflowCommandReceipt;
	recordedAt: string;
}

export interface WorkflowState {
	workflowInitialized: boolean;
	revision: SessionRevision;
	workflowSelection?: WorkflowSelection;
	workflowInitialization?: SessionInitialization;
	closing?: SessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	foregroundSubmissionID?: CommandID;
	destinationPreferences?: WorkflowDestinationPreferenceSet[];
	submissions?: WorkflowSubmission[];
	publications?: WorkflowConversationPublication[];
	updatedAt?: string;
	activities?: WorkflowActivity[];
	executions?: WorkflowExecution[];
	conversationOwnership?: WorkflowConversationOwnershipState[];
	triggers?: WorkflowTriggerRegistration[];
	eventSequence: number;
	commands?: WorkflowCommandRecord[];
}

export interface WorkflowTriggerInvocation {
	workflow: SessionArtifactSelection;
	bindings?: Record<string, SessionArtifactSelection>;
	configuration: SessionConfiguration;
	turnLimits?: TurnLimits;
	executionLimits?: WorkflowExecutionBudget;
}

interface WorkflowRuntimeEvent {
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	sequence: number;
	kind: WorkflowRuntimeEventKind;
	at: string;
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
	workflowRevision: SessionRevision;
	activities: WorkflowActivity[];
	executions: WorkflowExecution[];
	presentations: WorkflowExecutionPresentation[];
	responses: WorkflowResponsePresentation[];
	messageOrigins: WorkflowMessageOrigin[];
	publications: WorkflowConversationPublicationProjection[];
	destinationPreferences: WorkflowDestinationPreferenceSet[];
	triggers: WorkflowTriggerRegistrationPresentation[];
	stepOutcomes: WorkflowStepOutcomeProjection[];
}

/**
 * WorkflowResponseTarget identifies one Workflow-owned response without
 * exposing its internal Base turn identity.
 */
export interface WorkflowResponseTarget {
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
}

/**
 * WorkflowResponseCommandMeta supplies optional optimistic revisions for
 * response commands. Use SessionRevision from the Session and Revision from
 * the response presentation.
 */
export interface WorkflowResponseCommandMeta {
	id: CommandID;
	expectedSessionRevision?: SessionRevision;
	expectedResponseRevision?: SessionRevision;
}

export enum WorkflowResponseControlKind {
	UpdateContinuation = 'updateContinuation',
	Continue = 'continue',
	ExecuteCalls = 'executeCalls',
	RetryCall = 'retryCall',
	SkipCall = 'skipCall',
	CompleteCallAsError = 'completeCallAsError',
	ResolveWait = 'resolveWait',
	SetAutomationHold = 'setAutomationHold',
	Pause = 'pause',
	Resume = 'resume',
	Cancel = 'cancel',
}

/**
 * WorkflowResponseControlCommand covers the existing response controls using
 * Workflow identities. Only fields used by Kind need to be supplied.
 */
export interface WorkflowResponseControlCommand {
	meta: WorkflowResponseCommandMeta;
	target: WorkflowResponseTarget;
	kind: WorkflowResponseControlKind;
	continuation?: Continuation;
	expectedInputRevision?: SessionRevision;
	callIDs?: ToolCallID[];
	callID?: ToolCallID;
	continue?: boolean;
	error?: string;
	waitID?: WaitID;
	resolution?: SessionWaitResolution;
	waitInput?: SessionOpaqueJSON;
	tools?: boolean;
	continuationHold?: boolean;
	enabled?: boolean;
	holdScope?: SessionAutomationHoldScope;
	reason?: string;
}

/**
 * WorkflowResponseAppTarget identifies an App attached to a current or
 * historical response attempt.
 */
export interface WorkflowResponseAppTarget extends WorkflowResponseTarget {
	appInstanceID: AppInstanceID;
}

/**
 * WorkflowResponseAppPresentation identifies an MCP App through its owning
 * Workflow response. It contains no private App route or attachment content.
 */
export interface WorkflowResponseAppPresentation {
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
	appInstanceID: AppInstanceID;
	originToolCallID: ToolCallID;
	serverID: MCPRuntimeServerID;
	resourceURI?: string;
	views?: AppViewID[];
	createdAt: string;
	available: boolean;
	unavailableReason?: string;
	allowAppInitiatedToolCalls: boolean;
	requireApprovalForOpenLink: boolean;
	requireApprovalForContextUpdates: boolean;
}

/**
 * WorkflowResponseAppToolResult is an MCP Tool result for an App. Content is
 * the Tool result supplied by the MCP server, not a materialized Session
 * attachment. StructuredContent is arbitrary MCP JSON.
 *
 * The Wails bridge normalizes a null content list to an empty array.
 */
export interface WorkflowResponseAppToolResult {
	appInstanceID: AppInstanceID;
	toolCallID: ToolCallID;
	resultID?: ToolResultID;
	toolName?: string;
	isError: boolean;
	error?: string;
	content: MCPContent[];
	structuredContent?: SessionOpaqueJSON;
}

export interface OpenWorkflowResponseAppViewCommand {
	meta: WorkflowResponseCommandMeta;
	target: WorkflowResponseAppTarget;
	viewID: AppViewID;
}

export interface ExecuteWorkflowResponseAppToolCommand {
	meta: WorkflowResponseCommandMeta;
	target: WorkflowResponseAppTarget;
	viewID: AppViewID;
	toolName: string;
	arguments?: SessionOpaqueJSON;
}

export interface StageWorkflowResponseAppContextCommand {
	meta: WorkflowResponseCommandMeta;
	target: WorkflowResponseAppTarget;
	viewID: AppViewID;
	update: MCPAppContextUpdate;
}

export interface ReadWorkflowResponseAppResourceRequest {
	target: WorkflowResponseAppTarget;
	viewID: AppViewID;
	resourceURI?: string;
}

export interface ReadWorkflowResponseAppToolResultRequest {
	target: WorkflowResponseAppTarget;
	viewID: AppViewID;
	toolCallID: ToolCallID;
}

/**
 * WorkflowResponsePresentation is the public state of one response
 * WorkItem.
 *
 * A response is internally executed by BaseSession, but callers use only the
 * Workflow Execution and WorkItem identities. It deliberately excludes Base
 * Turn IDs, provider protocol values, attachment content, Tool binding data,
 * and rich binary Tool output.
 */
export interface WorkflowResponsePresentation {
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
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
	error?: OperationError;
	continuation: WorkflowResponseContinuationPresentation;
	toolCalls?: SessionToolCall[];
	waits?: TurnWait[];
	outcome?: TurnOutcome;
}

export interface UnifiedTimelineItem {
	kind: string;
	occurredAtUnixMilli: number;
	tieBreaker: string;
	message?: ConversationMessage;
	activity?: WorkflowActivity;
}

export interface UnifiedWaitRelation {
	baseTurnID: TurnID;
	baseWaitID: WaitID;
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
	workflowWaitID?: WaitID;
}

/**
 * WorkflowMessageOrigin safely associates a visible message with its owning
 * Workflow execution. It never exposes a Base Turn ID or provider payload.
 */
export interface WorkflowMessageOrigin {
	messageID: MessageID;
	executionID: WorkflowExecutionID;
	workItemID?: WorkflowWorkItemID;
	responseID?: string;
}

export interface UnifiedSessionPresentation {
	authorityBoundary: WorkflowActionAuthority;
	timeline: UnifiedTimelineItem[];
	executions: WorkflowExecutionPresentation[];
	responses: WorkflowResponsePresentation[];
	apps: WorkflowResponseAppPresentation[];
	actions: WorkflowActionDescriptor[];
	messageOrigins: WorkflowMessageOrigin[];
	waitRelations: UnifiedWaitRelation[];
}

/**
 * WorkflowSessionEventState is lightweight Session state included with each
 * Workflow event. It is not a Session snapshot and contains no attachment
 * representation content.
 */
export interface WorkflowSessionEventState {
	revision: SessionRevision;
	workflowRevision: SessionRevision;
	conversationRevision: SessionRevision;
	conversationEpoch: SessionRevision;
	/**
	 * Exact publication boundary at the event watermark.
	 */
	conversationBoundary: ConversationBoundary;
	title?: string;
	selection?: WorkflowSelection;
	initialization?: SessionInitialization;
	closing?: SessionClosing;
	foregroundExecutionID?: WorkflowExecutionID;
	composerConfiguration?: SessionComposerConfigurationPresentation;
}

/**
 * WorkflowMessageEditDraft is the complete safe input required to open an
 * edit-and-resend UI. It contains no provider replay data, attachment source
 * reference, Base Turn identity, private Tool binding, or credential.
 */
export interface WorkflowMessageEditDraft {
	sessionID: SessionID;
	messageID: MessageID;
	executionID: WorkflowExecutionID;
	executionRevision: SessionRevision;
	message: UserInput;
	data: SessionOpaqueJSON;
	configuration: SessionConfiguration;
	workflow: WorkflowSelectionRequest;
	limits?: WorkflowSubmissionLimits;
	destinationOverrides?: WorkflowDestinationOverride[];
}

/**
 * Safe historical reuse input.
 *
 * It has no raw execution graph, Base Turn ID, provider replay payload,
 * private App route, credential, or Tool authorization state.
 */
export interface WorkflowExecutionReuseDraft {
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	sourceExecutionRevision: SessionRevision;
	available: boolean;
	unavailableReason?: string;
	workflow: WorkflowSelectionRequest;
	bindingGeneration: SessionRevision;
	sourceMessageID?: MessageID;
	sharedMessage?: UserInput;
	businessInput: SessionOpaqueJSON;
	workflowAttachments?: WorkflowAttachmentInput[];
	configuration: SessionConfiguration;
	turnLimits?: TurnLimits;
	executionLimits?: WorkflowExecutionBudget;
	destinationOverrides?: WorkflowDestinationOverride[];
}

/**
 * SessionRuntimeEvent is the typed event.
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
	executionID?: WorkflowExecutionID;
	workItemID?: WorkflowWorkItemID;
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
	session: WorkflowSessionEventState;
	execution?: WorkflowExecutionPresentation;
	message?: ConversationMessage;
	activity?: WorkflowActivity;
	/**
	 * Safe ownership for a visible conversation message.
	 */
	messageOrigin?: WorkflowMessageOrigin;
	responseDelta?: WorkflowResponseDeltaEventData;
	responseCompleted?: WorkflowResponseCompletedEventData;
	/**
	 * Apps are upserts keyed by AppInstanceID. AppToolResult is present for
	 * an originating or App-initiated MCP Tool result.
	 */
	apps?: WorkflowResponseAppPresentation[];
	appToolResult?: WorkflowResponseAppToolResult;
	response?: WorkflowResponsePresentation;
}

/**
 * UnifiedSessionSnapshot is the one public full Session view used for initial
 * hydration and recovery after a detected cursor gap.
 *
 * It intentionally does not expose BaseSession, raw Turns, raw Workflow
 * executions, provider protocol state, attachment content, or native handles.
 */
export interface UnifiedSessionSnapshot {
	schemaVersion: string;
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	workflowRevision: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	conversation: ConversationProjection;
	conversationBoundary: ConversationBoundary;
	composerConfiguration: SessionComposerConfigurationPresentation;
	selection?: WorkflowSelection;
	closing?: SessionClosing;
	sessionEventSequence: number;
	initialization?: SessionInitialization;
	ready: boolean;
	foregroundExecutionID?: WorkflowExecutionID;
	workflowEventSequence: number;
	eventStreamID: string;
	eventSequence: number;
	destinationPreferences?: WorkflowDestinationPreferenceSet[];
	triggers?: WorkflowTriggerRegistrationPresentation[];
	stepOutcomes?: WorkflowStepOutcomeProjection[];
	presentation: UnifiedSessionPresentation;
}

export interface UnifiedSessionReadResult {
	state: UnifiedSessionReadState;
	snapshot?: UnifiedSessionSnapshot;
	message?: string;
}

export interface WorkflowTurnProvenance {
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
	frameID: WorkflowProgramFrameID;
	attemptIDs?: WorkflowAttemptID[];
	currentReference?: boolean;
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

export enum WorkflowSessionCommandRejectionOwner {
	Base = 'base',
	Workflow = 'workflow',
	Turn = 'turn',
	Execution = 'execution',
	Binding = 'binding',
	Conversation = 'conversation',
}

export enum WorkflowSessionCommandRejectionCode {
	Rejected = 'rejected',
	Conflict = 'conflict',
	Closed = 'closed',
}

export interface WorkflowSessionCommandRejection {
	code: WorkflowSessionCommandRejectionCode;
	owner: WorkflowSessionCommandRejectionOwner;
	message: string;
	retryable?: boolean;
	details?: SessionOpaqueJSON;
}

export interface WorkflowSessionPreparationFailure {
	code: string;
	message: string;
	resolution: OperationResolutionSummary;
}

export interface WorkflowSessionCommandReceipt {
	commandID: CommandID;
	accepted: boolean;
	committed: boolean;
	derivedIndexPending?: boolean;
	duplicate?: boolean;
	pending?: boolean;
	sessionID?: SessionID;
	baseRevision?: SessionRevision;
	sessionRevision?: SessionRevision;
	workflowRevision?: SessionRevision;
	turnID?: TurnID;
	turnRevision?: SessionRevision;
	responseRevision?: SessionRevision;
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
	triggerIDs?: WorkflowTriggerID[];
	appInstanceIDs?: AppInstanceID[];
	rejection?: WorkflowSessionCommandRejection;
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

export interface WorkflowSessionDeleteCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	reason?: string;
}

export interface WorkflowSubmissionInput {
	message?: UserInput;
	data?: SessionOpaqueJSON;
	attachments?: WorkflowAttachmentSubmissionInput[];
}

export interface WorkflowSubmissionLimits {
	turn?: TurnLimits;
	execution?: WorkflowExecutionBudget;
}

export interface WorkflowResultSourceReference {
	executionID: WorkflowExecutionID;
	expectedExecutionRevision?: SessionRevision;
}

export interface WorkflowSubmissionCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	executionID?: WorkflowExecutionID;
	input: WorkflowSubmissionInput;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSelectionRequest;
	bindings?: Record<string, SessionArtifactSelection>;
	limits?: WorkflowSubmissionLimits;
	destinationOverrides?: WorkflowDestinationOverride[];
	resultSource?: WorkflowResultSourceReference;
	replaceMessageID?: MessageID;
}

/**
 * Submission payload used by the atomic Session preference and submission
 * command. Session defaults are deliberately owned by the enclosing command.
 */
export interface WorkflowSessionSubmissionRequest {
	executionID?: WorkflowExecutionID;
	input: WorkflowSubmissionInput;

	/**
	 * Configuration is captured only by this Execution. Omission means use
	 * effective Session defaults. Existing clear and collection override
	 * fields express explicit clears; omission and JSON null do not clear a
	 * persisted Session preference.
	 */
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSelectionRequest;
	bindings?: Record<string, SessionArtifactSelection>;
	limits?: WorkflowSubmissionLimits;
	destinationOverrides?: WorkflowDestinationOverride[];
	replaceMessageID?: MessageID;
	resultSource?: WorkflowResultSourceReference;
}

/**
 * One durable command that can create a Session when needed,
 * apply Session defaults, apply destination preferences, and admit new work.
 *
 * `meta.id` is the only caller retry identity. Internal Base and Workflow
 * commands are derived by the backend.
 */
export interface WorkflowApplySessionPreferencesAndSubmitCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	title?: string;
	sessionDefaults?: SessionConfiguration;
	destinationPreferences?: WorkflowDestinationOverride[];
	submission: WorkflowSessionSubmissionRequest;
}

export interface WorkflowPreparationRequest {
	sessionID?: SessionID;
	input: WorkflowSubmissionInput;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSelectionRequest;
	bindings?: Record<string, SessionArtifactSelection>;
	limits?: WorkflowSubmissionLimits;
	destinationOverrides?: WorkflowDestinationOverride[];
}

export interface WorkflowSetTriggerRegistrationStateCommand {
	meta: WorkflowCommandMeta;
	sessionID: SessionID;
	triggerID: WorkflowTriggerID;
	state: WorkflowTriggerRegistrationState;
}

export interface WorkflowTriggerRegistrationCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	workflowSelection?: WorkflowSelectionRequest;
	configuration?: SessionConfiguration;
	bindings?: Record<string, SessionArtifactSelection>;
	limits?: WorkflowSubmissionLimits;
	triggerNames?: string[];
	replaceTriggerIDs?: WorkflowTriggerID[];
}

export interface WorkflowRemoveTriggerRegistrationCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	triggerID: WorkflowTriggerID;
}

export interface WorkflowSetWorkflowDestinationPreferencesCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	workflowSelection?: WorkflowSelectionRequest;
	overrides: WorkflowDestinationOverride[];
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

export interface WorkflowPublishExecutionResultCommand {
	meta: WorkflowSessionCommandMeta;
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	boundary: ConversationBoundary;
}

export interface WorkflowEntryTriggerEvent {
	event: string;
	behavior: WorkflowTriggerBehavior;
}

export interface WorkflowEntryTriggerSchedule {
	calendar?: string;
	interval?: WorkflowDuration;
	timeZone?: string;
	overlap: WorkflowTriggerOverlap;
	missed: WorkflowTriggerMissed;
}

export interface WorkflowEntryTrigger {
	name: string;
	displayName: string;
	description?: string;
	kind: WorkflowTriggerKind;
	event?: WorkflowEntryTriggerEvent;
	schedule?: WorkflowEntryTriggerSchedule;
}

export enum WorkflowEntryPresentationMode {
	WorkflowEntryPresentationModeOrdinaryMessage = 'ordinaryMessage',
	WorkflowEntryPresentationModeProcessLaunch = 'processLaunch',
}

/**
 * WorkflowEntryPresentation lets the frontend distinguish normal repeated
 * messaging from a deliberate process launch without inspecting Artifact
 * names, Workflow topology, or frontend source metadata.
 */

export interface WorkflowEntryPresentation {
	mode: WorkflowEntryPresentationMode;
	messageWorkflow: WorkflowCatalogOption;
}

export interface WorkflowEntryDescriptionRequest {
	sessionID?: SessionID;
	selection?: WorkflowSelectionRequest;
}

export interface WorkflowEntryDescription {
	workflow: WorkflowCatalogOption;
	presentation: WorkflowEntryPresentation;
	input?: WorkflowEntryInput;
	participants: WorkflowEntryParticipant[];
	destinations: WorkflowEntryDestination[];
	bindings: WorkflowBindingDescriptor[];
	attachmentDestinations: WorkflowEntryAttachmentDestination[];
	triggers: WorkflowEntryTrigger[];
}

export interface WorkflowPreparationSummary {
	entry: WorkflowEntryDescription;
	ready: boolean;
	effectiveModelCount: number;
	additionalInput?: WorkflowAdditionalInputPreparation;
	participants: WorkflowPreparationParticipant[];
	destinations: WorkflowPreparationDestination[];
	attachments: WorkflowPreparationAttachmentEligibility[];
	diagnostics?: WorkflowPreparationDiagnostic[];
}
