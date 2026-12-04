import type { ArtifactRef } from '@/spec/artifact';
import type { InferenceUsage, ToolOutputItemUnion } from '@/spec/inference';
import type { MCPRuntimeServerID } from '@/spec/mcp';
import type { Session } from '@/spec/session';

/**
 * Session V3 uses canonical JSON only at bounded arbitrary-data boundaries.
 * Typed Session, Execution, and Workflow fields remain frontend-owned
 * projections of their backend counterparts.
 */
export type SessionV3CanonicalValue = unknown;
export type SessionV3Timestamp = string;
export type SessionV3SessionID = string;
export type SessionV3ExecutionID = string;
export type SessionV3Revision = number;
export type SessionV3CommandID = string;
export type SessionV3ActivityID = string;
export type SessionV3ProgramFrameID = string;
export type SessionV3WorkItemID = string;
export type SessionV3AttemptID = string;
export type SessionV3WaitID = string;
export type SessionV3AppInstanceID = string;
export type SessionV3AppViewID = string;
export type SessionV3TriggerID = string;
export type SessionV3TriggerOccurrenceID = string;

export enum SessionV3ActionKind {
	Tool = 'tool',
}

export enum SessionV3ActivityKind {
	Message = 'message',
	Action = 'action',
	Workflow = 'workflow',
	Wait = 'wait',
}

export enum SessionV3ActivityVisibility {
	User = 'user',
	Audit = 'audit',
	Both = 'both',
}

export enum SessionV3AttachmentKind {
	Text = 'text',
	Image = 'image',
	File = 'file',
	URL = 'url',
}

export enum SessionV3AttachmentSourceKind {
	File = 'file',
	Directory = 'directory',
	URL = 'url',
}

export enum SessionV3AttachmentSourceMode {
	Auto = 'auto',
	Text = 'text',
	File = 'file',
	Image = 'image',
	Page = 'page',
	Link = 'link',
}

export enum SessionV3AttemptState {
	Intent = 'intent',
	Dispatched = 'dispatched',
	Confirmed = 'confirmed',
	Failed = 'failed',
	Uncertain = 'uncertain',
	Cancelled = 'cancelled',
}

export enum SessionV3AutomationHoldScope {
	OneBatch = 'oneBatch',
	Indefinite = 'indefinite',
}

