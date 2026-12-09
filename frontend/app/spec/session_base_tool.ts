import type { ToolOutputItemUnion, ToolType } from '@/spec/inference';
import type {
	AppInstanceID,
	ModelOperationID,
	SessionArtifactReference,
	SessionArtifactSelection,
	SessionID,
	SessionOpaqueJSON,
	ToolAttemptID,
	ToolCallID,
	ToolResultID,
	TurnID,
	WaitID,
} from '@/spec/session_base_core';

/**
 * BaseSession Tool, direct-Tool, and Tool-owned wait contracts.
 *
 * These types do not own a Session aggregate. `session_base.ts` owns durable
 * Turn and Session state that contains these values.
 */

/** @public */
export type DirectToolInvocationID = string;

export enum SessionToolCallState {
	Proposed = 'proposed',
	Pending = 'pending',
	EvaluationQueued = 'evaluationQueued',
	Evaluating = 'evaluating',
	Ready = 'ready',
	ExecutionQueued = 'executionQueued',
	Waiting = 'waiting',
	Running = 'running',
	Resolved = 'resolved',
	Failed = 'failed',
	Blocked = 'blocked',
	Uncertain = 'uncertain',
	Cancelled = 'cancelled',
	Observed = 'observed',
}

export enum SessionToolAttemptState {
	Queued = 'queued',
	Running = 'running',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled',
	Uncertain = 'uncertain',
}

export enum SessionToolResultKind {
	Success = 'success',
	Error = 'error',
	Skipped = 'skipped',
	Uncertain = 'uncertain',
}

export enum SessionToolBindingKind {
	Go = 'go',
	MCP = 'mcp',
	Skill = 'skill',
	Provider = 'provider',
	Unresolved = 'unresolved',
}

export enum SessionToolCallSource {
	Model = 'model',
	User = 'user',
	App = 'app',
	Automation = 'automation',
}

export enum SessionWaitKind {
	Approval = 'approval',
	ManualToolExecution = 'manualToolExecution',
	UserInput = 'userInput',
	Configuration = 'configuration',
	Authentication = 'authentication',
	ContinuationReview = 'continuationReview',
	Recovery = 'recovery',
}

export enum SessionWaitStatus {
	Pending = 'pending',
	Resolving = 'resolving',
	Resolved = 'resolved',
	Expired = 'expired',
	Cancelled = 'cancelled',
	Invalid = 'invalid',
}

export enum SessionWaitResolution {
	ApproveOnce = 'approveOnce',
	ApproveAlways = 'approveAlways',
	DenyOnce = 'denyOnce',
	DenyAlways = 'denyAlways',
	Continue = 'continue',
	Cancel = 'cancel',
}

export interface UISessionToolCallOwner {
	sessionID: SessionID;
	turnID: TurnID;
}

export interface UISessionToolCallActions {
	canExecute: boolean;
	canRetry: boolean;
	canSkip: boolean;
	canUseError: boolean;
	reason?: string;
}

interface ToolBinding {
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
	type?: ToolType;
	kind: SessionToolResultKind;
	text?: string;
	structured?: SessionOpaqueJSON;
	contents?: ToolOutputItemUnion[];
	app?: SessionOpaqueJSON;
	error?: string;
	appInstanceID?: AppInstanceID;
	createdAt: string;
}

interface ToolAttempt {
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
	originOperationID: ModelOperationID;
	providerCallID?: string;
	name: string;
	choiceID?: string;
	displayName?: string;
	description?: string;
	type?: ToolType;
	arguments?: SessionOpaqueJSON;
	binding: ToolBinding;
	required: boolean;
	providerManaged?: boolean;
	automatic?: boolean;
	source?: SessionToolCallSource;
	appInstanceID?: AppInstanceID;
	state: SessionToolCallState;
	attempts?: ToolAttempt[];
	results?: SessionToolResult[];
	selectedResultID?: ToolResultID;
	waitID?: WaitID;
	lastFailure?: string;
	consumedByOperationID?: ModelOperationID;
}

export interface ToolCallProposal {
	id?: ToolCallID;
	providerCallID?: string;
	name: string;
	choiceID?: string;
	displayName?: string;
	description?: string;
	type?: ToolType;
	arguments?: SessionOpaqueJSON;
	binding: ToolBinding;
	required: boolean;
	providerManaged?: boolean;
	automatic?: boolean;
	source?: SessionToolCallSource;
	error?: string;
}

export interface PreparedToolChoice {
	choice: SessionOpaqueJSON;
	proposal: ToolCallProposal;
}

export interface TurnWait {
	id: WaitID;
	kind: SessionWaitKind;
	status: SessionWaitStatus;
	operationID?: ModelOperationID;
	toolCallID?: ToolCallID;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	allowedResolutions?: SessionWaitResolution[];
	createdAt: string;
	updatedAt: string;
	expiresAt?: string;
	error?: string;
}

export enum DirectToolOrigin {
	Model = 'model',
	User = 'user',
	App = 'app',
	Automation = 'automation',
}

export enum DirectToolTargetKind {
	Artifact = 'artifact',
	MCP = 'mcp',
}

export enum DirectToolState {
	Waiting = 'waiting',
	Completed = 'completed',
}

interface DirectToolTarget {
	kind: DirectToolTargetKind;
	artifact?: SessionArtifactSelection;
	mcpServer?: SessionArtifactSelection;
	mcpToolName?: string;
}

interface PreparedDirectTool {
	name: string;
	displayName?: string;
	description?: string;
	type?: ToolType;
	binding: ToolBinding;
}

export interface DirectToolInvocation {
	id: DirectToolInvocationID;
	origin: DirectToolOrigin;
	tool: PreparedDirectTool;
	arguments?: SessionOpaqueJSON;
}

export interface ToolExecutionResult {
	hasResult: boolean;
	kind: SessionToolResultKind;
	text?: string;
	contents?: ToolOutputItemUnion[];
	structured?: SessionOpaqueJSON;
	app?: SessionOpaqueJSON;
	error?: string;
	skillSessionActive?: SessionArtifactReference[];
	skillSessionActiveKnown?: boolean;
}

interface DirectToolWait {
	kind: SessionWaitKind;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	allowedResolutions?: SessionWaitResolution[];
	expiresAt?: string;
}

export interface DirectToolResponse {
	invocationID: DirectToolInvocationID;
	state: DirectToolState;
	result?: ToolExecutionResult;
	wait?: DirectToolWait;
}

export interface ExecuteDirectToolCommand {
	invocationID?: DirectToolInvocationID;
	origin?: DirectToolOrigin;
	target: DirectToolTarget;
	arguments?: SessionOpaqueJSON;
}

export interface ResolveDirectToolWaitCommand {
	invocationID: DirectToolInvocationID;
	resolution: SessionWaitResolution;
	input?: SessionOpaqueJSON;
}
