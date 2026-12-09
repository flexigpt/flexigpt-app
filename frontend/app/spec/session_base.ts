import type { ArtifactRef } from '@/spec/artifact';
import type { Attachment, AttachmentHandle, AttachmentReference } from '@/spec/attachment';
import type {
	InferenceError,
	InferenceUsage,
	InputUnion,
	ModelParam,
	OutputUnion,
	ReasoningContent,
	RoleEnum,
	Status,
	ToolChoice,
	UIToolCall,
	UIToolOutput,
	URLCitation,
} from '@/spec/inference';
import type {
	CommandID,
	MessageID,
	ModelOperationID,
	SessionActivityOverrideMode,
	SessionArtifactReference,
	SessionArtifactSelection,
	SessionCollectionOverrideMode,
	SessionCommandMeta,
	SessionID,
	SessionOpaqueJSON,
	SessionRevision,
	ToolAttemptID,
	ToolCallID,
	ToolResultID,
	TurnID,
	WaitID,
} from '@/spec/session_base_core';
import type {
	MCPAppContextUpdate,
	MCPAppInstance,
	MCPServerOverride,
	UIMCPAppModelContextUpdate,
	UIMCPConversationContext,
	UIMCPProviderToolMapping,
} from '@/spec/session_base_mcp';
import type {
	SessionPreparedToolChoice,
	SessionToolCall,
	SessionToolCallProposal,
	SessionToolResult,
	SessionWait,
	SessionWaitResolution,
} from '@/spec/session_base_tool';
import type { UIToolSelection, UIToolSelectionIssue, UIToolStoreChoice } from '@/spec/tool';
import type { WorkspaceConversationSelection, WorkspaceConversationUsage } from '@/spec/workspace';

/**
 * Durable BaseSession aggregate contracts.
 */

export enum SessionMessageRole {
	System = 'system',
	Developer = 'developer',
	User = 'user',
	Assistant = 'assistant',
	Tool = 'tool',
}

/**
 * Generated counterpart: `basesession.TurnOwnerCategory`.
 * This is exported because transport projection validates it.
 */
export enum SessionTurnOwnerCategory {
	Normal = 'normal',
	External = 'external',
}

export enum SessionTurnExecutionMode {
	Agent = 'agent',
	SingleModel = 'singleModel',
}

export enum SessionTurnState {
	Queued = 'queued',
	Running = 'running',
	Waiting = 'waiting',
	Paused = 'paused',
	Cancelling = 'cancelling',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum SessionOperationState {
	Queued = 'queued',
	Preparing = 'preparing',
	Running = 'running',
	Completed = 'completed',
	Failed = 'failed',
	Interrupted = 'interrupted',
	Cancelled = 'cancelled',
}

export enum SessionAutomationHoldScope {
	OneBatch = 'oneBatch',
	Indefinite = 'indefinite',
}

export enum SessionTurnOutcomeKind {
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
}

export enum SessionConfigurationOwner {
	Platform = 'platform',
	Model = 'model',
	Agent = 'agent',
	Workspace = 'workspace',
	Session = 'session',
	Invocation = 'invocation',
	Run = 'run',
	User = 'user',
}

export enum SessionResolutionState {
	Included = 'included',
	Excluded = 'excluded',
	Unavailable = 'unavailable',
	Changed = 'changed',
	Blocked = 'blocked',
	Stale = 'stale',
}

export enum SessionDiagnosticSeverity {
	Info = 'info',
	Warning = 'warning',
	Error = 'error',
}

export enum SessionPreparationState {
	Pending = 'pending',
	Prepared = 'prepared',
	Failed = 'failed',
}

export enum SessionWorkspaceContextOutcome {
	Included = 'included',
	PartiallyIncluded = 'partiallyIncluded',
	NotIncluded = 'notIncluded',
	NotAllowed = 'notAllowed',
	Unavailable = 'unavailable',
}

export enum SessionMCPSelectionAvailability {
	Available = 'available',
	Unavailable = 'unavailable',
}

export enum SessionModelDefaultField {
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

export enum SessionPreparedContributionKind {
	Model = 'model',
	Agent = 'agent',
	Workspace = 'workspace',
	WorkspacePrompt = 'workspacePrompt',
	Text = 'text',
	Tool = 'tool',
	Skill = 'skill',
	MCP = 'mcp',
}

export interface SessionTurnOwner {
	category?: SessionTurnOwnerCategory;
	id?: string;
}

export interface SessionInteractionScope {
	id?: string;
	isolated?: boolean;
}

export interface SessionTurnExecutionPolicy {
	mode?: SessionTurnExecutionMode;
}

export interface SessionArtifactOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: SessionArtifactSelection;
}

interface SessionInstructionSelection {
	key?: string;
	artifact?: SessionArtifactSelection;
	text?: string;
	label?: string;
}

export interface SessionInstructionOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: SessionInstructionSelection;
}