export enum SessionV3CollectionOverrideMode {
	Inherit = 'inherit',
	Add = 'add',
	Remove = 'remove',
	Replace = 'replace',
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

export enum SessionV3ConfigurationOwner {
	Platform = 'platform',
	Model = 'model',
	Agent = 'agent',
	Workspace = 'workspace',
	Session = 'session',
	Invocation = 'invocation',
	User = 'user',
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

export enum SessionV3MessageRole {
	System = 'system',
	Developer = 'developer',
	User = 'user',
	Assistant = 'assistant',
	Tool = 'tool',
}

export enum SessionV3MessageStatus {
	Accepted = 'accepted',
	Continuation = 'continuation',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
	Uncertain = 'uncertain',
	Interrupted = 'interrupted',
}

export enum SessionV3MCPToolExposure {
	None = 'none',
	All = 'all',
	Selected = 'selected',
}

export enum SessionV3ModelDefaultField {
	AdapterParameters = 'adapterParameters',
	CacheControl = 'cacheControl',
	MaxOutputTokens = 'maxOutputTokens',
	MaxPromptTokens = 'maxPromptTokens',
	Output = 'output',
	Reasoning = 'reasoning',
	StopSequences = 'stopSequences',
	Stream = 'stream',
	SystemPrompt = 'systemPrompt',
	Temperature = 'temperature',
	TimeoutMS = 'timeoutMS',
}

export enum SessionV3ProgramFramePortBoundary {
	None = '',
	PublishedWorkflow = 'publishedWorkflow',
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
	ExecutionChanged = 'executionChanged',
	WorkChanged = 'workChanged',
	WaitChanged = 'waitChanged',
	RecoveryApplied = 'recoveryApplied',
}

export enum SessionV3TextDispatchInsert {
	Instructions = 'instructions',
	UserMessage = 'user-message',
}

export enum SessionV3ToolBindingKind {
	Go = 'go',
	MCP = 'mcp',
	Skill = 'skill',
	Provider = 'provider',
	Unresolved = 'unresolved',
}

export enum SessionV3ToolCallSource {
	Model = 'model',
	App = 'app',
}

export enum SessionV3ToolOutputKind {
	Success = 'success',
	Error = 'error',
	Skipped = 'skipped',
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
	LLM = 'llm',
	Tool = 'tool',
	Service = 'service',
	Activity = 'activity',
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

export interface SessionV3ArtifactSelection extends ArtifactRef {
	expectedRevision?: SessionV3Revision;
	expectedDigest?: string;
}

export interface SessionV3ArtifactPin extends ArtifactRef {
	revision: number;
	digest: string;
}

export interface SessionV3CommandMeta {
	id: SessionV3CommandID;
	expectedSessionRevision?: SessionV3Revision;
	expectedExecutionRevision?: SessionV3Revision;
}

export interface SessionV3SanitizedError {
	code: string;
	category?: SessionV3ErrorCategory;
	message: string;
	retryable?: boolean;
	stepPath?: string;
	effectState?: SessionV3EffectState;
	details?: SessionV3CanonicalValue;
	causes?: SessionV3SanitizedError[];
}

export interface SessionV3ExternalReceipt {
	system: string;
	reference: string;
	confirmedAt: SessionV3Timestamp;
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

export interface SessionV3AutomationHold {
	enabled: boolean;
	scope?: SessionV3AutomationHoldScope;
	targetWorkItemID?: SessionV3WorkItemID;
	setByCommandID?: SessionV3CommandID;
}

export interface SessionV3ExecutionControls {
	paused: boolean;
	cancellationRequested: boolean;
	continueRequested: boolean;
	automaticTools: SessionV3AutomationHold;
	automaticContinuation: SessionV3AutomationHold;
}

export interface SessionV3HistorySelection {
	all?: boolean;
	includePreviousUserTurns?: number;
}

export interface SessionV3ModelReasoningOverride {
	type?: string;
	level?: string;
	tokens?: number;
	summaryStyle?: string;
	context?: string;
	mode?: string;
}

export interface SessionV3ModelCacheControlOverride {
	kind?: string;
	ttl?: string;
	key?: string;
}

export interface SessionV3ModelOutputJSONSchemaOverride {
	name?: string;
	description?: string;
	schema?: SessionV3CanonicalValue;
	strict?: boolean;
}

export interface SessionV3ModelOutputFormatOverride {
	kind?: string | null;
	jsonSchema?: SessionV3ModelOutputJSONSchemaOverride;
}

export interface SessionV3ModelOutputOverride {
	verbosity?: string;
	format?: SessionV3ModelOutputFormatOverride;
}

export interface SessionV3ModelDefaultsOverride {
	stream?: boolean;
	maxPromptTokens?: number;
	maxOutputTokens?: number;
	temperature?: number;
	systemPrompt?: string;
	timeoutMS?: number;
	reasoning?: SessionV3ModelReasoningOverride;
	cacheControl?: SessionV3ModelCacheControlOverride;
	output?: SessionV3ModelOutputOverride;
	stopSequences?: string[];
	adapterParameters?: Record<string, SessionV3CanonicalValue>;
	clear?: SessionV3ModelDefaultField[];
}

export interface SessionV3Instruction {
	id: string;
	label?: string;
	content: string;
	owner?: SessionV3ConfigurationOwner;
	sourceKey?: string;
}

export interface SessionV3ArtifactOverride {
	key: string;
	mode: SessionV3CollectionOverrideMode;
	value?: SessionV3ArtifactSelection;
}

export interface SessionV3MCPToolSelection {
	toolName: string;
	expectedDigest?: string;
	approvalRule?: string;
	executionMode?: string;
}

export interface SessionV3MCPResourceSelection {
	uri: string;
	expectedDigest?: string;
}

export interface SessionV3MCPResourceTemplateSelection {
	uriTemplate: string;
	expectedDigest?: string;
	arguments?: Record<string, string>;
}

export interface SessionV3MCPPromptSelection {
	promptName: string;
	expectedDigest?: string;
	arguments?: Record<string, string>;
}

export interface SessionV3MCPServerSelection {
	server: SessionV3ArtifactSelection;
	includeServerInstructions?: boolean;
	toolExposure: SessionV3MCPToolExposure;
	selectedTools?: SessionV3MCPToolSelection[];
	resources?: SessionV3MCPResourceSelection[];
	resourceTemplates?: SessionV3MCPResourceTemplateSelection[];
	prompts?: SessionV3MCPPromptSelection[];
}

export interface SessionV3MCPServerOverride {
	key: string;
	mode: SessionV3CollectionOverrideMode;
	value?: SessionV3MCPServerSelection;
}

export interface SessionV3ToolSelection {
	artifact: SessionV3ArtifactSelection;
	userArguments?: SessionV3CanonicalValue;
	autoExecute?: boolean;
}

export interface SessionV3WorkspaceSelectionOverrides {
	context?: SessionV3ArtifactOverride[];
	skills?: SessionV3ArtifactOverride[];
	mcp?: SessionV3MCPServerOverride[];
}

export interface SessionV3CollectionPolicy {
	mode?: SessionV3CollectionOverrideMode;
	removed?: string[];
}

export interface SessionV3SessionCollectionPolicies {
	systemInstructions?: SessionV3CollectionPolicy;
	instructionArtifacts?: SessionV3CollectionPolicy;
	toolSelections?: SessionV3CollectionPolicy;
	skills?: SessionV3CollectionPolicy;
	activeSkills?: SessionV3CollectionPolicy;
	mcp?: SessionV3CollectionPolicy;
}

export interface SessionV3SessionDefaults {
	model?: SessionV3ArtifactSelection;
	modelOverrides?: SessionV3ModelDefaultsOverride;
	agent?: SessionV3ArtifactSelection;
	workspace?: SessionV3ArtifactSelection;
	workspaceOverrides?: SessionV3WorkspaceSelectionOverrides;
	systemInstructions?: SessionV3Instruction[];
	instructionArtifacts?: SessionV3ArtifactSelection[];
	temperature?: number;
	metadata?: SessionV3CanonicalValue;
	history: SessionV3HistorySelection;
	toolSelections?: SessionV3ToolSelection[];
	skills?: SessionV3ArtifactSelection[];
	activeSkills?: SessionV3ArtifactSelection[];
	mcp?: SessionV3MCPServerSelection[];
	collectionPolicies?: SessionV3SessionCollectionPolicies;
	conversationBudget?: SessionV3ExecutionBudget;
}

export interface SessionV3SessionDefaultsOverride {
	model?: SessionV3ArtifactSelection;
	modelOverrides?: SessionV3ModelDefaultsOverride;
	agent?: SessionV3ArtifactSelection;
	workspace?: SessionV3ArtifactSelection;
	workspaceOverrides?: SessionV3WorkspaceSelectionOverrides;
	systemInstructions?: SessionV3Instruction[];
	instructionArtifacts?: SessionV3ArtifactSelection[];
	temperature?: number;
	metadata?: SessionV3CanonicalValue;
	history?: SessionV3HistorySelection;
	toolSelections?: SessionV3ToolSelection[];
	skills?: SessionV3ArtifactSelection[];
	activeSkills?: SessionV3ArtifactSelection[];
	mcp?: SessionV3MCPServerSelection[];
	collectionPolicies?: SessionV3SessionCollectionPolicies;
	clear?: string[];
}

export interface SessionV3Attachment {
	kind: SessionV3AttachmentKind;
	label?: string;
	mimeType?: string;
	digest?: string;
	text?: string;
	base64Data?: string;
	url?: string;
	sourceURL?: string;
}

export interface SessionV3AttachmentSource {
	kind: SessionV3AttachmentSourceKind;
	path?: string;
	url?: string;
	label?: string;
	mode?: SessionV3AttachmentSourceMode;
}

export interface SessionV3AppContextContent {
	type: string;
	text?: string;
	uri?: string;
	name?: string;
	description?: string;
	mimeType?: string;
	data?: string;
	displayName?: string;
}

export interface SessionV3AppContextUpdate {
	appInstanceID: SessionV3AppInstanceID;
	viewID: SessionV3AppViewID;
	serverID: MCPRuntimeServerID;
	resourceURI?: string;
	content?: SessionV3AppContextContent[];
	structuredContent?: SessionV3CanonicalValue;
	updatedAt: SessionV3Timestamp;
	serverDisplayName?: string;
	appDisplayName?: string;
	contextLabel?: string;
	structuredContentLabel?: string;
}

export interface SessionV3MessageInput {
	text?: string;
	attachments?: SessionV3Attachment[];
	attachmentSources?: SessionV3AttachmentSource[];
	metadata?: SessionV3CanonicalValue;
	defaults?: SessionV3SessionDefaultsOverride;
	invocationBudget?: SessionV3ExecutionBudget;
}

export interface SessionV3ContinuationInput {
	revision: SessionV3Revision;
	consumedRevision?: SessionV3Revision;
	text?: string;
	attachments?: SessionV3Attachment[];
	appContext?: SessionV3AppContextUpdate[];
	metadata?: SessionV3CanonicalValue;
	invocationDefaults?: SessionV3SessionDefaults;
	invocationBudget?: SessionV3ExecutionBudget;
	updatedAt?: SessionV3Timestamp;
}

export interface SessionV3ToolResultActivity {
	workItemID: SessionV3WorkItemID;
	callID: string;
	providerCallID?: string;
	choiceID?: string;
	name: string;
	type?: string;
	kind: SessionV3ToolOutputKind;
	text?: string;
	contents?: ToolOutputItemUnion[];
	structured?: SessionV3CanonicalValue;
	error?: string;
}

export interface SessionV3MessageActivity {
	role: SessionV3MessageRole;
	status?: SessionV3MessageStatus;
	text?: string;
	attachments?: SessionV3Attachment[];
	toolResults?: SessionV3ToolResultActivity[];
	appContext?: SessionV3AppContextUpdate[];
	metadata?: SessionV3CanonicalValue;
	error?: SessionV3SanitizedError;
	invocationDefaults?: SessionV3SessionDefaults;
	invocationBudget?: SessionV3ExecutionBudget;
}

export interface SessionV3ActionActivity {
	title: string;
	summary?: string;
	actionKind?: SessionV3ActionKind;
	outcome?: string;
	output?: SessionV3CanonicalValue;
	error?: SessionV3SanitizedError;
	receipt?: SessionV3ExternalReceipt;
}

export interface SessionV3WorkflowActivity {
	phase: SessionV3WorkflowActivityPhase;
	summary?: string;
	path?: string;
	output?: SessionV3CanonicalValue;
	error?: SessionV3SanitizedError;
}

export interface SessionV3WaitActivity {
	waitID: SessionV3WaitID;
	status: SessionV3WaitStatus;
	summary?: string;
	resolution?: SessionV3WaitResolution;
	error?: SessionV3SanitizedError;
}

export interface SessionV3Activity {
	id: SessionV3ActivityID;
	kind: SessionV3ActivityKind;
	visibility: SessionV3ActivityVisibility;
	createdAt: SessionV3Timestamp;
	executionID?: SessionV3ExecutionID;
	frameID?: SessionV3ProgramFrameID;
	workItemID?: SessionV3WorkItemID;
	attemptID?: SessionV3AttemptID;
	parentID?: SessionV3ActivityID;
	message?: SessionV3MessageActivity;
	action?: SessionV3ActionActivity;
	workflow?: SessionV3WorkflowActivity;
	wait?: SessionV3WaitActivity;
}

export interface SessionV3LLMStreamState {
	text?: string;
	thinking?: string;
	updatedAt: SessionV3Timestamp;
	attemptID?: SessionV3AttemptID;
}

export interface SessionV3GoToolBinding {
	target: SessionV3ArtifactPin;
	logicalName?: string;
	function?: string;
	timeoutMS?: number;
}

export interface SessionV3MCPToolBinding {
	serverArtifact?: SessionV3ArtifactPin;
	serverID: MCPRuntimeServerID;
	providerToolName: string;
	choiceID: string;
	toolName: string;
	toolDigest: string;
	approvalRule: string;
	executionMode: string;
}

export interface SessionV3SkillToolBinding {
	name: string;
}

export interface SessionV3ProviderToolBinding {
	artifact?: SessionV3ArtifactPin;
	type: string;
	name: string;
}

export interface SessionV3UnresolvedToolBinding {
	reason: string;
}

export interface SessionV3ToolBinding {
	kind: SessionV3ToolBindingKind;
	go?: SessionV3GoToolBinding;
	mcp?: SessionV3MCPToolBinding;
	skill?: SessionV3SkillToolBinding;
	provider?: SessionV3ProviderToolBinding;
	unresolved?: SessionV3UnresolvedToolBinding;
}

export interface SessionV3ToolCall {
	id: string;
	providerCallID?: string;
	name: string;
	choiceID?: string;
	type?: string;
	displayName?: string;
	description?: string;
	source?: SessionV3ToolCallSource;
	appInstanceID?: SessionV3AppInstanceID;
	arguments?: SessionV3CanonicalValue;
	binding: SessionV3ToolBinding;
	automatic: boolean;
}

export interface SessionV3ToolOutput {
	kind: SessionV3ToolOutputKind;
	text?: string;
	contents?: ToolOutputItemUnion[];
	structured?: SessionV3CanonicalValue;
	error?: string;
	skillState?: SessionV3SkillSelectionState;
}

export interface SessionV3LLMOutput {
	text?: string;
	thinking?: string;
	toolCalls?: SessionV3ToolCall[];
	usage?: InferenceUsage;
	protocolOutputs?: SessionV3CanonicalValue[];
	debugDetails?: SessionV3CanonicalValue;
}

export interface SessionV3SkillSelectionState {
	enabled?: SessionV3ArtifactPin[];
	active?: SessionV3ArtifactPin[];
}

export interface SessionV3InstructionDispatchPlan {
	id: string;
	label?: string;
	content: string;
	owner?: SessionV3ConfigurationOwner;
	order?: number;
	artifact?: SessionV3ArtifactPin;
}

export interface SessionV3TextDispatchPlan {
	artifact: SessionV3ArtifactPin;
	insert: SessionV3TextDispatchInsert;
	content?: string;
}

export interface SessionV3SkillDispatchPlan {
	artifact: SessionV3ArtifactPin;
	active?: boolean;
}

export interface SessionV3MCPToolDispatchPlan {
	name: string;
	expectedDigest?: string;
	approvalRule?: string;
	executionMode?: string;
}

export interface SessionV3MCPDispatchPlan {
	server: SessionV3ArtifactPin;
	includeServerInstructions?: boolean;
	toolExposure: SessionV3MCPToolExposure;
	discoveryDigest?: string;
	tools?: SessionV3MCPToolDispatchPlan[];
	resources?: SessionV3MCPResourceSelection[];
	resourceTemplates?: SessionV3MCPResourceTemplateSelection[];
	prompts?: SessionV3MCPPromptSelection[];
}

export interface SessionV3ModelDispatchTarget {
	artifact: SessionV3ArtifactPin;
}

export interface SessionV3ToolDispatchPlan {
	call: SessionV3ToolCall;
	providerManaged?: boolean;
	providerConfiguration?: SessionV3CanonicalValue;
	choice?: SessionV3CanonicalValue;
}

export interface SessionV3AgentDispatchPlan {
	artifact: SessionV3ArtifactPin;
	includeModelSystemPrompt?: boolean;
	model?: SessionV3ModelDispatchTarget;
	workspace?: SessionV3WorkspaceDispatchPlan;
	instructions?: SessionV3InstructionDispatchPlan[];
	texts?: SessionV3TextDispatchPlan[];
	tools?: SessionV3ToolDispatchPlan[];
	skills?: SessionV3SkillDispatchPlan[];
	mcp?: SessionV3MCPDispatchPlan[];
}

export interface SessionV3ContextDispatchPlan {
	name: string;
	value: SessionV3CanonicalValue;
}

export interface SessionV3ChannelDispatchPlan {
	name: string;
	cursor?: number;
	access: SessionV3WorkflowPortAccess;
}

export interface SessionV3WorkspaceDispatchPlan {
	artifact: SessionV3ArtifactPin;
	instructions?: SessionV3InstructionDispatchPlan[];
	texts?: SessionV3TextDispatchPlan[];
	skills?: SessionV3SkillDispatchPlan[];
	mcp?: SessionV3MCPDispatchPlan[];
	context?: SessionV3ContextDispatchPlan[];
}

export interface SessionV3AttachmentDispatchPlan {
	messageID?: SessionV3ActivityID;
	attachment: SessionV3Attachment;
}

export interface SessionV3MessageDispatchPlan {
	id?: string;
	role: SessionV3MessageRole;
	text?: string;
	attachments?: SessionV3Attachment[];
	toolResults?: SessionV3ToolResultActivity[];
	appContext?: SessionV3AppContextUpdate[];
	metadata?: SessionV3CanonicalValue;
}

export interface SessionV3PortPlan {
	name: string;
	direction: SessionV3WorkflowPortDirection;
	stream?: boolean;
	schema: SessionV3CanonicalValue;
	channelSchema: SessionV3CanonicalValue;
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
	values?: SessionV3CanonicalValue[];
	streamed?: boolean;
	captured?: boolean;
}

export interface SessionV3ModelDispatchPlan {
	agent?: SessionV3AgentDispatchPlan;
	workspace?: SessionV3WorkspaceDispatchPlan;
	model: SessionV3ModelDispatchTarget;
	providerTools?: SessionV3ToolDispatchPlan[];
	modelOverrides?: SessionV3ModelDefaultsOverride;
	instructions?: SessionV3InstructionDispatchPlan[];
	texts?: SessionV3TextDispatchPlan[];
	tools?: SessionV3ToolDispatchPlan[];
	skills?: SessionV3SkillDispatchPlan[];
	mcp?: SessionV3MCPDispatchPlan[];
	attachments?: SessionV3AttachmentDispatchPlan[];
	messages?: SessionV3MessageDispatchPlan[];
	context?: SessionV3ContextDispatchPlan[];
	channels?: SessionV3ChannelDispatchPlan[];
	ports?: SessionV3PortPlan[];
	portInputs?: SessionV3PortInput[];
	history: SessionV3HistorySelection;
	providerInputs?: SessionV3CanonicalValue[];
	finalSystemPrompt?: string;
	preparationOwner?: string;
	runtimeConfiguration?: SessionV3CanonicalValue;
}

export interface SessionV3PreparedTool {
	artifact: SessionV3ArtifactPin;
	userArguments?: SessionV3CanonicalValue;
	autoExecute?: boolean;
	owner: SessionV3ConfigurationOwner;
}

export interface SessionV3PreparedSkill {
	artifact: SessionV3ArtifactPin;
	enabled?: boolean;
	active?: boolean;
	instructions?: boolean;
	instructionContent?: string;
	owner: SessionV3ConfigurationOwner;
}

export interface SessionV3PreparedWorkspacePrompt {
	instructions: string;
	userContext: string;
}

export interface SessionV3PreparedContributionPlan {
	model?: SessionV3ArtifactPin;
	agent?: SessionV3ArtifactPin;
	workspace?: SessionV3ArtifactPin;
	includeModelSystemPrompt?: boolean;
	texts?: SessionV3TextDispatchPlan[];
	tools?: SessionV3PreparedTool[];
	skills?: SessionV3PreparedSkill[];
	mcp?: SessionV3MCPDispatchPlan[];
	workspaceInstructions?: SessionV3Instruction[];
	workspaceContext?: string[];
	workspacePrompt?: SessionV3PreparedWorkspacePrompt;
	workspacePromptPrepared?: boolean;
	ownerProvenance?: SessionV3ConfigurationOwner;
}

export interface SessionV3ServiceDispatchPlan {
	id: string;
	bindingVersion: string;
	input: SessionV3CanonicalValue;
	context?: SessionV3CanonicalValue;
	ports?: SessionV3PortPlan[];
	portInputs?: SessionV3PortInput[];
	effect: SessionV3EffectContract;
}

export interface SessionV3ActivityDispatchPlan {
	id: string;
	bindingVersion: string;
	input: SessionV3CanonicalValue;
	context?: SessionV3CanonicalValue;
	ports?: SessionV3PortPlan[];
	portInputs?: SessionV3PortInput[];
	effect: SessionV3EffectContract;
}

export interface SessionV3SemanticBinding {
	version: string;
	artifacts?: SessionV3ArtifactPin[];
	plan?: SessionV3ModelDispatchPlan;
	service?: SessionV3ServiceDispatchPlan;
	activity?: SessionV3ActivityDispatchPlan;
	targetFingerprint: string;
	boundAt: SessionV3Timestamp;
}

export interface SessionV3EffectContract {
	kind: SessionV3EffectKind;
	idempotencyKey?: string;
	keyedNative?: boolean;
	reconcile?: boolean;
	compensate?: boolean;
}

export interface SessionV3LLMWork {
	model?: SessionV3ArtifactSelection;
	agent?: SessionV3ArtifactSelection;
	inputActivityID: SessionV3ActivityID;
	continuationWorkItemIDs?: SessionV3WorkItemID[];
	systemInstructions?: SessionV3Instruction[];
	temperature?: number;
	invocationDefaults?: SessionV3SessionDefaults;
	isolatedInput?: boolean;
	historyActivityIDs?: SessionV3ActivityID[];
	providerTools?: SessionV3ToolDispatchPlan[];
	preparedInvocation?: SessionV3PreparedContributionPlan;
}

export interface SessionV3LLMToolOrigin {
	originWorkItemID: SessionV3WorkItemID;
	targetFingerprint: string;
	planReference?: string;
	plan?: SessionV3ModelDispatchPlan;
}

export interface SessionV3ToolWork {
	call: SessionV3ToolCall;
	target?: SessionV3ArtifactPin;
	mcp?: SessionV3MCPToolBinding;
	origin?: SessionV3LLMToolOrigin;
}

export interface SessionV3ServiceWork {
	serviceID: string;
	bindingVersion: string;
	input: SessionV3CanonicalValue;
	context?: SessionV3CanonicalValue;
}

export interface SessionV3ActivityWork {
	activityID: string;
	bindingVersion: string;
	input: SessionV3CanonicalValue;
	context?: SessionV3CanonicalValue;
}

export interface SessionV3CompletionHandle {
	workItemID?: SessionV3WorkItemID;
	frameID?: SessionV3ProgramFrameID;
	executionID?: SessionV3ExecutionID;
}

export interface SessionV3ChildCallWork {
	target: string;
	input: SessionV3CanonicalValue;
	context?: SessionV3CanonicalValue;
	completion: SessionV3CompletionHandle;
}

export interface SessionV3WaitWork {
	request: SessionV3WaitRequest;
}

export interface SessionV3TransformWork {
	input: SessionV3CanonicalValue;
	outputSchema?: SessionV3CanonicalValue;
}

export interface SessionV3ConditionWork {
	input: SessionV3CanonicalValue;
}

export interface SessionV3StateAssignment {
	path: string;
	value: SessionV3CanonicalValue;
}

export interface SessionV3StateUpdateWork {
	stateOwnerID: string;
	base: SessionV3CanonicalValue;
	schema?: SessionV3CanonicalValue;
	assignments?: SessionV3StateAssignment[];
	removePaths?: string[];
}

export interface SessionV3ForkWork {
	childFrames: SessionV3ProgramFrameID[];
}

export interface SessionV3JoinWork {
	childFrames: SessionV3ProgramFrameID[];
	policy: string;
	quorum?: number;
}

export interface SessionV3TargetResolverWork {
	targetSet: string;
	members: string[];
}

export interface SessionV3EmitDestination {
	channel?: string;
	event?: string;
}

export interface SessionV3EmitWork {
	destination: SessionV3EmitDestination;
	kind?: string;
	data: SessionV3CanonicalValue;
	correlation?: SessionV3CanonicalValue;
	deduplicationKey?: string;
}

export interface SessionV3CompensationWork {
	originalWorkItemID: SessionV3WorkItemID;
	effectID: string;
	input?: SessionV3CanonicalValue;
	compensationFrameID: SessionV3ProgramFrameID;
	completed: SessionV3CanonicalValue;
}

export interface SessionV3ReconciliationWork {
	originalWorkItemID: SessionV3WorkItemID;
	operation: SessionV3CanonicalValue;
}

export interface SessionV3WorkItemPayload {
	llm?: SessionV3LLMWork;
	tool?: SessionV3ToolWork;
	service?: SessionV3ServiceWork;
	activity?: SessionV3ActivityWork;
	childCall?: SessionV3ChildCallWork;
	transform?: SessionV3TransformWork;
	condition?: SessionV3ConditionWork;
	stateUpdate?: SessionV3StateUpdateWork;
	fork?: SessionV3ForkWork;
	join?: SessionV3JoinWork;
	targetResolver?: SessionV3TargetResolverWork;
	wait?: SessionV3WaitWork;
	emit?: SessionV3EmitWork;
	compensation?: SessionV3CompensationWork;
	reconciliation?: SessionV3ReconciliationWork;
}

export interface SessionV3EmitReceipt {
	id: string;
	destination: SessionV3EmitDestination;
	sequence?: number;
	deduplicationKey?: string;
	acceptedAt: SessionV3Timestamp;
}

export interface SessionV3AppOutput {
	serverID: MCPRuntimeServerID;
	resourceURI?: string;
}

export interface SessionV3TargetResolverOutput {
	targetSet: string;
	members: string[];
}

export interface SessionV3WorkItemOutput {
	llm?: SessionV3LLMOutput;
	tool?: SessionV3ToolOutput;
	value?: SessionV3CanonicalValue;
	emit?: SessionV3EmitReceipt;
	app?: SessionV3AppOutput;
	appInstanceID?: SessionV3AppInstanceID;
	targetResolver?: SessionV3TargetResolverOutput;
	receipt?: SessionV3ExternalReceipt;
}

export interface SessionV3ResourceClaim {
	resource: string;
	units: number;
	key?: string;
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
	deadline?: SessionV3Timestamp;
	effect: SessionV3EffectContract;
	effectState?: SessionV3EffectState;
	automatic: boolean;
	budget?: SessionV3ExecutionBudget;
	budgetScopeID?: string;
	usage: SessionV3ExecutionBudgetUsage;
	cleanup?: boolean;
	sagaID?: string;
	requested: boolean;
	claims?: SessionV3ResourceClaim[];
	ports?: SessionV3PortPlan[];
	portInputs?: SessionV3PortInput[];
	input: SessionV3WorkItemPayload;
	binding?: SessionV3SemanticBinding;
	output?: SessionV3WorkItemOutput;
	error?: SessionV3SanitizedError;
	llmStream?: SessionV3LLMStreamState;
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
	dispatchedAt?: SessionV3Timestamp;
	completedAt?: SessionV3Timestamp;
	waitID?: SessionV3WaitID;
}

export interface SessionV3Attempt {
	id: SessionV3AttemptID;
	workItemID: SessionV3WorkItemID;
	state: SessionV3AttemptState;
	number: number;
	idempotencyKey?: string;
	effectState?: SessionV3EffectState;
	startedAt: SessionV3Timestamp;
	deadline?: SessionV3Timestamp;
	finishedAt?: SessionV3Timestamp;
	receipt?: SessionV3ExternalReceipt;
	error?: SessionV3SanitizedError;
	llmStream?: SessionV3LLMStreamState;
}

export interface SessionV3WaitRequest {
	kind: SessionV3WaitKind;
	summary?: SessionV3CanonicalValue;
	inputSchema?: SessionV3CanonicalValue;
	allowedResolutions: SessionV3WaitResolution[];
	deadline?: SessionV3Timestamp;
	runtimeBound: boolean;
	correlation?: SessionV3CanonicalValue;
	correlationSchema?: SessionV3CanonicalValue;
	dataSchema?: SessionV3CanonicalValue;
	eventSource?: string;
	subscription?: string;
	subscriptionFrameID?: SessionV3ProgramFrameID;
	signal?: string;
	channel?: string;
	cursor?: number;
	consume?: boolean;
	request?: SessionV3CanonicalValue;
}

export interface SessionV3Wait {
	id: SessionV3WaitID;
	workItemID: SessionV3WorkItemID;
	status: SessionV3WaitStatus;
	request: SessionV3WaitRequest;
	resolution?: SessionV3WaitResolution;
	response?: SessionV3CanonicalValue;
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
	error?: SessionV3SanitizedError;
}

export interface SessionV3ProgramSnapshot {
	interpreterID: string;
	interpreterVersion: number;
	artifact?: SessionV3ArtifactPin;
	definitionDigest?: string;
	payload?: SessionV3CanonicalValue;
}

export interface SessionV3VersionedState {
	type: string;
	version: number;
	data?: SessionV3CanonicalValue;
}

export interface SessionV3ProgramFrame {
	id: SessionV3ProgramFrameID;
	parentFrameID?: SessionV3ProgramFrameID;
	lifetime?: SessionV3ExecutionChildLifetime;
	cleanup?: boolean;
	depth?: number;
	program: SessionV3ProgramSnapshot;
	state: SessionV3VersionedState;
	status: SessionV3ProgramFrameState;
	path?: string;
	cancellationRequested?: boolean;
	declarationPath?: string;
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
	deadline?: SessionV3Timestamp;
	budget?: SessionV3ExecutionBudget;
	usage: SessionV3ExecutionBudgetUsage;
	childFrameIDs?: SessionV3ProgramFrameID[];
	childExecutionIDs?: SessionV3ExecutionID[];
	workItemIDs?: SessionV3WorkItemID[];
	ports?: SessionV3PortPlan[];
	portInputs?: SessionV3PortInput[];
	portDelivery?: SessionV3FramePortDeliveryMode;
	output?: SessionV3CanonicalValue;
	receipt?: SessionV3ExternalReceipt;
	error?: SessionV3SanitizedError;
	handoffID?: string;
}

export interface SessionV3CleanupState {
	active: boolean;
	startedAt?: SessionV3Timestamp;
	deadline?: SessionV3Timestamp;
	stopping?: boolean;
	expired?: boolean;
	primary?: SessionV3SanitizedError;
}

export interface SessionV3ExecutionOutcome {
	kind: SessionV3ExecutionOutcomeKind;
	code?: string;
	message?: string;
	error?: SessionV3SanitizedError;
	completedAt: SessionV3Timestamp;
}

export interface SessionV3AppInstance {
	id: SessionV3AppInstanceID;
	executionID: SessionV3ExecutionID;
	originWorkItemID: SessionV3WorkItemID;
	originFrameID: SessionV3ProgramFrameID;
	serverID: MCPRuntimeServerID;
	resourceURI?: string;
	binding: SessionV3ToolBinding;
	createdAt: SessionV3Timestamp;
	views?: SessionV3AppViewID[];
	unavailableReason?: string;
}

export interface SessionV3EffectRecord {
	id: string;
	originalWorkItemID: SessionV3WorkItemID;
	originalFrameID: SessionV3ProgramFrameID;
	sagaID: string;
	confirmationOrder: number;
	dependencies?: SessionV3WorkItemID[];
	state: SessionV3CompensationState;
	compensationWorkItemID?: SessionV3WorkItemID;
	compensationFrameID?: SessionV3ProgramFrameID;
	receipt?: SessionV3ExternalReceipt;
	error?: SessionV3SanitizedError;
}

export interface SessionV3ResourceLease {
	workItemID?: SessionV3WorkItemID;
	frameID?: SessionV3ProgramFrameID;
	resource: string;
	units: number;
	key?: string;
	acquiredAt: SessionV3Timestamp;
}

export interface SessionV3ResourceRateWindow {
	resource: string;
	windowStarted: SessionV3Timestamp;
	unitsConsumed: number;
}

export interface SessionV3WorkflowResourceRate {
	units: number;
	per: string;
	burst?: number;
}

export interface SessionV3WorkflowResourceDefinition {
	name: string;
	concurrency?: number;
	keyed?: boolean;
	rate?: SessionV3WorkflowResourceRate;
}

export interface SessionV3ChannelMessage {
	id: string;
	sequence: number;
	channel: string;
	kind?: string;
	data: SessionV3CanonicalValue;
	correlation?: SessionV3CanonicalValue;
	deduplicationKey?: string;
	createdAt: SessionV3Timestamp;
	consumedBy?: SessionV3WaitID[];
	ownerWorkItemID?: SessionV3WorkItemID;
	ownerFrameID?: SessionV3ProgramFrameID;
	attemptID?: SessionV3AttemptID;
}

export interface SessionV3ChannelLog {
	name: string;
	nextSequence: number;
	maxMessages?: number;
	maxBytes?: number;
	bytes?: number;
	messages: SessionV3ChannelMessage[];
}

export interface SessionV3ExecutionSignal {
	id: string;
	name: string;
	source?: string;
	data: SessionV3CanonicalValue;
	correlation?: SessionV3CanonicalValue;
	createdAt: SessionV3Timestamp;
	consumedBy?: SessionV3WaitID[];
	ownerWorkItemID?: SessionV3WorkItemID;
	ownerFrameID?: SessionV3ProgramFrameID;
}

export interface SessionV3TriggerExecution {
	registrationID: SessionV3TriggerID;
	occurrenceID: SessionV3TriggerOccurrenceID;
	instanceKey?: string;
	occurredAt: SessionV3Timestamp;
}

export interface SessionV3Execution {
	id: SessionV3ExecutionID;
	sessionID: SessionV3SessionID;
	revision: SessionV3Revision;
	state: SessionV3ExecutionState;
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
	parentExecutionID?: SessionV3ExecutionID;
	rootExecutionID?: SessionV3ExecutionID;
	parentFrameID?: SessionV3ProgramFrameID;
	lifetime?: SessionV3ExecutionChildLifetime;
	owner?: string;
	cancelWithParent?: boolean;
	childBudget: SessionV3ExecutionBudget;
	childExecutionIDs?: SessionV3ExecutionID[];
	handoffID?: string;
	deadline?: SessionV3Timestamp;
	budget: SessionV3ExecutionBudget;
	usage: SessionV3ExecutionBudgetUsage;
	cleanup: SessionV3CleanupState;
	programFrames: SessionV3ProgramFrame[];
	workItems: SessionV3WorkItem[];
	attempts: SessionV3Attempt[];
	continuation: SessionV3ContinuationInput;
	apps?: SessionV3AppInstance[];
	effects?: SessionV3EffectRecord[];
	trigger?: SessionV3TriggerExecution;
	waits: SessionV3Wait[];
	signals?: SessionV3ExecutionSignal[];
	channels?: SessionV3ChannelLog[];
	resources?: SessionV3WorkflowResourceDefinition[];
	resourceLeases?: SessionV3ResourceLease[];
	resourceRates?: SessionV3ResourceRateWindow[];
	controls: SessionV3ExecutionControls;
	outcome?: SessionV3ExecutionOutcome;
	eventSequence: number;
}

export interface SessionV3ConversationParticipant {
	owner?: string;
	executionID?: SessionV3ExecutionID;
	frameID?: SessionV3ProgramFrameID;
	agent?: SessionV3ArtifactPin;
}

export interface SessionV3ConversationOwnershipState {
	conversationID: string;
	owner: SessionV3ConversationParticipant;
	previousOwner?: SessionV3ConversationParticipant;
	activeHandoffID?: string;
	restoreOnCompletion: boolean;
	updatedAt: SessionV3Timestamp;
	completedAt?: SessionV3Timestamp;
}

export interface SessionV3TriggerOccurrence {
	id: SessionV3TriggerOccurrenceID;
	source: string;
	sourceID: string;
	occurredAt: SessionV3Timestamp;
	acceptedAt: SessionV3Timestamp;
	data?: SessionV3CanonicalValue;
	correlation?: SessionV3CanonicalValue;
	input: SessionV3CanonicalValue;
	instanceKey?: string;
	state: SessionV3TriggerOccurrenceState;
	executionID?: SessionV3ExecutionID;
	queuePosition?: number;
	error?: SessionV3SanitizedError;
}

export interface SessionV3TriggerRegistration {
	id: SessionV3TriggerID;
	workflow: SessionV3ArtifactPin;
	program: SessionV3ProgramSnapshot;
	triggerName: string;
	kind: string;
	state: SessionV3TriggerRegistrationState;
	nextOccurrence?: SessionV3Timestamp;
	lastOccurrence?: SessionV3Timestamp;
	occurrences?: SessionV3TriggerOccurrence[];
	queue?: SessionV3TriggerOccurrenceID[];
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
}

export interface SessionV3CommandReceipt {
	commandID: SessionV3CommandID;
	accepted: boolean;
	duplicate?: boolean;
	sessionID?: SessionV3SessionID;
	executionID?: SessionV3ExecutionID;
	sessionRevision?: SessionV3Revision;
	executionRevision?: SessionV3Revision;
	activityIDs?: SessionV3ActivityID[];
	workItemIDs?: SessionV3WorkItemID[];
	waitIDs?: SessionV3WaitID[];
	appInstanceIDs?: SessionV3AppInstanceID[];
	message?: string;
}

export interface SessionV3CommandRecord {
	id: SessionV3CommandID;
	fingerprint: string;
	receipt: SessionV3CommandReceipt;
	recordedAt: SessionV3Timestamp;
}

export interface SessionV3Session {
	id: SessionV3SessionID;
	revision: SessionV3Revision;
	title?: string;
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
	defaults: SessionV3SessionDefaults;
	metadata?: SessionV3CanonicalValue;
	timeline: SessionV3Activity[];
	executions: SessionV3Execution[];
	conversationOwnership?: SessionV3ConversationOwnershipState[];
	triggers?: SessionV3TriggerRegistration[];
	eventSequence: number;
	commands?: SessionV3CommandRecord[];
}

export interface SessionV3ConversationProjection {
	schemaVersion: string;
	sessionID: SessionV3SessionID;
	sessionRevision: SessionV3Revision;
	title?: string;
	messages: SessionV3Activity[];
}

export interface SessionV3ActivityProjection {
	schemaVersion: string;
	sessionID: SessionV3SessionID;
	sessionRevision: SessionV3Revision;
	activities: SessionV3Activity[];
}

export interface SessionV3ModelOperationProjection {
	executionID: SessionV3ExecutionID;
	frameID: SessionV3ProgramFrameID;
	workItemID: SessionV3WorkItemID;
	state: SessionV3WorkItemState;
	startedAt?: SessionV3Timestamp;
	completedAt?: SessionV3Timestamp;
	stream?: SessionV3LLMStreamState;
	output?: SessionV3LLMOutput;
	error?: SessionV3SanitizedError;
}

export interface SessionV3ToolCallProjection {
	executionID: SessionV3ExecutionID;
	frameID: SessionV3ProgramFrameID;
	workItemID: SessionV3WorkItemID;
	state: SessionV3WorkItemState;
	call: SessionV3ToolCall;
	output?: SessionV3ToolOutput;
	effectState?: SessionV3EffectState;
	error?: SessionV3SanitizedError;
}

export interface SessionV3ToolAttemptProjection {
	executionID: SessionV3ExecutionID;
	attempt: SessionV3Attempt;
}

export interface SessionV3WaitProjection {
	executionID: SessionV3ExecutionID;
	wait: SessionV3Wait;
}

export interface SessionV3ExecutionUsageProjection {
	executionID: SessionV3ExecutionID;
	usage: SessionV3ExecutionBudgetUsage;
}

export interface SessionV3ProtocolOutputProjection {
	executionID: SessionV3ExecutionID;
	workItemID: SessionV3WorkItemID;
	outputs?: SessionV3CanonicalValue[];
}

export interface SessionV3DebuggerProjection {
	executionID: SessionV3ExecutionID;
	workItemID: SessionV3WorkItemID;
	details?: SessionV3CanonicalValue;
}

export interface SessionV3SessionRuntimeProjection {
	schemaVersion: string;
	sessionID: SessionV3SessionID;
	sessionRevision: SessionV3Revision;
	title?: string;
	activities: SessionV3Activity[];
	modelOperations: SessionV3ModelOperationProjection[];
	toolCalls: SessionV3ToolCallProjection[];
	attempts: SessionV3ToolAttemptProjection[];
	waits: SessionV3WaitProjection[];
	apps: SessionV3AppInstance[];
	usage: SessionV3ExecutionUsageProjection[];
	protocol: SessionV3ProtocolOutputProjection[];
	debugger: SessionV3DebuggerProjection[];
}

export interface SessionV3WorkflowStepOutcome {
	id: string;
	status: SessionV3WorkflowStepOutcomeStatus;
	output?: SessionV3CanonicalValue;
	target?: string;
	receipt?: SessionV3ExternalReceipt;
	error?: SessionV3SanitizedError;
	effectState?: SessionV3EffectState;
	declarationPath?: string;
}

export interface SessionV3WorkflowStepOutcomeProjection {
	executionID: SessionV3ExecutionID;
	frameID: SessionV3ProgramFrameID;
	outcomes: SessionV3WorkflowStepOutcome[];
}

export interface SessionV3WorkflowProjection {
	schemaVersion: string;
	sessionID: SessionV3SessionID;
	sessionRevision: SessionV3Revision;
	activities: SessionV3Activity[];
	executions: SessionV3Execution[];
	stepOutcomes: SessionV3WorkflowStepOutcomeProjection[];
}

export interface SessionV3SessionSnapshotProjection {
	schemaVersion: string;
	session: SessionV3Session;
	conversation: SessionV3ConversationProjection;
	activities: SessionV3ActivityProjection;
	runtime: SessionV3SessionRuntimeProjection;
	workflow: SessionV3WorkflowProjection;
}

export interface SessionV3RuntimeEvent {
	sessionID: SessionV3SessionID;
	executionID?: SessionV3ExecutionID;
	sequence: number;
	kind: SessionV3RuntimeEventKind;
	at: SessionV3Timestamp;
}

export interface SessionV3CreateSessionCommand {
	meta: SessionV3CommandMeta;
	sessionID?: SessionV3SessionID;
	title?: string;
	defaults: SessionV3SessionDefaults;
	metadata?: SessionV3CanonicalValue;
}

export interface SessionV3SubmitMessageCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	input: SessionV3MessageInput;
}

export interface SessionV3SetTriggerRegistrationStateCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	triggerID: SessionV3TriggerID;
	state: SessionV3TriggerRegistrationState;
}

export interface SessionV3AcceptTriggerEventCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	source: string;
	eventID: string;
	name: string;
	data: SessionV3CanonicalValue;
	correlation?: SessionV3CanonicalValue;
	occurredAt: SessionV3Timestamp;
}

export interface SessionV3SignalExecutionCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	signalID?: string;
	source?: string;
	name: string;
	correlation?: SessionV3CanonicalValue;
	data: SessionV3CanonicalValue;
}

