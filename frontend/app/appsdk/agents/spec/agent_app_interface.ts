import type { AgentCapabilityPlan, AgentExportResult, AgentResolution, AgentView } from '@/appsdk/agents/spec/agent';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

/**
 * A selectable Agent entry for consumer application UI.
 */
export interface AgentCatalogOption {
	key: string;
	ref: ArtifactRef;
	agent: AgentView;
	displayName: string;
	description?: string;
	label: string;
	isSelectable: boolean;
	availabilityReason?: string;
}

/**
 * Provides effective Agent choices and capability resolution for an
 * application.
 *
 * The returned catalog is limited to Agents available to the caller's
 * application scope.
 */
export interface IAgentAppAPI {
	/**
	 * Loads Agent choices used by an application UI.
	 *
	 * `force` requests a new catalog read when the implementation supports
	 * cached catalogs.
	 */
	listAgentCatalogOptions(force?: boolean): Promise<AgentCatalogOption[]>;

	/**
	 * Preloads Agent choices before a UI control is opened.
	 */
	preloadAgentCatalog(force?: boolean): Promise<void>;

	/**
	 * Reads one application-visible Agent.
	 */
	getAgent(agent: ArtifactRef): Promise<AgentView>;

	/**
	 * Resolves the effective capabilities of an Agent selected by an
	 * application.
	 */
	resolveAgent(agent: ArtifactRef): Promise<AgentResolution>;

	/**
	 * Reads capability resolution without requiring callers to inspect an
	 * Agent view.
	 */
	resolveAgentCapabilities(agent: ArtifactRef): Promise<AgentCapabilityPlan>;

	/**
	 * Reads the safe portable Agent source used by read-only application
	 * inspection. The result contains no management commands or mutable
	 * import state.
	 */
	readAgentSource(agent: ArtifactRef): Promise<AgentExportResult>;

	/**
	 * Gets the effective default Agent visible to the application.
	 */
	getDefaultAgent(): Promise<ArtifactRef | null>;
}