interface SessionToolSelectionIntent {
	key?: string;
	artifact: SessionArtifactSelection;
	userArguments?: SessionOpaqueJSON;
	autoExecute?: boolean;
}

export interface SessionToolOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: SessionToolSelectionIntent;
}

export interface SessionActiveSkillOverride {
	key: string;
	mode: SessionActivityOverrideMode;
	value?: SessionArtifactSelection;
}

interface SessionModelReasoningOverride {
	type?: string;
	level?: string;
	tokens?: number;
	summaryStyle?: string;
	context?: string;
	mode?: string;
}

interface SessionModelCacheControlOverride {
	kind?: string;
	ttl?: string;
	key?: string;
}

interface SessionModelOutputJSONSchemaOverride {
	name?: string;
	description?: string;
	schema?: SessionOpaqueJSON;
	strict?: boolean;
}

interface SessionModelOutputFormatOverride {
	kind?: string;
	jsonSchema?: SessionModelOutputJSONSchemaOverride;
}

interface SessionModelOutputOverride {
	verbosity?: string;
	format?: SessionModelOutputFormatOverride;
}

export interface SessionModelDefaultsOverride {
	stream?: boolean;
	maxPromptTokens?: number;
	maxOutputTokens?: number;
	temperature?: number;
	systemPrompt?: string;
	timeoutMS?: number;
	reasoning?: SessionModelReasoningOverride;
	cacheControl?: SessionModelCacheControlOverride;
	output?: SessionModelOutputOverride;
	stopSequences?: string[];
	adapterParameters?: Record<string, SessionOpaqueJSON>;
	clear?: SessionModelDefaultField[];
}

interface SessionHistorySelection {
	all?: boolean;
	includePreviousUserTurns?: number;
}

export interface SessionWorkspaceSelectionIntent {
	workspace: SessionArtifactSelection;
	context?: SessionArtifactOverride[];
	skills?: SessionArtifactOverride[];
	mcp?: MCPServerOverride[];
}

export interface SessionConfiguration {
	agent?: SessionArtifactSelection;
	workspace?: SessionWorkspaceSelectionIntent;
	model?: SessionArtifactSelection;
	modelOverrides?: SessionModelDefaultsOverride;
	instructions?: SessionInstructionOverride[];
	tools?: SessionToolOverride[];
	skills?: SessionArtifactOverride[];
	activeSkills?: SessionActiveSkillOverride[];
	mcp?: MCPServerOverride[];
	history?: SessionHistorySelection;
	metadata?: SessionOpaqueJSON;
}

export interface SessionUserInput {
	text?: string;
	attachments?: AttachmentHandle[];
	attachmentReferences?: AttachmentReference[];
	appContext?: MCPAppContextUpdate[];
	metadata?: SessionOpaqueJSON;
}

export interface SessionContinuation {
	revision: SessionRevision;
	consumedRevision?: SessionRevision;
	messageID?: MessageID;
	messageCreatedAt?: string;
	text?: string;
	attachments?: AttachmentHandle[];
	attachmentReferences?: AttachmentReference[];
	appContext?: MCPAppContextUpdate[];
	defaults?: SessionConfiguration;
	metadata?: SessionOpaqueJSON;
	updatedAt?: string;
}

export interface UserMessageSkillTemplatePreparationRequest {
	sessionID: SessionID;
	skill: SessionArtifactSelection;
	arguments?: Record<string, string>;
}

