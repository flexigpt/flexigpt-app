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
	ManagedMCPCreateRequest,
	ManagedMCPCreateResult,
	ManagedMCPPolicyUpsertRequest,
	ManagedMCPPolicyUpsertResult,
	ManagedMCPReplaceRequest,
	ManagedMCPReplaceResult,
	MCPPluginView,
	MCPPolicyListItem,
	MCPPolicyView,
	MCPServerData,
	MCPServerDetails,
	MCPServerDraft,
	MCPServerListItem,
	MCPServerSecretsView,
	MCPServerSetupView,
	MCPServerView,
	MCPSettings,
	MCPSetupSubmissionValue,
} from '@/appsdk/mcps/mcp';
import type { ModelManagementItem } from '@/appsdk/models/model_management_page_interface';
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

	exportMCPPluginSource(plugin: ArtifactRef): Promise<{
		content: string;
		suggestedFileName: string;
		format: string;
	}>;

	getMCPPolicy(policy: ArtifactRef): Promise<MCPPolicyView>;

	getMCPServerSecrets(server: ArtifactRef): Promise<MCPServerSecretsView>;

	getMCPSettings(): Promise<MCPSettings>;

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

	exportMCPServerSource(server: ArtifactRef): Promise<{
		content: string;
		suggestedFileName: string;
		format: string;
	}>;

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

	getMCPServerDetails(server: ArtifactRef): Promise<MCPServerDetails>;

	createMCPServer(request: ManagedMCPCreateRequest): Promise<ManagedMCPCreateResult>;

	updateMCPServer(request: ManagedMCPReplaceRequest): Promise<ManagedMCPReplaceResult>;

	deleteMCPServerArtifact(server: ArtifactRef, expectedRevision: number): Promise<void>;

	saveMCPPolicy(request: ManagedMCPPolicyUpsertRequest): Promise<ManagedMCPPolicyUpsertResult>;

	deleteMCPPolicy(policy: ArtifactRef, expectedRevision: number): Promise<void>;

	saveMCPServerSettings(
		server: ArtifactRef,
		expectedSettingsRevision: number,
		data: MCPServerData
	): Promise<MCPServerDetails>;

	setMCPServerSecret(server: ArtifactRef, input: string, secret: string): Promise<MCPServerDetails>;

	clearMCPServerSecret(server: ArtifactRef, input: string): Promise<MCPServerDetails>;

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView>;

	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem>;

	listMCPPolicies(rootID: ArtifactRootID): Promise<MCPPolicyListItem[]>;
}
