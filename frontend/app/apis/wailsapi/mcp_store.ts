import {
	artifactPluginMembershipFromWails,
	mcpPolicyListItemFromWails,
	mcpServerListItemFromWails,
	pluginListItemFromWails,
	pluginViewFromWails,
} from '@/apis/wailsapi/list_item_projection';
import { mcpPolicyViewFromWails, mcpServerSecretsViewFromWails } from '@/apis/wailsapi/mcp_projection';
import { fromWails } from '@/apis/wailsapi/transport';
import {
	AddMCPPluginMember,
	AddMCPServerToPlugin,
	CreateMCPPlugin,
	DeleteMCPPlugin,
	GetMCPPlugin,
	GetMCPPolicy,
	GetMCPServerSecrets,
	GetMCPSettings,
	ListMCPPluginMemberships,
	ListMCPPlugins,
	ListMCPPluginsPage,
	ListMCPPolicies,
	ListMCPServers,
	ListMCPServersPage,
	RemoveMCPPluginMember,
	SaveMCPSettings,
	SetMCPPluginEnabled,
	UpdateMCPPlugin,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/mcpstorewrapper';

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
	MCPPluginPage,
	MCPPolicyListItem,
	MCPPolicyView,
	MCPServerListItem,
	MCPServerPage,
	MCPServerSecretsView,
	MCPSettings,
} from '@/appsdk/mcps/mcp';
import type { IMCPStoreAPI } from '@/appsdk/mcps/old_mcp_app_interface';

export class WailsMCPStoreAPI implements IMCPStoreAPI {
	async addMCPPluginMember(request: AddPluginMemberRequest): Promise<PluginView> {
		return pluginViewFromWails(
			await AddMCPPluginMember(request as Parameters<typeof AddMCPPluginMember>[0]),
			'AddMCPPluginMember'
		);
	}

	async addMCPServerToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView> {
		return pluginViewFromWails(
			await AddMCPServerToPlugin(request as Parameters<typeof AddMCPServerToPlugin>[0]),
			'AddMCPServerToPlugin'
		);
	}

	async createMCPPlugin(request: CreatePluginRequest): Promise<PluginView> {
		return pluginViewFromWails(
			await CreateMCPPlugin(request as Parameters<typeof CreateMCPPlugin>[0]),
			'CreateMCPPlugin'
		);
	}

	async deleteMCPPlugin(request: DeletePluginRequest): Promise<void> {
		await DeleteMCPPlugin(request as Parameters<typeof DeleteMCPPlugin>[0]);
	}

	async getMCPPlugin(plugin: ArtifactRef): Promise<PluginView> {
		return pluginViewFromWails(await GetMCPPlugin(plugin as Parameters<typeof GetMCPPlugin>[0]), 'GetMCPPlugin');
	}

	async getMCPPolicy(policy: ArtifactRef): Promise<MCPPolicyView> {
		return mcpPolicyViewFromWails(await GetMCPPolicy(policy as Parameters<typeof GetMCPPolicy>[0]), 'GetMCPPolicy');
	}

	async getMCPServerSecrets(server: ArtifactRef): Promise<MCPServerSecretsView> {
		return mcpServerSecretsViewFromWails(
			await GetMCPServerSecrets(server as Parameters<typeof GetMCPServerSecrets>[0]),
			'GetMCPServerSecrets'
		);
	}

	async getMCPSettings(): Promise<MCPSettings> {
		const value = fromWails<{ revision: number; settings: { oauthLoopbackListenAddr?: string } }>(
			await GetMCPSettings()
		);
		return { revision: value.revision, oauthLoopbackListenAddr: value.settings.oauthLoopbackListenAddr };
	}

	async listMCPPluginMemberships(artifact: ArtifactRef): Promise<ArtifactPluginMembershipView[]> {
		const memberships = fromWails<ArtifactPluginMembershipView[]>(
			await ListMCPPluginMemberships(artifact as Parameters<typeof ListMCPPluginMemberships>[0])
		);
		memberships.forEach((membership, index) =>
			artifactPluginMembershipFromWails(membership, `ListMCPPluginMemberships[${index}]`)
		);
		return memberships;
	}

	async listMCPPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]> {
		const plugins = fromWails<PluginListItem[]>(await ListMCPPlugins(rootID as Parameters<typeof ListMCPPlugins>[0]));
		plugins.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListMCPPlugins[${index}]`));
		return plugins;
	}

	async listMCPPluginsPage(pageSize: number, pageToken = ''): Promise<MCPPluginPage> {
		const page = fromWails<MCPPluginPage>(await ListMCPPluginsPage(pageSize, pageToken));
		page.items.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListMCPPluginsPage.items[${index}]`));
		return page;
	}

	async listMCPPolicies(rootID: ArtifactRootID): Promise<MCPPolicyListItem[]> {
		const policies = fromWails<MCPPolicyListItem[]>(
			await ListMCPPolicies(rootID as Parameters<typeof ListMCPPolicies>[0])
		);
		policies.forEach((policy, index) => mcpPolicyListItemFromWails(policy, `ListMCPPolicies[${index}]`));
		return policies;
	}

	async listMCPServers(rootID: ArtifactRootID): Promise<MCPServerListItem[]> {
		const servers = fromWails<MCPServerListItem[]>(
			await ListMCPServers(rootID as Parameters<typeof ListMCPServers>[0])
		);
		servers.forEach((server, index) => mcpServerListItemFromWails(server, `ListMCPServers[${index}]`));
		return servers;
	}

	async listMCPServersPage(pageSize: number, pageToken = ''): Promise<MCPServerPage> {
		const page = fromWails<MCPServerPage>(await ListMCPServersPage(pageSize, pageToken));
		page.items.forEach((server, index) => mcpServerListItemFromWails(server, `ListMCPServersPage.items[${index}]`));
		return page;
	}

	async removeMCPPluginMember(request: RemovePluginMemberRequest): Promise<PluginView> {
		return pluginViewFromWails(
			await RemoveMCPPluginMember(request as Parameters<typeof RemoveMCPPluginMember>[0]),
			'RemoveMCPPluginMember'
		);
	}

	async setMCPPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView> {
		return pluginViewFromWails(
			await SetMCPPluginEnabled(plugin as Parameters<typeof SetMCPPluginEnabled>[0], expectedRevision, enabled),
			'SetMCPPluginEnabled'
		);
	}

	async saveMCPSettings(
		expectedRevision: number,
		settings: { oauthLoopbackListenAddr?: string }
	): Promise<MCPSettings> {
		const value = fromWails<{ revision: number; settings: { oauthLoopbackListenAddr?: string } }>(
			await SaveMCPSettings(expectedRevision, settings as Parameters<typeof SaveMCPSettings>[1])
		);
		return { revision: value.revision, oauthLoopbackListenAddr: value.settings.oauthLoopbackListenAddr };
	}

	async updateMCPPlugin(request: UpdatePluginRequest): Promise<PluginView> {
		return pluginViewFromWails(
			await UpdateMCPPlugin(request as Parameters<typeof UpdateMCPPlugin>[0]),
			'UpdateMCPPlugin'
		);
	}
}
