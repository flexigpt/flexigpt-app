import type { MCPContent, MCPRuntimeServerID } from '@/appsdk/mcps/mcp';
import type { Continuation, SessionAutomationHoldScope } from '@/appsdk/sessions/base';
import type {
	AppInstanceID,
	AppViewID,
	CommandID,
	SessionID,
	SessionOpaqueJSON,
	SessionRevision,
	ToolCallID,
	ToolResultID,
	WaitID,
} from '@/appsdk/sessions/base_core';
import type { MCPAppContextUpdate } from '@/appsdk/sessions/base_mcp';
import type { SessionWaitResolution } from '@/appsdk/sessions/base_tool';
import type { WorkflowExecutionID, WorkflowWorkItemID } from '@/appsdk/sessions/workflow';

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
