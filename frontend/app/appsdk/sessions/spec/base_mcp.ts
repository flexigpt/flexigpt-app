import type { MCPApprovalRule, MCPExecutionMode, MCPRuntimeServerID } from '@/appsdk/mcps/spec/mcp';

import type {
	AppInstanceID,
	AppViewID,
	SessionArtifactSelection,
	SessionCollectionOverrideMode,
	SessionCommandMeta,
	SessionID,
	SessionOpaqueJSON,
	TurnID,
} from '@/appsdk/sessions/spec/base_core';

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
	approvalRule?: MCPApprovalRule;
	executionMode?: MCPExecutionMode;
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

export interface MCPAppContextContent {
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

/**
 * Durable Base Session command for opening an MCP App view.
 *
 * Generated counterpart: basesession.OpenAppViewCommand.
 */
/** @public */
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
/** @public */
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
/** @public */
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
/** @public */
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
/** @public */
export interface MCPAppResourceReadResult {
	content: SessionOpaqueJSON;
}