export interface SessionV3ExecuteWorkItemsCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	workItemIDs: SessionV3WorkItemID[];
}

export interface SessionV3ContinueExecutionCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
}

export interface SessionV3CompleteConversationHandoffCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	handoffID: string;
}

export interface SessionV3PauseExecutionCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
}

export interface SessionV3ResumeExecutionCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
}

export interface SessionV3CancelExecutionCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	reason?: string;
}

export interface SessionV3HumanActor {
	id: string;
	roles?: string[];
}

export interface SessionV3ResolveWaitCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	waitID: SessionV3WaitID;
	resolution: SessionV3WaitResolution;
	response?: SessionV3CanonicalValue;
	actor?: SessionV3HumanActor;
}

export interface SessionV3RenameSessionCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	title: string;
}

export interface SessionV3UpdateSessionDefaultsCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	defaults: SessionV3SessionDefaults;
}

export interface SessionV3UserMessageSkillTemplatePreparationRequest {
	sessionID?: SessionV3SessionID;
	skill: SessionV3ArtifactSelection;
	arguments?: Record<string, string>;
}

export interface SessionV3UserMessageSkillTemplateResult {
	skill: SessionV3ArtifactPin;
	text: string;
}

export interface SessionV3InstructionSkillPreviewRequest {
	skill: SessionV3ArtifactSelection;
	arguments?: Record<string, string>;
}

