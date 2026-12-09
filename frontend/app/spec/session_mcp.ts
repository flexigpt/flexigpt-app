import type {
	MCPApprovalRule,
	MCPAuthStatus as MCPAuthStatusDTO,
	MCPCompleteArgumentRequestBody as MCPCompleteArgumentRequestBodyDTO,
	MCPCompletionResult as MCPCompletionResultDTO,
	MCPContent as MCPContentDTO,
	MCPDiscoveryPage as MCPDiscoveryPageDTO,
	MCPExecutionMode,
	MCPGetPromptResponseBody as MCPGetPromptResponseBodyDTO,
	MCPOAuthAuthorization as MCPOAuthAuthorizationDTO,
	MCPReadResourceResponseBody as MCPReadResourceResponseBodyDTO,
	MCPResourceRef,
	MCPRuntimePromptSelection,
	MCPRuntimeResourceTemplateSelection,
	MCPRuntimeServerID,
	MCPRuntimeToolSelection,
	MCPServerRuntimeDetails as MCPServerRuntimeDetailsDTO,
	MCPTimestamp,
	UIMCPAppVisibility,
} from '@/spec/mcp';
import type {
	AppInstanceID,
	AppViewID,
	OperationID,
	SessionArtifactSelection,
	SessionCollectionOverrideMode,
	SessionCommandMeta,
	SessionID,
	SessionOpaqueJSON,
	SessionRevision,
	ToolCallID,
	TurnID,
} from '@/spec/session_core';

/**
 * Durable Session-owned MCP selection.
 */
export enum MCPToolExposure {
	None = 'none',
	All = 'all',
	Selected = 'selected',
}

interface SessionMCPToolSelection {
	toolName: string;
	expectedDigest?: string;
	approvalRule?: string;
	executionMode?: string;
}

interface SessionMCPResourceSelection {
	uri: string;
	expectedDigest?: string;
}

interface SessionMCPResourceTemplateSelection {
	uriTemplate: string;
	expectedDigest?: string;
	arguments?: Record<string, string>;
}

interface SessionMCPPromptSelection {
	promptName: string;
	expectedDigest?: string;
	arguments?: Record<string, string>;
}

export interface MCPServerSelection {
	key?: string;
	server: SessionArtifactSelection;
	includeServerInstructions?: boolean;
	toolExposure: MCPToolExposure;
	selectedTools?: SessionMCPToolSelection[];
	resources?: SessionMCPResourceSelection[];
	resourceTemplates?: SessionMCPResourceTemplateSelection[];
	prompts?: SessionMCPPromptSelection[];
}

export interface MCPServerOverride {
	key: string;
	mode: SessionCollectionOverrideMode;
	value?: MCPServerSelection;
}

/**
 * Runtime MCP selection is process-local. Session command admission converts
 * it to durable `MCPServerOverride` records.
 */
interface UIMCPRuntimeServerSelection {
	server: MCPRuntimeServerID;
	snapshotDigest?: string;
	toolExposure: MCPToolExposure;
	selectedTools?: MCPRuntimeToolSelection[];
	includeServerInstructions?: boolean;
}

/**
 * Frontend conversation rendering context. This is not a durable Session
 * MCP selection DTO.
 */
export interface UIMCPConversationContext {
	servers: UIMCPRuntimeServerSelection[];
	resources?: MCPResourceRef[];
	resourceTemplates?: MCPRuntimeResourceTemplateSelection[];
	prompts?: MCPRuntimePromptSelection[];
}

interface MCPAppContextContent {
	type: string;
	text?: string;
	uri?: string;
	name?: string;
	description?: string;
	mimeType?: string;
	data?: number[];
	displayName?: string;
}

export interface MCPAppContextUpdate {
	appInstanceID: AppInstanceID;
	viewID: AppViewID;
	serverID: MCPRuntimeServerID;
	resourceURI?: string;
	content?: MCPAppContextContent[];
	structuredContent?: SessionOpaqueJSON;
	updatedAt: string;
	serverDisplayName?: string;
	appDisplayName?: string;
	contextLabel?: string;
	structuredContentLabel?: string;
}

export interface UIMCPAppModelContextUpdate {
	instanceID?: string;
	server: MCPRuntimeServerID;
	resourceUri?: string;
	viewID?: AppViewID;
	content?: MCPContentDTO[];
	structuredContent?: SessionOpaqueJSON;
	updatedAt?: MCPTimestamp;
	rawArguments?: SessionOpaqueJSON;
}

