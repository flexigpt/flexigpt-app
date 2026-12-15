import type { JSONSchema } from '@/lib/jsonschema_utils';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { AttachmentHandle, AttachmentReference } from '@/appsdk/contexts/attachment';
import type {
	CacheControlKind,
	CacheControlTTL,
	InferenceUsage,
	OutputFormatKind,
	OutputVerbosity,
	ReasoningLevel,
	ReasoningSummaryStyle,
	ReasoningType,
} from '@/appsdk/models/inference';
import type { ModelDefaultField } from '@/appsdk/models/model';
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
} from '@/appsdk/sessions/base_core';
import type {
	MCPAppContextUpdate,
	MCPAppInstance,
	MCPServerOverride,
	MCPServerSelection,
} from '@/appsdk/sessions/base_mcp';
import type {
	PreparedToolChoice,
	SessionToolCall,
	SessionToolResult,
	SessionWaitResolution,
	ToolCallProposal,
	TurnWait,
} from '@/appsdk/sessions/base_tool';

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

export interface TurnOwner {
	category?: SessionTurnOwnerCategory;
	id?: string;
}

export interface InteractionScope {
	id?: string;
	isolated?: boolean;
}

export interface TurnExecutionPolicy {
	mode?: SessionTurnExecutionMode;
}

export interface ArtifactOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: SessionArtifactSelection;
}

interface InstructionSelection {
	key?: string;
	artifact?: SessionArtifactSelection;
	text?: string;
	label?: string;
}

export interface InstructionOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: InstructionSelection;
}

interface ToolSelectionIntent {
	key?: string;
	artifact: SessionArtifactSelection;
	userArguments?: SessionOpaqueJSON;
	autoExecute?: boolean;
}

export interface ToolOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: ToolSelectionIntent;
}

export interface ActiveSkillOverride {
	key: string;
	mode: SessionActivityOverrideMode;
	value?: SessionArtifactSelection;
}

interface ModelReasoningOverride {
	type?: ReasoningType;
	level?: ReasoningLevel | '';
	tokens?: number;
	summaryStyle?: ReasoningSummaryStyle;
	context?: string;
	mode?: string;
}

interface ModelCacheControlOverride {
	kind?: CacheControlKind;
	ttl?: CacheControlTTL;
	key?: string;
}

export interface ModelOutputJSONSchemaOverride {
	name?: string;
	description?: string;
	schema?: JSONSchema;
	strict?: boolean;
}

interface ModelOutputFormatOverride {
	kind?: OutputFormatKind;
	jsonSchema?: ModelOutputJSONSchemaOverride;
}

interface ModelOutputOverride {
	verbosity?: OutputVerbosity;
	format?: ModelOutputFormatOverride;
}

export interface ModelDefaultsOverride {
	stream?: boolean;
	maxPromptTokens?: number;
	maxOutputTokens?: number;
	temperature?: number;
	systemPrompt?: string;
	timeoutMS?: number;
	reasoning?: ModelReasoningOverride;
	cacheControl?: ModelCacheControlOverride;
	output?: ModelOutputOverride;
	stopSequences?: string[];
	adapterParameters?: Record<string, SessionOpaqueJSON>;
	clear?: ModelDefaultField[];
}

export interface SessionHistorySelection {
	all?: boolean;
	includePreviousUserTurns?: number;
}

export interface WorkspaceSelectionIntent {
	workspace: SessionArtifactSelection;
	context?: ArtifactOverride[];
	skills?: ArtifactOverride[];
	mcp?: MCPServerOverride[];
}

export interface SessionConfiguration {
	agent?: SessionArtifactSelection;
	workspace?: WorkspaceSelectionIntent;
	model?: SessionArtifactSelection;
	modelOverrides?: ModelDefaultsOverride;
	instructions?: InstructionOverride[];
	tools?: ToolOverride[];
	skills?: ArtifactOverride[];
	activeSkills?: ActiveSkillOverride[];
	mcp?: MCPServerOverride[];
	history?: SessionHistorySelection;
	metadata?: SessionOpaqueJSON;
}