export interface SessionV3InstructionSkillPreviewResult {
	skill: SessionV3ArtifactPin;
	text: string;
}

export interface SessionV3UpdateContinuationInputCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	expectedInputRevision?: SessionV3Revision;
	input: SessionV3MessageInput;
}

export interface SessionV3ExecuteToolCallsCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	workItemIDs?: SessionV3WorkItemID[];
	continue?: boolean;
}

export interface SessionV3RetryToolCallCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	workItemID: SessionV3WorkItemID;
}

export interface SessionV3SkipToolCallCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	workItemID: SessionV3WorkItemID;
}

export interface SessionV3CompleteToolCallAsErrorCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	workItemID: SessionV3WorkItemID;
	error: string;
}

export interface SessionV3SetAutomationHoldCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	tools: boolean;
	continuation: boolean;
	enabled: boolean;
	scope?: SessionV3AutomationHoldScope;
}

export interface SessionV3OpenAppViewCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	appInstanceID: SessionV3AppInstanceID;
	viewID: SessionV3AppViewID;
}

export interface SessionV3ExecuteAppToolCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	appInstanceID: SessionV3AppInstanceID;
	viewID: SessionV3AppViewID;
	toolName: string;
	arguments?: SessionV3CanonicalValue;
}

export interface SessionV3StageAppContextCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	appInstanceID: SessionV3AppInstanceID;
	viewID: SessionV3AppViewID;
	update: SessionV3AppContextUpdate;
}