/**
 * Frontend-only provider mapping used by rendered conversation content.
 */
export interface UIMCPProviderToolMapping {
	server: MCPRuntimeServerID;
	providerToolName: string;
	choiceID: string;
	toolName: string;
	toolDigest: string;
	approvalRule?: MCPApprovalRule;
	executionMode?: MCPExecutionMode;
	appResourceUri?: string;
	visibility?: UIMCPAppVisibility[];
}

/**
 * Frontend-only MCP App render payload.
 */
export interface UIMCPToolAppRenderInfo {
	resourceUri?: string;
	mimeType?: string;
	content?: MCPContentDTO[];
	structuredContent?: SessionOpaqueJSON;
	isError?: boolean;
	allowAppInitiatedToolCalls?: boolean;
	requireApprovalForOpenLink?: boolean;
	requireApprovalForContextUpdates?: boolean;
}

export interface MCPAppInstance {
	id: AppInstanceID;
	sessionID: SessionID;
	turnID: TurnID;
	originOperationID: OperationID;
	originToolCallID: ToolCallID;
	serverID: MCPRuntimeServerID;
	resourceURI?: string;
	createdAt: string;
	views?: AppViewID[];
	unavailableReason?: string;
}

/*
+ * Frontend route identity for a Session-owned MCP App.
+ */
export interface UIMCPAppRenderTarget {
	sessionID: SessionID;
	turnID: TurnID;
	appInstanceID: AppInstanceID;
	serverID: MCPRuntimeServerID;
	resourceURI?: string;
	sessionRevision: SessionRevision;
	turnRevision: SessionRevision;
}

/**
 * Durable Base Session command for opening an MCP App view.
 *
 * Generated counterpart: basesession.OpenAppViewCommand.
 */
export interface MCPAppOpenViewCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	appInstanceID: AppInstanceID;
	viewID: AppViewID;
}

/**
 * Durable Base Session command for an MCP App initiated Tool call.
 *
 * Generated counterpart: basesession.ExecuteAppToolCommand.
 */
export interface MCPAppExecuteToolCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	appInstanceID: AppInstanceID;
	viewID: AppViewID;
	toolName: string;
	arguments?: SessionOpaqueJSON;
}

/**
 * Durable Base Session command for staging MCP App context.
 *
 * Generated counterpart: basesession.StageAppContextCommand.
 */
export interface MCPAppStageContextCommand {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	appInstanceID: AppInstanceID;
	viewID: AppViewID;
	update: MCPAppContextUpdate;
}

/**
 * Durable Base Session request for reading an MCP App resource.
 *
 * Generated counterpart: basesession.ReadAppResourceRequest.
 */
export interface MCPAppReadResourceRequest {
	sessionID: SessionID;
	turnID: TurnID;
	appInstanceID: AppInstanceID;
	viewID: AppViewID;
	resourceURI?: string;
}

/**
 * Generated counterpart: basesession.AppResourceReadResult.
 */
export interface MCPAppResourceReadResult {
	content: SessionOpaqueJSON;
}

/**
 * Temporary migration aliases. Move generic MCP imports to mcp.ts, then
 * replace frontend-only projection names with their UI-prefixed equivalents.
 */
export type MCPDiscoveryPage<T> = MCPDiscoveryPageDTO<T>;
export type MCPContent = MCPContentDTO;
export type MCPReadResourceResponseBody = MCPReadResourceResponseBodyDTO;
export type MCPGetPromptResponseBody = MCPGetPromptResponseBodyDTO;
export type MCPCompletionResult = MCPCompletionResultDTO;
export type MCPCompleteArgumentRequestBody = MCPCompleteArgumentRequestBodyDTO;
export type MCPAuthStatus = MCPAuthStatusDTO;
export type MCPOAuthAuthorization = MCPOAuthAuthorizationDTO;
export type MCPServerRuntimeDetails = MCPServerRuntimeDetailsDTO;

export type MCPToolSelection = MCPRuntimeToolSelection;
export type MCPResourceTemplateSelection = MCPRuntimeResourceTemplateSelection;
export type MCPPromptSelection = MCPRuntimePromptSelection;

export type MCPAppRenderTarget = UIMCPAppRenderTarget;
export type MCPAppModelContextUpdate = UIMCPAppModelContextUpdate;

export interface MCPAppResourceReadResult {
	content: SessionOpaqueJSON;
}
