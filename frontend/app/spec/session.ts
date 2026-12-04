import type { ArtifactRef } from '@/spec/artifact';
import type { Attachment, AttachmentContentBlockMode } from '@/spec/attachment';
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
	AppInstanceID,
	CommandID,
	OperationID,
	SessionActivityOverrideMode,
	SessionArtifactSelection,
	SessionAutomationHoldScope,
	SessionCollectionOverrideMode,
	SessionCommandMeta,
	SessionCommandReceipt,
	SessionID,
	SessionMessageRole,
	SessionOpaqueJSON,
	SessionOperationError,
	SessionOperationPreparation,
	SessionOperationResolutionSummary,
	SessionOperationState,
	SessionRevision,
	SessionRuntimeEvent,
	SessionToolAttemptState,
	SessionToolBindingKind,
	SessionToolCallSource,
	SessionToolCallState,
	SessionToolResultKind,
	SessionTurnOutcomeKind,
	SessionTurnState,
	SessionWait,
	SessionWaitResolution,
	ToolAttemptID,
	ToolCallID,
	ToolResultID,
	TurnID,
	WaitID,
} from '@/spec/session_base';
import type {
	MCPAppContextUpdate,
	MCPAppInstance,
	MCPAppModelContextUpdate,
	MCPConversationContext,
	MCPProviderToolMapping,
	MCPServerOverride,
} from '@/spec/session_mcp';
import type { ToolOutputUnion, ToolSelection, ToolSelectionIssue, ToolStoreChoice } from '@/spec/tool';
import type { WorkspaceConversationSelection, WorkspaceConversationUsage } from '@/spec/workspace';
import { AttachmentKind } from '@/spec/attachment';
import { SessionAttachmentReferenceKind } from '@/spec/session_base';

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
	autoExecute?: boolean;
	userArguments?: SessionOpaqueJSON;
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
	modelOverrides: SessionModelDefaultsOverride;
	instructions?: SessionInstructionOverride[];
	tools?: SessionToolOverride[];
	skills?: SessionArtifactOverride[];
	activeSkills?: SessionActiveSkillOverride[];
	mcp?: MCPServerOverride[];
	history: SessionHistorySelection;
	metadata?: SessionOpaqueJSON;
}

interface SessionLocalAttachmentReference {
	path?: string;
	originalPath?: string;
	name?: string;
	exists: boolean;
	isDirectory?: boolean;
	size?: number;
	originalSize?: number;
	modifiedAt?: string;
	originalModifiedAt?: string;
	mimeType?: string;
	width?: number;
	height?: number;
	format?: string;
}

interface SessionURLAttachmentReference {
	url: string;
	normalized?: string;
	original?: string;
}

interface SessionGenericAttachmentReference {
	handle: string;
	originalHandle?: string;
}

/**
 * AttachmentHandle is durable Session state. It identifies an immutable
 * captured representation in the Session Store and contains no local path,
 * URL, source reference, or fetched data.
 */
export interface SessionAttachmentHandle {
	attachmentID: string;
	snapshotID: string;
	label?: string;
	mode: AttachmentContentBlockMode;
	kind?: AttachmentKind;
	digest?: string;
}

/**
 * Attachment references are command-only source inputs. BaseSession captures
 * them to immutable handles before the command is checkpointed.
 */
export interface SessionAttachmentReference {
	handle?: SessionAttachmentHandle;
	kind: SessionAttachmentReferenceKind;
	label?: string;
	mode?: AttachmentContentBlockMode;
	availableModes?: AttachmentContentBlockMode[];
	file?: SessionLocalAttachmentReference;
	image?: SessionLocalAttachmentReference;
	url?: SessionURLAttachmentReference;
	generic?: SessionGenericAttachmentReference;
}

export interface SessionUserInput {
	text?: string;
	attachments?: SessionAttachmentHandle[];
	attachmentReferences?: SessionAttachmentReference[];
	appContext?: MCPAppContextUpdate[];
	metadata?: SessionOpaqueJSON;
}

export interface SessionContinuation {
	revision: SessionRevision;
	consumedRevision?: SessionRevision;
	messageID?: string;
	messageCreatedAt?: string;
	text?: string;
	attachments?: SessionAttachmentHandle[];
	attachmentReferences?: SessionAttachmentReference[];
	appContext?: MCPAppContextUpdate[];
	defaults?: SessionConfiguration;
	metadata?: SessionOpaqueJSON;
	updatedAt?: string;
}

