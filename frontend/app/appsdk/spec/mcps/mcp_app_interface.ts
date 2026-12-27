import type { ArtifactRef, CapabilityTarget } from '@/appsdk/spec/artifacts/artifact';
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
	MCPServerRuntimeSnapshot,
	MCPServerView,
	MCPToolCapabilityPage,
} from '@/appsdk/spec/mcps/mcp';
import type { UIMCPRuntimeServerView } from '@/appsdk/spec/mcps/ui_mcp';
import type { ResolvedToolView } from '@/appsdk/spec/tools/tool';

/**
 * Configured MCP declarations available to Composer UI.
 */
export interface MCPComposerDeclarations {
	plugin: MCPPluginView;
	servers: MCPServerView[];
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
