import type { ArtifactRef, ArtifactRootID } from '@/appsdk/artifacts/spec/artifact';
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
} from '@/appsdk/artifacts/spec/plugin';

import type {
	MCPPluginPage,
	MCPPolicyListItem,
	MCPPolicyView,
	MCPServerListItem,
	MCPServerPage,
	MCPServerSecretsView,
	MCPSettings,
} from '@/appsdk/mcps/spec/mcp';

import {
	artifactPluginMembershipFromWails,
	mcpPolicyListItemFromWails,
	mcpServerListItemFromWails,
	pluginListItemFromWails,
	pluginViewFromWails,
} from '@/apis/apiutils/list_item_projection';
import { fromWails } from '@/apis/apiutils/transport';
import { mcpPolicyViewFromWails, mcpServerSecretsViewFromWails } from '@/apis/mcps/mcp_projection';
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

export async function addMCPPluginMember(request: AddPluginMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await AddMCPPluginMember(request as Parameters<typeof AddMCPPluginMember>[0]),
		'AddMCPPluginMember'
	);
}

export async function addMCPServerToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await AddMCPServerToPlugin(request as Parameters<typeof AddMCPServerToPlugin>[0]),
		'AddMCPServerToPlugin'
	);
}

export async function createMCPPlugin(request: CreatePluginRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await CreateMCPPlugin(request as Parameters<typeof CreateMCPPlugin>[0]),
		'CreateMCPPlugin'
	);
}

export async function deleteMCPPlugin(request: DeletePluginRequest): Promise<void> {
	await DeleteMCPPlugin(request as Parameters<typeof DeleteMCPPlugin>[0]);
}

export async function getMCPPlugin(plugin: ArtifactRef): Promise<PluginView> {
	return pluginViewFromWails(await GetMCPPlugin(plugin as Parameters<typeof GetMCPPlugin>[0]), 'GetMCPPlugin');
}

export async function getMCPPolicy(policy: ArtifactRef): Promise<MCPPolicyView> {
	return mcpPolicyViewFromWails(await GetMCPPolicy(policy as Parameters<typeof GetMCPPolicy>[0]), 'GetMCPPolicy');
}

export async function getMCPServerSecrets(server: ArtifactRef): Promise<MCPServerSecretsView> {
	return mcpServerSecretsViewFromWails(
		await GetMCPServerSecrets(server as Parameters<typeof GetMCPServerSecrets>[0]),
		'GetMCPServerSecrets'
	);
}

export async function getMCPSettings(): Promise<MCPSettings> {
	const value = fromWails<{ revision: number; settings: { oauthLoopbackListenAddr?: string } }>(await GetMCPSettings());
	return { revision: value.revision, oauthLoopbackListenAddr: value.settings.oauthLoopbackListenAddr };
}

export async function listMCPPluginMemberships(artifact: ArtifactRef): Promise<ArtifactPluginMembershipView[]> {
	const memberships = fromWails<ArtifactPluginMembershipView[]>(
		await ListMCPPluginMemberships(artifact as Parameters<typeof ListMCPPluginMemberships>[0])
	);
	memberships.forEach((membership, index) =>
		artifactPluginMembershipFromWails(membership, `ListMCPPluginMemberships[${index}]`)
	);
	return memberships;
}

/** @public */
export async function listMCPPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]> {
	const plugins = fromWails<PluginListItem[]>(await ListMCPPlugins(rootID as Parameters<typeof ListMCPPlugins>[0]));
	plugins.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListMCPPlugins[${index}]`));
	return plugins;
}

export async function listMCPPluginsPage(pageSize: number, pageToken = ''): Promise<MCPPluginPage> {
	const page = fromWails<MCPPluginPage>(await ListMCPPluginsPage(pageSize, pageToken));
	page.items.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListMCPPluginsPage.items[${index}]`));
	return page;
}

export async function listMCPPolicies(rootID: ArtifactRootID): Promise<MCPPolicyListItem[]> {
	const policies = fromWails<MCPPolicyListItem[]>(
		await ListMCPPolicies(rootID as Parameters<typeof ListMCPPolicies>[0])
	);
	policies.forEach((policy, index) => mcpPolicyListItemFromWails(policy, `ListMCPPolicies[${index}]`));
	return policies;
}

/** @public */
export async function listMCPServers(rootID: ArtifactRootID): Promise<MCPServerListItem[]> {
	const servers = fromWails<MCPServerListItem[]>(await ListMCPServers(rootID as Parameters<typeof ListMCPServers>[0]));
	servers.forEach((server, index) => mcpServerListItemFromWails(server, `ListMCPServers[${index}]`));
	return servers;
}

export async function listMCPServersPage(pageSize: number, pageToken = ''): Promise<MCPServerPage> {
	const page = fromWails<MCPServerPage>(await ListMCPServersPage(pageSize, pageToken));
	page.items.forEach((server, index) => mcpServerListItemFromWails(server, `ListMCPServersPage.items[${index}]`));
	return page;
}

export async function removeMCPPluginMember(request: RemovePluginMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await RemoveMCPPluginMember(request as Parameters<typeof RemoveMCPPluginMember>[0]),
		'RemoveMCPPluginMember'
	);
}

export async function setMCPPluginEnabled(
	plugin: ArtifactRef,
	expectedRevision: number,
	enabled: boolean
): Promise<PluginView> {
	return pluginViewFromWails(
		await SetMCPPluginEnabled(plugin as Parameters<typeof SetMCPPluginEnabled>[0], expectedRevision, enabled),
		'SetMCPPluginEnabled'
	);
}

export async function saveMCPSettings(
	expectedRevision: number,
	settings: { oauthLoopbackListenAddr?: string }
): Promise<MCPSettings> {
	const value = fromWails<{ revision: number; settings: { oauthLoopbackListenAddr?: string } }>(
		await SaveMCPSettings(expectedRevision, settings as Parameters<typeof SaveMCPSettings>[1])
	);
	return { revision: value.revision, oauthLoopbackListenAddr: value.settings.oauthLoopbackListenAddr };
}

export async function updateMCPPlugin(request: UpdatePluginRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await UpdateMCPPlugin(request as Parameters<typeof UpdateMCPPlugin>[0]),
		'UpdateMCPPlugin'
	);
}