export interface UserMessageSkillTemplateResult {
	skill: SessionArtifactReference;
	text: string;
}

export interface InstructionSkillPreviewRequest {
	skill: SessionArtifactSelection;
	arguments?: Record<string, string>;
}

export interface InstructionSkillPreviewResult {
	skill: SessionArtifactReference;
	text: string;
}

export interface SessionTurnLimits {
	maxModelOperations?: number;
	maxToolAttempts?: number;
}

interface SessionAutomationHold {
	enabled: boolean;
	scope?: SessionAutomationHoldScope;
	targetOperationID?: ModelOperationID;
	setByCommandID?: CommandID;
}

interface SessionAutomationControls {
	automaticTools: SessionAutomationHold;
	automaticContinuation: SessionAutomationHold;
	paused: boolean;
	cancellationRequested: boolean;
}

interface SessionSkillState {
	id?: string;
	generation: SessionRevision;
	establishedGeneration?: SessionRevision;
	enabled?: SessionArtifactReference[];
	active?: SessionArtifactReference[];
}

export interface SessionConversationBoundary {
	revision: SessionRevision;
	epoch: SessionRevision;
	messageID?: MessageID;
}

export interface SessionMessageProvenance {
	owner: SessionTurnOwner;
	turnID?: TurnID;
	operationID?: ModelOperationID;
	messageIDs?: MessageID[];
}

export interface SessionConversationMessage {
	inputOwner?: SessionTurnOwner;
	provenance?: SessionMessageProvenance;
	id: MessageID;
	createdAt: string;
	role: SessionMessageRole;
	status?: string;
	text?: string;
	attachments?: AttachmentHandle[];
	attachmentsHydrated?: boolean;
	protocolInputs?: SessionOpaqueJSON[];
	protocolOutputs?: SessionOpaqueJSON[];
	toolResults?: SessionToolResult[];
	appContext?: MCPAppContextUpdate[];
	injectedContext?: string[];
	modelOperationID?: ModelOperationID;
	error?: SessionOperationError;
	metadata?: SessionOpaqueJSON;
	runtimeMetadata?: SessionOpaqueJSON;
}

interface SessionConversation {
	revision: SessionRevision;
	epoch: SessionRevision;
	messages: SessionConversationMessage[];
}

interface SessionSkillResolutionState {
	enabled: boolean;
	active: boolean;
	sessionAvailable: boolean;
}

interface SessionWorkspaceContextResolution {
	outcome: SessionWorkspaceContextOutcome;
	diagnosticSummary?: string;
}

interface SessionMCPToolResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface SessionMCPResourceResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface SessionMCPResourceTemplateResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface SessionMCPPromptResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface SessionMCPResolutionDetails {
	instructionsIncluded: boolean;
	tools?: SessionMCPToolResolution[];
	resources?: SessionMCPResourceResolution[];
	resourceTemplates?: SessionMCPResourceTemplateResolution[];
	prompts?: SessionMCPPromptResolution[];
}

interface SessionResolvedArtifact {
	rootID: ArtifactRef['rootID'];
	artifactID: ArtifactRef['artifactID'];
	revision?: SessionRevision;
	digest?: string;
	displayName?: string;
	description?: string;
	sourceLocation?: string;
	sourceLocations?: string[];
}

export interface SessionResolutionItem {
	key: string;
	kind: string;
	owner: SessionConfigurationOwner;
	state: SessionResolutionState;
	selected?: SessionArtifactSelection;
	used?: SessionResolvedArtifact;
	reason?: string;
	skill?: SessionSkillResolutionState;
	workspaceContext?: SessionWorkspaceContextResolution;
	mcp?: SessionMCPResolutionDetails;
}

interface SessionResolutionDiagnostic {
	severity: SessionDiagnosticSeverity;
	code: string;
	message: string;
	key?: string;
}

interface SessionPreparedContributionOrder {
	kind: SessionPreparedContributionKind;
	key: string;
	owner: SessionConfigurationOwner;
}