export interface MessageSourceReference {
	namespace: string;
	kind: string;
	reference: string;
}

export enum SessionInvocationDefaultField {
	Model = 'model',
	ModelOverrides = 'modelOverrides',
	Agent = 'agent',
	Workspace = 'workspace',
	WorkspaceOverrides = 'workspaceOverrides',
	SystemInstructions = 'systemInstructions',
	InstructionArtifacts = 'instructionArtifacts',
	Metadata = 'metadata',
	History = 'history',
	ToolSelections = 'toolSelections',
	Skills = 'skills',
	ActiveSkills = 'activeSkills',
	MCP = 'mcp',
}

export interface SessionInstruction {
	id: string;
	label?: string;
	content: string;
	owner?: SessionConfigurationOwner;
	sourceKey?: string;
}

export interface SessionToolSelection {
	artifact: SessionArtifactSelection;
	userArguments?: SessionOpaqueJSON;
	autoExecute?: boolean;
}

export interface SessionCollectionPolicy {
	mode?: SessionCollectionOverrideMode;
	removed?: string[];
}

export interface SessionCollectionPolicies {
	systemInstructions?: SessionCollectionPolicy;
	instructionArtifacts?: SessionCollectionPolicy;
	toolSelections?: SessionCollectionPolicy;
	skills?: SessionCollectionPolicy;
	activeSkills?: SessionCollectionPolicy;
	mcp?: SessionCollectionPolicy;
}

export interface WorkspaceSelectionOverrides {
	context?: ArtifactOverride[];
	skills?: ArtifactOverride[];
	mcp?: MCPServerOverride[];
}

export interface SessionInvocationDefaults {
	model?: SessionArtifactSelection;
	modelOverrides?: ModelDefaultsOverride;
	agent?: SessionArtifactSelection;
	workspace?: SessionArtifactSelection;
	workspaceOverrides?: WorkspaceSelectionOverrides;
	systemInstructions?: SessionInstruction[];
	instructionArtifacts?: SessionArtifactSelection[];
	metadata?: SessionOpaqueJSON;
	history?: SessionHistorySelection;
	toolSelections?: SessionToolSelection[];
	skills?: SessionArtifactSelection[];
	activeSkills?: SessionArtifactSelection[];
	mcp?: MCPServerSelection[];
	collectionPolicies?: SessionCollectionPolicies;
}

export interface SessionInvocationDefaultsOverride {
	model?: SessionArtifactSelection;
	modelOverrides?: ModelDefaultsOverride;
	agent?: SessionArtifactSelection;
	workspace?: SessionArtifactSelection;
	workspaceOverrides?: WorkspaceSelectionOverrides;
	systemInstructions?: SessionInstruction[];
	instructionArtifacts?: SessionArtifactSelection[];
	metadata?: SessionOpaqueJSON;
	history?: SessionHistorySelection;
	toolSelections?: SessionToolSelection[];
	skills?: SessionArtifactSelection[];
	activeSkills?: SessionArtifactSelection[];
	mcp?: MCPServerSelection[];
	collectionPolicies?: SessionCollectionPolicies;
	clear?: SessionInvocationDefaultField[];
}

export interface UserInput {
	text?: string;
	attachments?: AttachmentHandle[];
	attachmentReferences?: AttachmentReference[];
	appContext?: MCPAppContextUpdate[];
	source?: MessageSourceReference;
	metadata?: SessionOpaqueJSON;
}

