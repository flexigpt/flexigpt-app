import type {
	AppInstanceID,
	AppViewID,
	SessionArtifactSelection,
	SessionID,
	SessionOpaqueJSON,
	SessionRevision,
	TurnID,
} from '@/spec/session/base_core';
import type { MCPToolExposure } from '@/spec/session/base_mcp';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type {
	MCPApprovalRule,
	MCPAppVisibility,
	MCPAuthStatus,
	MCPContent,
	MCPExecutionMode,
	MCPOAuthAuthorization,
	MCPResourceRef,
	MCPRuntimePromptSelection,
	MCPRuntimeResourceTemplateSelection,
	MCPRuntimeServerID,
	MCPServerRuntimeSnapshot,
	MCPTimestamp,
} from '@/appsdk/mcps/mcp';

/**
 * Frontend runtime view. It is not a generated backend DTO.
 */
export interface UIMCPRuntimeServerView {
	ref: ArtifactRef;
	runtimeServerID: MCPRuntimeServerID;
	authorization?: MCPAuthStatus;
	pendingAuthorization?: MCPOAuthAuthorization;
	runtime: MCPServerRuntimeSnapshot;
}

export interface UIMCPAppModelContextUpdate {
	instanceID?: string;
	server: MCPRuntimeServerID;
	resourceUri?: string;
	viewID?: AppViewID;
	content?: MCPContent[];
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
	visibility?: MCPAppVisibility[];
}

/**
 * Frontend-only MCP App render payload.
 */
export interface UIMCPToolAppRenderInfo {
	resourceUri?: string;
	mimeType?: string;
	content?: MCPContent[];
	structuredContent?: SessionOpaqueJSON;
	isError?: boolean;
	allowAppInitiatedToolCalls?: boolean;
	requireApprovalForOpenLink?: boolean;
	requireApprovalForContextUpdates?: boolean;
}

/**
 * Frontend route identity for a Session-owned MCP App.
 */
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
 * Runtime MCP selection is process-local. Session command admission converts
 * it to durable `MCPServerOverride` records.
 */
export interface UIMCPRuntimeServerSelection {
	server: MCPRuntimeServerID;
	/** Durable Artifact identity captured when the user selected this server. */
	artifact?: SessionArtifactSelection;
	snapshotDigest?: string;
	toolExposure: MCPToolExposure;
	selectedTools?: UIMCPRuntimeToolSelection[];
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

/**
 * Frontend runtime selection hydrated from MCP discovery. This is distinct
 * from the durable SessionMCPToolSelection in session_mcp.ts.
 */
/** @public */
export interface UIMCPRuntimeToolSelection {
	server: MCPRuntimeServerID;
	toolName: string;
	providerToolName?: string;
	choiceID?: string;
	digest?: string;
	approvalRule?: MCPApprovalRule;
	executionMode?: MCPExecutionMode;
	appResourceUri?: string;
	visibility?: MCPAppVisibility[];
}
