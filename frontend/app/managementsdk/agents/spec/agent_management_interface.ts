import type {
	AgentCapabilityPlan,
	AgentExportResult,
	AgentImportCommitRequest,
	AgentImportCommitResult,
	AgentImportDestination,
	AgentImportPreview,
	AgentImportPreviewRequest,
	AgentResolution,
	AgentView,
	ListAgentsRequest,
} from '@/appsdk/agents/spec/agent';

import type { ArtifactRef, ArtifactRootID } from '@/appsdk/artifacts/spec/artifact';
import type {
	AddPluginArtifactMemberRequest,
	AddPluginMemberRequest,
	CreatePluginRequest,
	PluginCapabilityPlan,
	PluginDirectMembership,
	PluginListItem,
	PluginView,
	RemovePluginMemberRequest,
	UpdatePluginRequest,
} from '@/appsdk/artifacts/spec/plugin';

/**
 * Manages Agent Artifacts, Agent Plugins, imports, exports, and default
 * Agent configuration.
 */
export interface IAgentManagementAPI {
	listAgents(request: ListAgentsRequest): Promise<AgentView[]>;

	listAgentsForManagement(): Promise<AgentView[]>;

	getAgent(agent: ArtifactRef): Promise<AgentView>;

	resolveAgent(agent: ArtifactRef): Promise<AgentResolution>;

	resolveAgentCapabilities(agent: ArtifactRef): Promise<AgentCapabilityPlan>;

	setAgentEnabled(agent: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<AgentView>;

	addAgentPluginMember(request: AddPluginMemberRequest): Promise<PluginView>;

	addAgentPluginArtifactMember(request: AddPluginArtifactMemberRequest): Promise<PluginView>;

	removeAgentPluginMember(request: RemovePluginMemberRequest): Promise<PluginView>;

	resolveAgentPluginCapabilities(plugin: ArtifactRef): Promise<PluginCapabilityPlan>;

	listAgentPluginMembers(plugin: ArtifactRef): Promise<PluginDirectMembership>;

	createAgentPlugin(request: CreatePluginRequest): Promise<PluginView>;

	getAgentPlugin(plugin: ArtifactRef): Promise<PluginView>;

	listAgentPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]>;

	listAgentPluginsForManagement(): Promise<PluginListItem[]>;

	updateAgentPlugin(request: UpdatePluginRequest): Promise<PluginView>;

	setAgentPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;

	deleteAgentPlugin(plugin: ArtifactRef, expectedRevision: number): Promise<void>;

	listAgentImportDestinations(): Promise<AgentImportDestination[]>;

	previewAgentImport(request: AgentImportPreviewRequest): Promise<AgentImportPreview>;

	commitAgentImport(request: AgentImportCommitRequest): Promise<AgentImportCommitResult>;

	exportAgent(agent: ArtifactRef): Promise<AgentExportResult>;

	deleteManagedAgent(agent: ArtifactRef, expectedRevision: number): Promise<void>;

	getDefaultAgent(): Promise<ArtifactRef | null>;

	setDefaultAgent(agent: ArtifactRef): Promise<void>;

	clearDefaultAgent(): Promise<void>;
}
