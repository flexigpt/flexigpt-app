import type { IMCPManagementAPI } from '@/appsdk/mcps/mcp_management_interface';
import type { IMCPManagementPageAPI } from '@/appsdk/mcps/mcp_management_page_interface';

/**
 * Builds MCP management page projections from the domain management API.
 */
export class MCPManagementPageProjection implements IMCPManagementPageAPI {
	constructor(private readonly management: IMCPManagementAPI) {}

	loadPluginServers(plugin: Parameters<IMCPManagementPageAPI['loadPluginServers']>[0]) {
		return this.management.listMCPServers(plugin);
	}

	loadServer(
		server: Parameters<IMCPManagementPageAPI['loadServer']>[0],
		plugin: Parameters<IMCPManagementPageAPI['loadServer']>[1]
	) {
		return this.management.getMCPServer(server, plugin);
	}

	loadServerSetup(server: Parameters<IMCPManagementPageAPI['loadServerSetup']>[0]) {
		return this.management.getMCPServerSetup(server);
	}
}