export function sessionAttachmentReferenceFromAttachment(attachment: Attachment): SessionAttachmentReference {
	const common = {
		label: attachment.label || undefined,
		mode: attachment.mode,
		availableModes: attachment.availableContentBlockModes,
	};

	switch (attachment.kind) {
		case AttachmentKind.file: {
			if (!attachment.fileRef) {
				throw new Error('File attachment has no file reference.');
			}
			return {
				...common,
				kind: SessionAttachmentReferenceKind.File,
				file: {
					path: attachment.fileRef.path,
					originalPath: attachment.fileRef.origPath,
					name: attachment.fileRef.name,
					exists: attachment.fileRef.exists,
					isDirectory: attachment.fileRef.isDir,
					size: attachment.fileRef.size,
					originalSize: attachment.fileRef.origSize,
					modifiedAt: attachment.fileRef.modTime,
					originalModifiedAt: attachment.fileRef.origModTime,
				},
			};
		}

		case AttachmentKind.image: {
			if (!attachment.imageRef) {
				throw new Error('Image attachment has no image reference.');
			}
			return {
				...common,
				kind: SessionAttachmentReferenceKind.Image,
				image: {
					path: attachment.imageRef.path,
					originalPath: attachment.imageRef.origPath,
					name: attachment.imageRef.name,
					exists: attachment.imageRef.exists,
					isDirectory: attachment.imageRef.isDir,
					size: attachment.imageRef.size,
					originalSize: attachment.imageRef.origSize,
					modifiedAt: attachment.imageRef.modTime,
					originalModifiedAt: attachment.imageRef.origModTime,
					mimeType: attachment.imageRef.mimeType,
					width: attachment.imageRef.width,
					height: attachment.imageRef.height,
					format: attachment.imageRef.format,
				},
			};
		}

		case AttachmentKind.url: {
			if (!attachment.urlRef) {
				throw new Error('URL attachment has no URL reference.');
			}
			return {
				...common,
				kind: SessionAttachmentReferenceKind.URL,
				url: {
					url: attachment.urlRef.url,
					normalized: attachment.urlRef.normalized,
					original: attachment.urlRef.origNormalized,
				},
			};
		}

		case AttachmentKind.docIndex:
		case AttachmentKind.pr:
		case AttachmentKind.commit: {
			if (!attachment.genericRef) {
				throw new Error('Generic attachment has no generic reference.');
			}
			return {
				...common,
				kind: SessionAttachmentReferenceKind.Generic,
				generic: {
					handle: attachment.genericRef.handle,
					originalHandle: attachment.genericRef.origHandle,
				},
			};
		}

		default:
			throw new Error(`Unsupported Session attachment kind: ${String(attachment.kind)}`);
	}
}

export interface SessionUserMessageSkillTemplateCommand {
	sessionID?: SessionID;
	skill: SessionArtifactSelection;
	arguments?: Record<string, string>;
}

export interface SessionUserMessageSkillTemplateResult {
	skill: ArtifactRef;
	text: string;
}

export interface SessionInstructionSkillPreviewRequest {
	skill: SessionArtifactSelection;
	arguments?: Record<string, string>;
}

export interface SessionInstructionSkillPreviewResult {
	skill: ArtifactRef;
	text: string;
}

interface SessionTurnLimits {
	maxModelOperations?: number;
	maxToolAttempts?: number;
}

interface SessionToolBinding {
	kind: SessionToolBindingKind;
	data?: SessionOpaqueJSON;
}

export interface SessionToolResult {
	id: ToolResultID;
	attemptID?: ToolAttemptID;
	callID: ToolCallID;
	providerCallID?: string;
	name: string;
	choiceID?: string;
	type?: string;
	kind: SessionToolResultKind;
	text?: string;
	structured?: SessionOpaqueJSON;
	contents?: ToolOutputUnion[];
	app?: SessionOpaqueJSON;
	error?: string;
	appInstanceID?: AppInstanceID;
	createdAt: string;
}

interface SessionToolAttempt {
	id: ToolAttemptID;
	callID: ToolCallID;
	state: SessionToolAttemptState;
	automatic: boolean;
	startedAt?: string;
	finishedAt?: string;
	error?: string;
	uncertain?: boolean;
}

export interface SessionToolCall {
	id: ToolCallID;
	originOperationID: OperationID;
	providerCallID?: string;
	name: string;
	choiceID?: string;
	displayName?: string;
	description?: string;
	type?: string;
	arguments?: SessionOpaqueJSON;
	binding: SessionToolBinding;
	required: boolean;
	providerManaged?: boolean;
	automatic?: boolean;
	source?: SessionToolCallSource;
	appInstanceID?: AppInstanceID;
	state: SessionToolCallState;
	attempts?: SessionToolAttempt[];
	results?: SessionToolResult[];
	selectedResultID?: ToolResultID;
	waitID?: WaitID;
	lastFailure?: string;
	consumedByOperationID?: OperationID;
}

interface SessionAutomationHold {
	enabled: boolean;
	scope?: SessionAutomationHoldScope;
	targetOperationID?: OperationID;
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
	enabled?: ArtifactRef[];
	active?: ArtifactRef[];
}

export interface SessionConversationMessage {
	id: string;
	createdAt: string;
	role: SessionMessageRole;
	status?: string;
	text?: string;
	attachments?: SessionAttachmentHandle[];
	attachmentsHydrated?: boolean;
	protocolInputs?: SessionOpaqueJSON[];
	protocolOutputs?: SessionOpaqueJSON[];
	toolResults?: SessionToolResult[];
	appContext?: MCPAppContextUpdate[];
	injectedContext?: string[];
	modelOperationID?: OperationID;
	error?: SessionOperationError;
	metadata?: SessionOpaqueJSON;
	runtimeMetadata?: SessionOpaqueJSON;
}

