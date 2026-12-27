import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { MCPPluginView, MCPServerSetupView, MCPServerView } from '@/appsdk/spec/mcps/mcp';

/**
 * Provides data-loading operations for MCP management pages.
 */
export interface IMCPManagementPageAPI {
	/**
	 * Loads all effective servers for one management Plugin.
	 */
	loadPluginServers(plugin: MCPPluginView): Promise<MCPServerView[]>;

	/**
	 * Loads one server with the Plugin context needed by management UI.
	 */
	loadServer(server: ArtifactRef, plugin: ArtifactRef): Promise<MCPServerView>;

	/**
	 * Loads editable setup inputs and configured-secret status.
	 */
	loadServerSetup(server: ArtifactRef): Promise<MCPServerSetupView>;
}
