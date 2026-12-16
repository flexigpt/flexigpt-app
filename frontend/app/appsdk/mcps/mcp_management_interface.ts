import type { PortableSource } from '@/lib/shareable_source';

import type { ArtifactRef, ArtifactRootID, CapabilityTarget } from '@/appsdk/artifacts/artifact';
import type {
	AddPluginArtifactMemberRequest,
	AddPluginMemberRequest,
	ArtifactPluginMembershipView,
	PluginListItem,
	PluginView,
	RemovePluginMemberRequest,
	UpdatePluginRequest,
} from '@/appsdk/artifacts/plugin';
import type {
	MCPAuthSettings,
	MCPPluginView,
	MCPPolicyListItem,
	MCPPolicyView,
	MCPServerDocument,
	MCPServerDraft,
	MCPServerListItem,
	MCPServerSecretsView,
	MCPServerSetupView,
	MCPServerView,
	MCPSettings,
	MCPSetupSubmissionValue,
} from '@/appsdk/mcps/mcp';
import type { ModelManagementItem } from '@/appsdk/models/model_management_interface';
import type { ResolvedToolView } from '@/appsdk/tools/tool';

/**
 * Manages MCP Plugins, MCP servers, policies, settings, and secret-backed
 * installation inputs.
 */
export interface IMCPManagementAPI {
	listMCPPluginsForManagement(): Promise<PluginListItem[]>;

	listMCPServersForManagement(): Promise<MCPServerListItem[]>;

	listMCPPlugins(): Promise<MCPPluginView[]>;

	getMCPPlugin(plugin: ArtifactRef): Promise<MCPPluginView>;

	exportMCPPluginSource(plugin: ArtifactRef): Promise<PortableSource<Record<string, unknown>>>;

	getMCPPolicy(policy: ArtifactRef): Promise<MCPPolicyView>;

	getMCPServerSecrets(server: ArtifactRef): Promise<MCPServerSecretsView>;

	addMCPPluginMember(request: AddPluginMemberRequest): Promise<PluginView>;

	removeMCPPluginMember(request: RemovePluginMemberRequest): Promise<PluginView>;

	addMCPServerToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView>;

	createMCPPlugin(logicalName: string, displayName: string, description?: string): Promise<MCPPluginView>;

	updateMCPPlugin(request: UpdatePluginRequest): Promise<PluginView>;

	deleteMCPPlugin(plugin: MCPPluginView): Promise<void>;

	setMCPPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;

	listMCPPluginMemberships(artifact: ArtifactRef): Promise<ArtifactPluginMembershipView[]>;

	listMCPServers(plugin: MCPPluginView): Promise<MCPServerView[]>;

	getMCPServer(server: ArtifactRef, plugin: ArtifactRef): Promise<MCPServerView>;

	exportMCPServerSource(server: ArtifactRef): Promise<PortableSource<MCPServerDocument>>;

	saveMCPServer(
		plugin: MCPPluginView,
		existing: MCPServerView | undefined,
		draft: MCPServerDraft
	): Promise<MCPServerView>;

	deleteMCPServer(plugin: MCPPluginView, server: MCPServerView): Promise<void>;

	applyMCPServerSetup(
		server: MCPServerView | ArtifactRef,
		values: Record<string, MCPSetupSubmissionValue>,
		reset: boolean
	): Promise<void>;

	getMCPServerSetup(server: ArtifactRef): Promise<MCPServerSetupView>;

	getMCPSettings(): Promise<MCPSettings>;

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView>;

	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem>;

	listMCPPolicies(rootID: ArtifactRootID): Promise<MCPPolicyListItem[]>;

	saveMCPSettings(expectedRevision: number, settings: MCPAuthSettings): Promise<MCPSettings>;
}