export interface SessionOperationResolutionSummary {
	version: number;
	agent?: SessionResolutionItem;
	workspace?: SessionResolutionItem;
	model?: SessionResolutionItem;
	instructions?: SessionResolutionItem[];
	tools?: SessionResolutionItem[];
	skills?: SessionResolutionItem[];
	mcp?: SessionResolutionItem[];
	attachments?: SessionResolutionItem[];
	diagnostics?: SessionResolutionDiagnostic[];
	contributionOrder?: SessionPreparedContributionOrder[];
}

interface SessionOperationPreparationFailureDetails {
	code: string;
	message: string;
	resolution: SessionOperationResolutionSummary;
}

interface SessionOperationPreparation {
	state: SessionPreparationState;
	fingerprint?: string;
	preparedAt?: string;
	resolution: SessionOperationResolutionSummary;
	effectiveSkills?: SessionArtifactReference[];
	activeSkills?: SessionArtifactReference[];
	runtimeConfiguration?: SessionOpaqueJSON;
	providerInputs?: SessionOpaqueJSON[];
	currentProviderInputs?: SessionOpaqueJSON[];
	providerToolChoices?: SessionOpaqueJSON[];
	providerToolProposals?: SessionToolCallProposal[];
}

interface SessionOperationError {
	code: string;
	message: string;
}

export interface SessionCapturedInvocation {
	toolChoices?: SessionPreparedToolChoice[];
	contributionOrder?: SessionPreparedContributionOrder[];
	sourceDiagnostics?: SessionResolutionDiagnostic[];
}

export interface SessionModelOperation {
	id: ModelOperationID;
	state: SessionOperationState;
	startedAt?: string;
	finishedAt?: string;
	automatic?: boolean;
	defaults: SessionConfiguration;
	history?: SessionConversationMessage[];
	current: SessionConversationMessage;
	capturedInvocation?: SessionCapturedInvocation;
	continuationRevision?: SessionRevision;
	reusesConversationInput?: boolean;
	streamedText?: string;
	streamedThinking?: string;
	protocolOutputs?: SessionOpaqueJSON[];
	toolCallIDs?: ToolCallID[];
	error?: SessionOperationError;
	preparation: SessionOperationPreparation;
	usable: boolean;
	usage?: InferenceUsage;
	debugDetails?: SessionOpaqueJSON;
	debugDetailsError?: string;
	metadata?: SessionOpaqueJSON;
	runtimeMetadata?: SessionOpaqueJSON;
}

interface SessionDriverState {
	kind: string;
	version: number;
	data?: SessionOpaqueJSON;
}

interface SessionTurnUsage {
	modelOperations: number;
	toolAttempts: number;
}

interface SessionTurnOutcome {
	kind: SessionTurnOutcomeKind;
	code?: string;
	message?: string;
}

export interface SessionTurn {
	id: TurnID;
	sessionID: SessionID;
	parentTurnID: TurnID;
	rootTurnID: TurnID;
	owner: SessionTurnOwner;
	scope: SessionInteractionScope;
	policy: SessionTurnExecutionPolicy;
	transcript: SessionConversationMessage[];
	revision: SessionRevision;
	state: SessionTurnState;
	createdAt: string;
	updatedAt: string;
	driver: SessionDriverState;
	defaults: SessionConfiguration;
	skillState: SessionSkillState;
	controls: SessionAutomationControls;
	limits: SessionTurnLimits;
	usage: SessionTurnUsage;
	continuation: SessionContinuation;
	modelOperations?: SessionModelOperation[];
	toolCalls?: SessionToolCall[];
	waits?: SessionWait[];
	apps?: MCPAppInstance[];
	requestedToolCallIDs?: ToolCallID[];
	continuationRequested?: boolean;
	activeModelOperationID?: ModelOperationID;
	outcome?: SessionTurnOutcome;
	eventSequence: number;
}