export interface Continuation {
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

export interface TurnLimits {
	maxModelOperations?: number;
	maxToolAttempts?: number;
}

interface AutomationHold {
	enabled: boolean;
	scope?: SessionAutomationHoldScope;
	targetOperationID?: ModelOperationID;
	setByCommandID?: CommandID;
}

interface AutomationControls {
	automaticTools: AutomationHold;
	automaticContinuation: AutomationHold;
	paused: boolean;
	cancellationRequested: boolean;
}

interface SkillSessionState {
	id?: string;
	generation: SessionRevision;
	establishedGeneration?: SessionRevision;
	enabled?: SessionArtifactReference[];
	active?: SessionArtifactReference[];
}

export interface ConversationBoundary {
	revision: SessionRevision;
	epoch: SessionRevision;
	messageID?: MessageID;
}

export interface MessageProvenance {
	owner: TurnOwner;
	turnID?: TurnID;
	operationID?: ModelOperationID;
	messageIDs?: MessageID[];
}

export interface ConversationMessage {
	inputOwner?: TurnOwner;
	provenance?: MessageProvenance;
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
	source?: MessageSourceReference;
	error?: OperationError;
	metadata?: SessionOpaqueJSON;
	runtimeMetadata?: SessionOpaqueJSON;
}

interface Conversation {
	revision: SessionRevision;
	epoch: SessionRevision;
	messages: ConversationMessage[];
}

interface SkillResolutionState {
	enabled: boolean;
	active: boolean;
	sessionAvailable: boolean;
}

interface WorkspaceContextResolution {
	outcome: SessionWorkspaceContextOutcome;
	diagnosticSummary?: string;
}

interface MCPToolResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface MCPResourceResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface MCPResourceTemplateResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface MCPPromptResolution {
	displayName: string;
	description?: string;
	availability: SessionMCPSelectionAvailability;
}

interface MCPResolutionDetails {
	instructionsIncluded: boolean;
	tools?: MCPToolResolution[];
	resources?: MCPResourceResolution[];
	resourceTemplates?: MCPResourceTemplateResolution[];
	prompts?: MCPPromptResolution[];
}

interface ResolvedArtifact {
	rootID: ArtifactRef['rootID'];
	artifactID: ArtifactRef['artifactID'];
	revision?: SessionRevision;
	digest?: string;
	displayName?: string;
	description?: string;
	sourceLocation?: string;
	sourceLocations?: string[];
}

export interface ResolutionItem {
	key: string;
	kind: string;
	owner: SessionConfigurationOwner;
	state: SessionResolutionState;
	selected?: SessionArtifactSelection;
	used?: ResolvedArtifact;
	reason?: string;
	skill?: SkillResolutionState;
	workspaceContext?: WorkspaceContextResolution;
	mcp?: MCPResolutionDetails;
}

interface ResolutionDiagnostic {
	severity: SessionDiagnosticSeverity;
	code: string;
	message: string;
	key?: string;
}

interface PreparedContributionOrder {
	kind: SessionPreparedContributionKind;
	key: string;
	owner: SessionConfigurationOwner;
}

export interface OperationResolutionSummary {
	version: number;
	agent?: ResolutionItem;
	workspace?: ResolutionItem;
	model?: ResolutionItem;
	instructions?: ResolutionItem[];
	tools?: ResolutionItem[];
	skills?: ResolutionItem[];
	mcp?: ResolutionItem[];
	attachments?: ResolutionItem[];
	diagnostics?: ResolutionDiagnostic[];
	contributionOrder?: PreparedContributionOrder[];
}

interface OperationPreparationFailureDetails {
	code: string;
	message: string;
	resolution: OperationResolutionSummary;
}

interface OperationPreparation {
	state: SessionPreparationState;
	fingerprint?: string;
	preparedAt?: string;
	resolution: OperationResolutionSummary;
	effectiveSkills?: SessionArtifactReference[];
	activeSkills?: SessionArtifactReference[];
	runtimeConfiguration?: SessionOpaqueJSON;
	providerInputs?: SessionOpaqueJSON[];
	currentProviderInputs?: SessionOpaqueJSON[];
	providerToolChoices?: SessionOpaqueJSON[];
	providerToolProposals?: ToolCallProposal[];
}

interface OperationError {
	code: string;
	message: string;
}

export interface CapturedInvocation {
	toolChoices?: PreparedToolChoice[];
	contributionOrder?: PreparedContributionOrder[];
	sourceDiagnostics?: ResolutionDiagnostic[];
}

export interface ModelOperation {
	id: ModelOperationID;
	state: SessionOperationState;
	startedAt?: string;
	finishedAt?: string;
	automatic?: boolean;
	defaults: SessionConfiguration;
	history?: ConversationMessage[];
	current: ConversationMessage;
	capturedInvocation?: CapturedInvocation;
	continuationRevision?: SessionRevision;
	reusesConversationInput?: boolean;
	streamedText?: string;
	streamedThinking?: string;
	protocolOutputs?: SessionOpaqueJSON[];
	toolCallIDs?: ToolCallID[];
	error?: OperationError;
	preparation: OperationPreparation;
	usable: boolean;
	usage?: InferenceUsage;
	debugDetails?: SessionOpaqueJSON;
	debugDetailsError?: string;
	metadata?: SessionOpaqueJSON;
	runtimeMetadata?: SessionOpaqueJSON;
}

interface DriverState {
	kind: string;
	version: number;
	data?: SessionOpaqueJSON;
}

interface TurnUsage {
	modelOperations: number;
	toolAttempts: number;
}

interface TurnOutcome {
	kind: SessionTurnOutcomeKind;
	code?: string;
	message?: string;
}

export interface Turn {
	id: TurnID;
	sessionID: SessionID;
	parentTurnID: TurnID;
	rootTurnID: TurnID;
	owner: TurnOwner;
	scope: InteractionScope;
	policy: TurnExecutionPolicy;
	transcript: ConversationMessage[];
	revision: SessionRevision;
	state: SessionTurnState;
	createdAt: string;
	updatedAt: string;
	driver: DriverState;
	defaults: SessionConfiguration;
	skillState: SkillSessionState;
	controls: AutomationControls;
	limits: TurnLimits;
	usage: TurnUsage;
	continuation: Continuation;
	modelOperations?: ModelOperation[];
	toolCalls?: SessionToolCall[];
	waits?: TurnWait[];
	apps?: MCPAppInstance[];
	requestedToolCallIDs?: ToolCallID[];
	continuationRequested?: boolean;
	activeModelOperationID?: ModelOperationID;
	outcome?: TurnOutcome;
	eventSequence: number;
}

/** @public */
export interface SessionCommandReceipt {
	commandID: CommandID;
	accepted: boolean;
	duplicate?: boolean;
	committed: boolean;
	derivedIndexPending?: boolean;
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
	preparationFailure?: OperationPreparationFailureDetails;
}

interface SessionCommandRecord {
	id: CommandID;
	fingerprint: string;
	receipt: SessionCommandReceipt;
	recordedAt: string;
}

export interface SessionInitializationIntent {
	commandID: CommandID;
	kind: string;
	payload: SessionOpaqueJSON;
}

export interface Session {
	id: SessionID;
	revision: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	defaults: SessionConfiguration;
	conversation: Conversation;
	turns: Turn[];
	eventSequence: number;
	commands?: SessionCommandRecord[];
	initialization?: SessionInitializationIntent;
}

export interface SessionSnapshot {
	session: Session;
	turns: Turn[];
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
	messages: ConversationMessage[];
	associatedTurnIDs?: TurnID[];
}

export interface TurnSnapshot {
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	turn: Turn;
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
	outcome?: TurnOutcome;
}

/** @public */
export interface CreateSessionCommand {
	meta: SessionCommandMeta;
	sessionID?: SessionID;
	title?: string;
	defaults?: SessionConfiguration;
	initialization?: SessionInitializationIntent;
}

/** @public */
export interface StartTurnCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID?: TurnID;
	input: UserInput;
	defaults?: SessionConfiguration;
	limits?: TurnLimits;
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
	input: Continuation;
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
	input: UserInput;
	carryForwardToolResultIDs?: ToolResultID[];
	defaults?: SessionConfiguration;
	limits?: TurnLimits;
}

export interface PreparedConversationInput {
	sessionID: SessionID;
	owner: TurnOwner;
	boundary: ConversationBoundary;
	resultBoundary: ConversationBoundary;
	current: ConversationMessage;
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