export interface SessionV3AppResourceReadRequest {
	sessionID: SessionV3SessionID;
	executionID: SessionV3ExecutionID;
	appInstanceID: SessionV3AppInstanceID;
	viewID: SessionV3AppViewID;
	resourceURI?: string;
}

export interface SessionV3AppResourceReadResult {
	content: SessionV3CanonicalValue;
}

export interface SessionV3EditAndResendCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
	replaceActivityID: SessionV3ActivityID;
	executionID?: SessionV3ExecutionID;
	input: SessionV3MessageInput;
	carryForwardWorkItemIDs?: SessionV3WorkItemID[];
}

export interface SessionV3DeleteSessionCommand {
	meta: SessionV3CommandMeta;
	sessionID: SessionV3SessionID;
}

export interface SessionV3ListSessionsRequest {
	pageSize?: number;
	pageToken?: string;
}

export interface SessionV3SearchSessionsRequest {
	query: string;
	pageSize?: number;
	pageToken?: string;
}

export interface SessionV3ListExecutionsRequest {
	sessionID: SessionV3SessionID;
	activeOnly?: boolean;
	limit?: number;
}

export interface SessionV3SessionListItem {
	id: SessionV3SessionID;
	revision: SessionV3Revision;
	title?: string;
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
	executionCount: number;
	activeExecutionIDs?: SessionV3ExecutionID[];
}