/** @public */
export interface SessionCommandReceipt {
	commandID: CommandID;
	accepted: boolean;
	duplicate?: boolean;
	messageIDs?: MessageID[];
	conversationRevision?: SessionRevision;
	conversationEpoch?: SessionRevision;
	sessionID?: SessionID;
	turnID?: TurnID;
	sessionRevision?: SessionRevision;
	turnRevision?: SessionRevision;
	operationIDs?: ModelOperationID[];
	toolCallIDs?: ToolCallID[];
	waitIDs?: WaitID[];
	alreadyActiveToolCallIDs?: ToolCallID[];
	starterText?: string;
	message?: string;
	preparationFailure?: SessionOperationPreparationFailureDetails;
}

interface SessionCommandRecord {
	id: CommandID;
	fingerprint: string;
	receipt: SessionCommandReceipt;
	recordedAt: string;
}

export interface Session {
	id: SessionID;
	revision: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	defaults: SessionConfiguration;
	conversation: SessionConversation;
	turns: SessionTurn[];
	eventSequence: number;
	commands?: SessionCommandRecord[];
}

export interface SessionSnapshot {
	session: Session;
	turns: SessionTurn[];
	sequence: number;
}

/** @public */
export interface ConversationProjection {
	schemaVersion: string;
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	messages: SessionConversationMessage[];
	associatedTurnIDs?: TurnID[];
}

export interface SessionTurnSnapshot {
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	turn: SessionTurn;
}

export interface SessionListItem {
	id: SessionID;
	revision: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	turnCount: number;
	activeTurns?: TurnID[];
}

/** @public */
export interface TurnListItem {
	id: TurnID;
	sessionID: SessionID;
	revision: SessionRevision;
	state: SessionTurnState;
	createdAt: string;
	updatedAt: string;
	pendingWaitCount: number;
	outcome?: SessionTurnOutcome;
}

/** @public */
export interface CreateSessionCommand {
	meta: SessionCommandMeta;
	sessionID?: SessionID;
	title?: string;
	defaults?: SessionConfiguration;
}

/** @public */
export interface StartTurnCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID?: TurnID;
	input: SessionUserInput;
	defaults?: SessionConfiguration;
	limits?: SessionTurnLimits;
}

export interface UpdateSessionConfigurationCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	defaults: SessionConfiguration;
}

export interface RenameSessionCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	title: string;
}

/** @public */
export interface DeleteSessionCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
}

export interface UpdateContinuationInputCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	expectedInputRevision?: SessionRevision;
	input: SessionContinuation;
}

export interface ContinueTurnCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
}

export interface ExecuteCallsCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	callIDs?: ToolCallID[];
	continue: boolean;
}

export interface RetryCallCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	callID: ToolCallID;
}

export interface SkipCallCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	callID: ToolCallID;
}

export interface CompleteCallAsErrorCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	callID: ToolCallID;
	error: string;
}

export interface ResolveWaitCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	waitID: WaitID;
	resolution: SessionWaitResolution;
	input?: SessionOpaqueJSON;
}

export interface SetAutomationHoldCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	tools: boolean;
	continuation: boolean;
	enabled: boolean;
	scope?: SessionAutomationHoldScope;
}

export interface PauseTurnCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
}

export interface ResumeTurnCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
}

export interface CancelTurnCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	reason?: string;
}

/** @public */
export interface EditAndResendCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	replaceMessageID: MessageID;
	turnID?: TurnID;
	input: SessionUserInput;
	carryForwardToolResultIDs?: ToolResultID[];
	defaults?: SessionConfiguration;
	limits?: SessionTurnLimits;
}

export interface SessionPreparedConversationInput {
	sessionID: SessionID;
	owner: SessionTurnOwner;
	boundary: SessionConversationBoundary;
	resultBoundary: SessionConversationBoundary;
	current: SessionConversationMessage;
	defaults: SessionConfiguration;
	persistConfiguration: boolean;
	replaceMessageID?: MessageID;
	carryForwardToolResultIDs?: ToolResultID[];
}

