import type { ArtifactRef, CapabilityTarget, PortableSource } from '@/appsdk/artifacts/spec/artifact';

import type {
	MCPCompleteArgumentRequestBody,
	MCPCompletionResult,
	MCPGetPromptResponseBody,
	MCPPluginView,
	MCPPromptPage,
	MCPReadResourceResponseBody,
	MCPResourcePage,
	MCPResourceTemplatePage,
	MCPRuntimeServerID,
	MCPServerDocument,
	MCPServerRuntimeSnapshot,
	MCPServerView,
	MCPToolCapabilityPage,
} from '@/appsdk/mcps/spec/mcp';
import type { UIMCPRuntimeServerView } from '@/appsdk/mcps/spec/ui_mcp';

import type { ResolvedToolView } from '@/appsdk/tools/spec/tool';

/**
 * Configured MCP declarations available to Composer UI.
 */
export interface MCPComposerDeclarations {
	plugin: MCPPluginView;
	servers: MCPServerView[];
}

export interface MCPComposerServerMatch {
	plugin: MCPPluginView;
	server: MCPServerView;
}

/**
 * Provides configured MCP servers, discovery, connection state, and
 * application-level MCP resource access.
 */
export interface IMCPAppAPI {
	/**
	 * Loads configured MCP declarations used by Composer.
	 */
	listComposerMCPDeclarations(force?: boolean): Promise<MCPComposerDeclarations[]>;

	/**
	 * Reads one runtime server view.
	 */
	getMCPServerForRuntimeServer(server: MCPRuntimeServerID): Promise<UIMCPRuntimeServerView>;

	/**
	 * Reads multiple runtime server views.
	 */
	getMCPServersForRuntimeServers(servers: MCPRuntimeServerID[]): Promise<UIMCPRuntimeServerView[]>;

	/**
	 * Resolves configured MCP Artifact references into runtime server IDs.
	 */
	resolveMCPRuntimeServerIDs(artifacts: ArtifactRef[]): Promise<Map<string, MCPRuntimeServerID>>;

	/**
	 * Finds a Composer-visible server by runtime server ID.
	 */
	findComposerServerByRuntimeID(server: MCPRuntimeServerID): Promise<MCPServerView | undefined>;

	/**
	 * Finds one Composer-visible MCP server by durable Artifact identity.
	 *
	 * This returns only application-visible declaration data. It does not
	 * expose credentials, management commands, or installation mutation.
	 */
	findComposerServerByArtifact(artifact: ArtifactRef): Promise<MCPComposerServerMatch | undefined>;

	/**
	 * Reads the safe portable MCP declaration used by read-only app views.
	 * Secret values and OAuth tokens are not part of this result.
	 */
	readMCPServerSource(server: ArtifactRef): Promise<PortableSource<MCPServerDocument>>;

	connectMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot>;

	disconnectMCPServer(server: MCPRuntimeServerID): Promise<void>;

	refreshMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot>;

	cancelMCPServerAuthorization(server: MCPRuntimeServerID): Promise<boolean>;

	listMCPServerTools(server: MCPRuntimeServerID, pageSize: number, pageToken?: string): Promise<MCPToolCapabilityPage>;

	listMCPServerResources(server: MCPRuntimeServerID, pageSize: number, pageToken?: string): Promise<MCPResourcePage>;

	listMCPServerResourceTemplates(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPResourceTemplatePage>;

	listMCPServerPrompts(server: MCPRuntimeServerID, pageSize: number, pageToken?: string): Promise<MCPPromptPage>;

	readMCPResource(server: MCPRuntimeServerID, uri: string): Promise<MCPReadResourceResponseBody>;

	getMCPPrompt(
		server: MCPRuntimeServerID,
		promptName: string,
		promptArguments: Record<string, string>
	): Promise<MCPGetPromptResponseBody>;

	completeMCPArgument(
		server: MCPRuntimeServerID,
		request: MCPCompleteArgumentRequestBody
	): Promise<MCPCompletionResult>;

	/**
	 * Resolves a Tool target when an MCP-facing application feature needs
	 * Tool metadata.
	 */
	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView>;
}