interface SessionConversation {
	messages: SessionConversationMessage[];
}

export interface SessionModelOperation {
	id: OperationID;
	state: SessionOperationState;
	startedAt?: string;
	finishedAt?: string;
	automatic?: boolean;
	defaults: SessionConfiguration;
	history?: SessionConversationMessage[];
	current: SessionConversationMessage;
	continuationRevision?: SessionRevision;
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
	parentTurnID?: TurnID;
	rootTurnID?: TurnID;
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
	activeModelOperationID?: OperationID;
	outcome?: SessionTurnOutcome;
	eventSequence: number;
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

export interface SessionTurnListItem {
	id: TurnID;
	sessionID: SessionID;
	revision: SessionRevision;
	state: SessionTurnState;
	createdAt: string;
	updatedAt: string;
	pendingWaitCount: number;
	outcome?: SessionTurnOutcome;
}

/**
 * Flat snapshot-observer result. Event payloads are notification metadata;
 * consumers render only the authoritative snapshot.
 */
export enum SessionSnapshotObservationKind {
	Snapshot = 'snapshot',
	Deleted = 'deleted',
	Error = 'error',
}

export interface SessionSnapshotObservation {
	kind: SessionSnapshotObservationKind;
	snapshot?: SessionSnapshot;
	event?: SessionRuntimeEvent;
	error?: unknown;
}

export enum SessionTurnObservationKind {
	Snapshot = 'snapshot',
	Unavailable = 'unavailable',
	Deleted = 'deleted',
	Error = 'error',
}

export interface SessionTurnObservation {
	kind: SessionTurnObservationKind;
	snapshot?: SessionTurnSnapshot;
	sessionID?: SessionID;
	turnID?: TurnID;
	event?: SessionRuntimeEvent;
	error?: unknown;
}

export type SessionSnapshotObserver = (observation: SessionSnapshotObservation) => void;

export type SessionTurnObserver = (observation: SessionTurnObservation) => void;

export interface CreateSessionCommand {
	meta: SessionCommandMeta;
	sessionID?: SessionID;
	title?: string;
	defaults: SessionConfiguration;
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

export interface DeleteSessionCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
}

export interface StartTurnCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID?: TurnID;
	input: SessionUserInput;
	defaults?: SessionConfiguration;
	limits?: SessionTurnLimits;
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

export interface EditAndResendCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	replaceMessageID: string;
	turnID?: TurnID;
	input: SessionUserInput;
	carryForwardToolResultIDs?: ToolResultID[];
	defaults?: SessionConfiguration;
	limits?: SessionTurnLimits;
}

/**
 * Session-derived chat projection.
 *
 * This is a frontend rendering model derived from Session snapshots. It is
 * not a durable Conversation aggregate and it has no direct persistence API.
 */
export interface ConversationMessage {
	id: string;
	createdAt: string;
	role: RoleEnum;
	status: Status;

	modelParam?: ModelParam;
	modelRef?: ArtifactRef;
	inputs?: InputUnion[];
	outputs?: OutputUnion[];

	toolChoices?: ToolChoice[];
	toolSelections?: ToolSelection[];
	mcpContext?: MCPConversationContext;
	mcpToolMappings?: MCPProviderToolMapping[];
	mcpAppContextUpdates?: MCPAppModelContextUpdate[];
	attachments?: Attachment[];
	/**
	 * Immutable BaseSession attachment handles. These are display-only
	 * durable values and must never be converted back into picker attachments.
	 */
	attachmentHandles?: SessionAttachmentHandle[];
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

	// This is not a model/provider failure. It means the backend received
	// debugger output but could not safely serialize it for Session transport.
	debugDetailsError?: string;

	uiContent: string;
	uiReasoningContents?: ReasoningContent[];
	uiToolCalls?: UIToolCall[];
	uiToolOutputs?: UIToolOutput[];
	uiToolChoices?: ToolStoreChoice[];
	uiToolSelectionIssues?: ToolSelectionIssue[];
	uiCitations?: URLCitation[];
}

export interface Conversation {
	schemaVersion: string;
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	messages: ConversationMessage[];
	meta?: Record<string, unknown>;
}

export interface RestorableConversationContext {
	modelRef?: ArtifactRef;
	modelParam?: ModelParam;
	toolChoices: ToolStoreChoice[];
	toolSelectionIssues?: ToolSelectionIssue[];
	mcpContext?: MCPConversationContext;
	mcpAppContextUpdates?: MCPAppModelContextUpdate[];
	webSearchChoices: ToolStoreChoice[];
	enabledSkillRefs: ArtifactRef[];
	activeSkillRefs: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
}

export function emptySessionConfiguration(): SessionConfiguration {
	return {
		modelOverrides: {},
		history: {},
	};
}