export enum SessionRuntimeEventKind {
	ConversationInputAdmitted = 'conversationInputAdmitted',
	ConversationPublished = 'conversationPublished',
	SessionCreated = 'sessionCreated',
	SessionRenamed = 'sessionRenamed',
	SessionDeleted = 'sessionDeleted',
	SessionConfigurationChanged = 'sessionConfigurationChanged',
	TurnAccepted = 'turnAccepted',
	TurnStateChanged = 'turnStateChanged',
	ModelOperationQueued = 'modelOperationQueued',
	ModelOperationStarted = 'modelOperationStarted',
	ModelOutputAppended = 'modelOutputAppended',
	ModelOperationFinished = 'modelOperationFinished',
	ToolCallProposed = 'toolCallProposed',
	ToolEvaluationStarted = 'toolEvaluationStarted',
	ToolCallsExecutionRequested = 'toolCallsExecutionRequested',
	ToolCallRetried = 'toolCallRetried',
	ToolAttemptStarted = 'toolAttemptStarted',
	ToolResultRecorded = 'toolResultRecorded',
	ToolCallFailed = 'toolCallFailed',
	WaitRequested = 'waitRequested',
	WaitResolutionRequested = 'waitResolutionRequested',
	WaitResolved = 'waitResolved',
	WaitExpired = 'waitExpired',
	ContinuationUpdated = 'continuationUpdated',
	ContinuationConsumed = 'continuationConsumed',
	AutomationChanged = 'automationChanged',
	SkillSessionChanged = 'skillSessionChanged',
	TurnCompleted = 'turnCompleted',
	TurnFailed = 'turnFailed',
	TurnCancelled = 'turnCancelled',
	RecoveryApplied = 'recoveryApplied',
	ModelOperationPrepared = 'modelOperationPrepared',
	AppInstanceCreated = 'appInstanceCreated',
	AppViewOpened = 'appViewOpened',
	AppContextStaged = 'appContextStaged',
}

export interface SessionRuntimeEvent {
	sessionID: SessionID;
	turnID?: TurnID;
	sequence: number;
	turnSequence?: number;
	commandID?: CommandID;
	operationID?: ModelOperationID;
	toolCallID?: ToolCallID;
	toolAttemptID?: ToolAttemptID;
	waitID?: WaitID;
	kind: SessionRuntimeEventKind;
	at: string;
	data?: SessionOpaqueJSON;
}

/**
 * Session-derived frontend rendering projection.
 *
 * This is not the durable BaseSession aggregate.
 */
export interface UIConversationMessage {
	id: string;
	createdAt: string;
	role: RoleEnum;
	status: Status;

	modelParam?: ModelParam;
	modelRef?: ArtifactRef;
	inputs?: InputUnion[];
	outputs?: OutputUnion[];

	toolChoices?: ToolChoice[];
	toolSelections?: UIToolSelection[];
	mcpContext?: UIMCPConversationContext;
	mcpToolMappings?: UIMCPProviderToolMapping[];
	mcpAppContextUpdates?: UIMCPAppModelContextUpdate[];
	attachments?: Attachment[];
	attachmentHandles?: AttachmentHandle[];
	operationResolution?: SessionOperationResolutionSummary;
	appContextUpdates?: MCPAppContextUpdate[];
	enabledSkillRefs?: ArtifactRef[];
	activeSkillRefs?: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
	workspaceUsage?: WorkspaceConversationUsage;

	usage?: InferenceUsage;
	error?: InferenceError;
	meta?: Record<string, unknown>;
	debugDetails?: unknown;
	debugDetailsError?: string;

	uiContent: string;
	uiReasoningContents?: ReasoningContent[];
	uiToolCalls?: UIToolCall[];
	uiToolOutputs?: UIToolOutput[];
	uiToolChoices?: UIToolStoreChoice[];
	uiToolSelectionIssues?: UIToolSelectionIssue[];
	uiCitations?: URLCitation[];
}

export interface UIConversation {
	schemaVersion: string;
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	messages: UIConversationMessage[];
	meta?: Record<string, unknown>;
}

export interface UIRestorableConversationContext {
	modelRef?: ArtifactRef;
	modelParam?: ModelParam;
	toolChoices: UIToolStoreChoice[];
	toolSelectionIssues?: UIToolSelectionIssue[];
	mcpContext?: UIMCPConversationContext;
	mcpAppContextUpdates?: UIMCPAppModelContextUpdate[];
	webSearchChoices: UIToolStoreChoice[];
	enabledSkillRefs: ArtifactRef[];
	activeSkillRefs: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
}
