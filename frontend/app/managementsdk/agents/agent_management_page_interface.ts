import type { AgentImportDestination, AgentView } from '@/appsdk/spec/agents/agent';
import type { AgentCatalogOption } from '@/appsdk/spec/agents/agent_app_interface';
import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { PluginListItem } from '@/appsdk/spec/artifacts/plugin';

/**
 * Agent data shown under one management Plugin row.
 */
export interface AgentPluginData {
	plugin: PluginListItem;
	agents: AgentView[];
	agentsLoaded: boolean;
	isLoadingAgents: boolean;
	importDestination?: AgentImportDestination;
	agentLoadError?: string;
}

/**
 * Initial data for the Agent management page.
 */
export interface AgentManagementPageData {
	plugins: AgentPluginData[];
	importDestinations: AgentImportDestination[];
	defaultAgent: ArtifactRef | null;
	agentOptions: AgentCatalogOption[];
}

/**
 * Provides management-page data with lazy Plugin expansion and catalog
 * lifecycle operations.
 */
export interface IAgentManagementPageAPI {
	/**
	 * Refreshes Agent catalog data used by management controls.
	 */
	refreshAgentCatalog(): Promise<void>;

	/**
	 * Loads the initial Agent management page model.
	 */
	loadManagementPageData(signal: AbortSignal): Promise<AgentManagementPageData>;

	/**
	 * Loads Agent membership details for one expanded Plugin row.
	 */
	loadPluginAgents(
		plugin: PluginListItem,
		signal: AbortSignal
	): Promise<Pick<AgentPluginData, 'agents' | 'agentsLoaded' | 'agentLoadError'>>;
}
