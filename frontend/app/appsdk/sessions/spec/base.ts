import type { JSONSchema } from '@/appsdk/app/lib/jsonschema';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { AttachmentHandle, AttachmentReference } from '@/appsdk/contexts/spec/attachment';

import type {
	CacheControlKind,
	CacheControlTTL,
	InferenceUsage,
	OutputFormatKind,
	OutputVerbosity,
	ReasoningLevel,
	ReasoningSummaryStyle,
	ReasoningType,
	ToolType,
} from '@/appsdk/models/spec/inference';
import type { ModelDefaultField } from '@/appsdk/models/spec/model';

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
	SessionOwner,
	SessionRevision,
	TurnID,
} from '@/appsdk/sessions/spec/base_core';
import type { MCPAppContextUpdate, MCPServerOverride, MCPServerSelection } from '@/appsdk/sessions/spec/base_mcp';
import type { PreparedToolChoice, SessionToolResult } from '@/appsdk/sessions/spec/base_tool';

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

enum SessionTurnExecutionMode {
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

/**
 * Safe public state of one recorded Model operation.
 *
 * This is distinct from a Turn state. A Turn can contain more than one
 * Model operation after retries or continuation.
 */
export enum SessionModelOperationState {
	Queued = 'queued',
	Preparing = 'preparing',
	Running = 'running',
	Completed = 'completed',
	Failed = 'failed',
	Interrupted = 'interrupted',
	Cancelled = 'cancelled',
}

export enum SessionModelOperationPreparationState {
	Pending = 'pending',
	Prepared = 'prepared',
	Failed = 'failed',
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

export enum UnifiedSessionReadState {
	Available = 'available',
	Initializing = 'initializing',
	Closing = 'closing',
	Deleted = 'deleted',
	Unavailable = 'unavailable',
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
	collectionPolicies?: SessionCollectionPolicies;
	history?: SessionHistorySelection;
	metadata?: SessionOpaqueJSON;
}

interface MessageSourceReference {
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

/** @public */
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

export interface ConversationBoundary {
	/**
	 * Exact backend-authored foreground conversation boundary.
	 *
	 * `messageID`, when present, is the canonical tail message used by
	 * publication validation. Clients must not infer it from displayed rows.
	 */
	revision: SessionRevision;
	epoch: SessionRevision;
	messageID?: MessageID;
}

interface MessageProvenance {
	owner: TurnOwner;
	turnID?: TurnID;
	operationID?: ModelOperationID;
	messageIDs?: MessageID[];
}

export interface OperationError {
	code: string;
	message: string;
}

/**
 * Display-safe provider and provider-model identity captured at preparation.
 * It deliberately excludes connection, credential, and runtime configuration.
 */
interface SessionModelRuntimeIdentity {
	providerName?: string;
	modelName?: string;
}

/**
 * Safe recorded subset of one accepted Tool choice.
 *
 * Arguments, capability targets, and Tool binding data are intentionally not
 * part of this historical presentation contract.
 */
interface SessionRecordedModelOperationToolChoice {
	name: string;
	choiceID?: string;
	displayName?: string;
	description?: string;
	type?: ToolType;
	required: boolean;
	providerManaged: boolean;
	automatic: boolean;
}

/**
 * Safe recorded facts for one durable Model operation.
 *
 * This is a domain projection. Consumer UI may map it to local presentation
 * fields, but the backend does not depend on UI-specific types.
 */
export interface SessionModelOperationFacts {
	operationID: ModelOperationID;
	state: SessionModelOperationState;
	startedAt?: string;
	finishedAt?: string;
	automatic: boolean;
	usable: boolean;
	error?: OperationError;
	runtimeModel?: SessionModelRuntimeIdentity;
	preparationState: SessionModelOperationPreparationState;
	resolution: OperationResolutionSummary;
	effectiveSkills?: SessionArtifactReference[];
	activeSkills?: SessionArtifactReference[];
	toolChoices?: SessionRecordedModelOperationToolChoice[];
	usage?: InferenceUsage;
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

export interface CapturedInvocation {
	toolChoices?: PreparedToolChoice[];
	contributionOrder?: PreparedContributionOrder[];
	sourceDiagnostics?: ResolutionDiagnostic[];
}

export interface TurnOutcome {
	kind: SessionTurnOutcomeKind;
	code?: string;
	message?: string;
}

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

export interface SessionListItem {
	id: SessionID;
	revision: SessionRevision;
	title?: string;
	owner?: SessionOwner;
	createdAt: string;
	updatedAt: string;
	turnCount: number;
	activeTurns?: TurnID[];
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

/**
 * RuntimeEventKind is the incremental public Session event contract.
 *
 * The event is not a Session snapshot. It contains only the changed public
 * presentation facts needed to update an already hydrated Session view.
 */
export enum SessionRuntimeEventKind {
	SessionCreated = 'sessionCreated',
	SessionChanged = 'sessionChanged',
	SessionDeleted = 'sessionDeleted',
	PendingInputChanged = 'pendingInputChanged',
	ConversationReplaced = 'conversationReplaced',
	ConversationMessageAdded = 'conversationMessageAdded',
	ExecutionChanged = 'executionChanged',
	WorkChanged = 'workChanged',
	WaitChanged = 'waitChanged',
	RecoveryApplied = 'recoveryApplied',
	ResponseTextDelta = 'responseTextDelta',
	ResponseThinkingDelta = 'responseThinkingDelta',
	ResponseCompleted = 'responseCompleted',
	ResponseChanged = 'responseChanged',
	ResponseAppsChanged = 'responseAppsChanged',
	ResponseAppToolResult = 'responseAppToolResult',
	ResyncRequired = 'resyncRequired',
}

/**
 * PendingUserInput is one saved next-turn input. It has normal user-input
 * meaning but has not yet been admitted as a conversation message or used for
 * model execution.
 *
 * It is intentionally not a generic application document or UI-state store.
 */
export interface PendingUserInput {
	commandID: CommandID;
	input: UserInput;
	updatedAt: string;
}

export interface SaveNextTurnInputCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	input: UserInput;
	clear?: boolean;
}
