import type { ArtifactRef, ArtifactRootID } from '@/appsdk/artifacts/artifact';
import type {
	AddPluginArtifactMemberRequest,
	AddPluginMemberRequest,
	ArtifactPluginMembershipView,
	CreatePluginRequest,
	DeletePluginRequest,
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
	MCPAuthSettings,
	MCPCompleteArgumentRequestBody,
	MCPCompletionResult,
	MCPGetPromptResponseBody,
	MCPPluginPage,
	MCPPolicyListItem,
	MCPPolicyView,
	MCPPromptPage,
	MCPReadResourceResponseBody,
	MCPResourcePage,
	MCPResourceTemplatePage,
	MCPRuntimeServerID,
	MCPServerData,
	MCPServerDetails,
	MCPServerListItem,
	MCPServerPage,
	MCPServerRuntimeDetails,
	MCPServerRuntimeSnapshot,
	MCPServerSecretsView,
	MCPSettings,
	MCPToolCapabilityPage,
} from '@/appsdk/mcps/mcp';

export interface IMCPStoreAPI {
	addMCPPluginMember(request: AddPluginMemberRequest): Promise<PluginView>;

	removeMCPPluginMember(request: RemovePluginMemberRequest): Promise<PluginView>;

	addMCPServerToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView>;

	createMCPPlugin(request: CreatePluginRequest): Promise<PluginView>;

	deleteMCPPlugin(request: DeletePluginRequest): Promise<void>;

	getMCPPlugin(plugin: ArtifactRef): Promise<PluginView>;
	getMCPPolicy(policy: ArtifactRef): Promise<MCPPolicyView>;
	getMCPServerSecrets(server: ArtifactRef): Promise<MCPServerSecretsView>;
	getMCPSettings(): Promise<MCPSettings>;

	listMCPPluginMemberships(artifact: ArtifactRef): Promise<ArtifactPluginMembershipView[]>;
	listMCPPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]>;
	listMCPPolicies(rootID: ArtifactRootID): Promise<MCPPolicyListItem[]>;
	listMCPServers(rootID: ArtifactRootID): Promise<MCPServerListItem[]>;
	listMCPPluginsPage(pageSize: number, pageToken?: string): Promise<MCPPluginPage>;
	listMCPServersPage(pageSize: number, pageToken?: string): Promise<MCPServerPage>;

	setMCPPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;
	saveMCPSettings(expectedRevision: number, settings: MCPAuthSettings): Promise<MCPSettings>;
	updateMCPPlugin(request: UpdatePluginRequest): Promise<PluginView>;
}

export interface IMCPAggregateAPI {
	listMCPPluginServers(plugin: ArtifactRef): Promise<MCPServerDetails[]>;

	getMCPServersForRuntimeServers(servers: MCPRuntimeServerID[]): Promise<MCPServerRuntimeDetails[]>;

	getMCPServer(server: ArtifactRef): Promise<MCPServerDetails>;
	createMCPServer(request: ManagedMCPCreateRequest): Promise<ManagedMCPCreateResult>;
	updateMCPServer(request: ManagedMCPReplaceRequest): Promise<ManagedMCPReplaceResult>;
	deleteMCPServer(server: ArtifactRef, expectedRevision: number): Promise<void>;
	saveMCPPolicy(request: ManagedMCPPolicyUpsertRequest): Promise<ManagedMCPPolicyUpsertResult>;
	deleteMCPPolicy(policy: ArtifactRef, expectedRevision: number): Promise<void>;
	saveMCPServerSettings(
		server: ArtifactRef,
		expectedSettingsRevision: number,
		data: MCPServerData
	): Promise<MCPServerDetails>;
	setMCPServerSecret(server: ArtifactRef, input: string, secret: string): Promise<MCPServerDetails>;
	clearMCPServerSecret(server: ArtifactRef, input: string): Promise<MCPServerDetails>;
}

export interface IMCPRuntimeAPI {
	cancelMCPServerAuthorization(server: MCPRuntimeServerID): Promise<boolean>;
	completeMCPArgument(
		server: MCPRuntimeServerID,
		request: MCPCompleteArgumentRequestBody
	): Promise<MCPCompletionResult>;

	connectMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot>;

	disconnectMCPServer(server: MCPRuntimeServerID): Promise<void>;

	getMCPPrompt(
		server: MCPRuntimeServerID,
		promptName: string,
		promptArguments: Record<string, string>
	): Promise<MCPGetPromptResponseBody>;

	listMCPServerPrompts(server: MCPRuntimeServerID, pageSize: number, pageToken?: string): Promise<MCPPromptPage>;

	listMCPServerResources(server: MCPRuntimeServerID, pageSize: number, pageToken?: string): Promise<MCPResourcePage>;

	listMCPServerResourceTemplates(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPResourceTemplatePage>;

	listMCPServerTools(server: MCPRuntimeServerID, pageSize: number, pageToken?: string): Promise<MCPToolCapabilityPage>;

	readMCPResource(server: MCPRuntimeServerID, uri: string): Promise<MCPReadResourceResponseBody>;
	refreshMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot>;
}