export interface SessionV3ExecutionListItem {
	id: SessionV3ExecutionID;
	revision: SessionV3Revision;
	state: SessionV3ExecutionState;
	createdAt: SessionV3Timestamp;
	updatedAt: SessionV3Timestamp;
	outcome?: SessionV3ExecutionOutcome;
	waitCount: number;
}

export interface SessionV3SessionPage {
	items: SessionV3SessionListItem[];
	nextPageToken?: string;
}

/**
 * Workflow-owned extension facts from the canonical Session Store document.
 * BaseSession owns title, defaults, conversation, turns, and command records.
 */
export interface SessionV3WorkflowState {
	revision: SessionV3Revision;
	activities?: SessionV3Activity[];
	executions?: SessionV3Execution[];
	conversationOwnership?: SessionV3ConversationOwnershipState[];
	triggers?: SessionV3TriggerRegistration[];
	eventSequence: number;
	commands?: SessionV3CommandRecord[];
}

export interface SessionV3SemanticSessionExport {
	base: Session;
	workflow?: SessionV3WorkflowState;
}

export enum SessionV3SnapshotObservationKind {
	Snapshot = 'snapshot',
	Error = 'error',
}

export interface SessionV3SnapshotObservation {
	kind: SessionV3SnapshotObservationKind;
	snapshot?: SessionV3SessionSnapshotProjection;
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
	sessionID?: SessionV3SessionID;
	executionID?: SessionV3ExecutionID;
	event?: SessionV3RuntimeEvent;
	error?: unknown;
}

export type SessionV3SnapshotObserver = (observation: SessionV3SnapshotObservation) => void;

export type SessionV3ExecutionObserver = (observation: SessionV3ExecutionObservation) => void;
