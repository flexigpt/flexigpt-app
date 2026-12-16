import { artifactFromWails, pluginResultFromWails } from '@/apis/wailsapi/list_item_projection';
import {
	managedMCPCreateRequestToWails,
	managedMCPPolicyUpsertRequestToWails,
	managedMCPReplaceRequestToWails,
	mcpPolicyFromWails,
	mcpServerDocumentFromWails,
} from '@/apis/wailsapi/mcp_projection';
import { enumFromWails, fromWails } from '@/apis/wailsapi/transport';
import {
	ClearMCPServerSecret,
	CreateMCPServer,
	DeleteMCPPolicy,
	DeleteMCPServer,
	GetMCPServer,
	GetMCPServersForRuntimeServers,
	ListMCPPluginServers,
	SaveMCPPolicy,
	SaveMCPServerSettings,
	SetMCPServerSecret,
	UpdateMCPServer,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/mcpaggregatewrapper';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type {
	ManagedMCPCreateRequest,
	ManagedMCPCreateResult,
	ManagedMCPPolicyUpsertRequest,
	ManagedMCPPolicyUpsertResult,
	ManagedMCPReplaceRequest,
	ManagedMCPReplaceResult,
	MCPAuthHealth,
	MCPAuthStatus,
	MCPOAuthAuthorization,
	MCPRuntimeServerID,
	MCPServerData,
	MCPServerDetails,
	MCPServerInstallationView,
	MCPServerRuntimeDetails,
	MCPServerRuntimeSnapshot,
} from '@/appsdk/mcps/mcp';
import type { IMCPAggregateAPI } from '@/appsdk/mcps/old_mcp_app_interface';
import { MCPAuthHealthState, MCPAuthState, MCPHTTPAuthMode, MCPServerStatus } from '@/appsdk/mcps/mcp';

export class WailsMCPAggregateAPI implements IMCPAggregateAPI {
	async getMCPServer(server: ArtifactRef): Promise<MCPServerDetails> {
		return serverDetailsFromWails(await GetMCPServer(server as Parameters<typeof GetMCPServer>[0]), 'GetMCPServer');
	}

	async listMCPPluginServers(plugin: ArtifactRef): Promise<MCPServerDetails[]> {
		const servers = fromWails<MCPServerDetails[]>(
			await ListMCPPluginServers(plugin as Parameters<typeof ListMCPPluginServers>[0])
		);
		servers.forEach((server, index) => serverDetailsFromWails(server, `ListMCPPluginServers[${index}]`));
		return servers;
	}

	async getMCPServersForRuntimeServers(servers: MCPRuntimeServerID[]): Promise<MCPServerRuntimeDetails[]> {
		const details = fromWails<MCPServerRuntimeDetails[]>(
			await GetMCPServersForRuntimeServers(servers as Parameters<typeof GetMCPServersForRuntimeServers>[0])
		);
		details.forEach((detail, index) =>
			mcpServerRuntimeDetailsFromWails(detail, `GetMCPServersForRuntimeServers[${index}]`)
		);
		return details;
	}

	async createMCPServer(request: ManagedMCPCreateRequest): Promise<ManagedMCPCreateResult> {
		const result = fromWails<ManagedMCPCreateResult>(
			pluginResultFromWails(await CreateMCPServer(managedMCPCreateRequestToWails(request)), 'CreateMCPServer')
		);
		artifactFromWails(result.artifact, 'CreateMCPServer.artifact');
		return result;
	}

	async updateMCPServer(request: ManagedMCPReplaceRequest): Promise<ManagedMCPReplaceResult> {
		const result = fromWails<ManagedMCPReplaceResult>(
			pluginResultFromWails(await UpdateMCPServer(managedMCPReplaceRequestToWails(request)), 'UpdateMCPServer')
		);
		artifactFromWails(result.artifact, 'UpdateMCPServer.artifact');
		return result;
	}

	async deleteMCPServer(server: ArtifactRef, expectedRevision: number): Promise<void> {
		await DeleteMCPServer(server as Parameters<typeof DeleteMCPServer>[0], expectedRevision);
	}

	async saveMCPPolicy(request: ManagedMCPPolicyUpsertRequest): Promise<ManagedMCPPolicyUpsertResult> {
		const result = fromWails<ManagedMCPPolicyUpsertResult>(
			pluginResultFromWails(await SaveMCPPolicy(managedMCPPolicyUpsertRequestToWails(request)), 'SaveMCPPolicy')
		);
		artifactFromWails(result.artifact, 'SaveMCPPolicy.artifact');
		return result;
	}

	async deleteMCPPolicy(policy: ArtifactRef, expectedRevision: number): Promise<void> {
		await DeleteMCPPolicy(policy as Parameters<typeof DeleteMCPPolicy>[0], expectedRevision);
	}

	async saveMCPServerSettings(
		server: ArtifactRef,
		expectedSettingsRevision: number,
		data: MCPServerData
	): Promise<MCPServerDetails> {
		return serverDetailsFromWails(
			await SaveMCPServerSettings(
				server as Parameters<typeof SaveMCPServerSettings>[0],
				expectedSettingsRevision,
				data as Parameters<typeof SaveMCPServerSettings>[2]
			),
			'SaveMCPServerSettings'
		);
	}

	async setMCPServerSecret(server: ArtifactRef, input: string, secret: string): Promise<MCPServerDetails> {
		return serverDetailsFromWails(
			await SetMCPServerSecret(server as Parameters<typeof SetMCPServerSecret>[0], input, secret),
			'SetMCPServerSecret'
		);
	}

	async clearMCPServerSecret(server: ArtifactRef, input: string): Promise<MCPServerDetails> {
		return serverDetailsFromWails(
			await ClearMCPServerSecret(server as Parameters<typeof ClearMCPServerSecret>[0], input),
			'ClearMCPServerSecret'
		);
	}
}

function mcpServerRuntimeSnapshotFromWails(value: unknown, operation: string): MCPServerRuntimeSnapshot {
	const snapshot = value as MCPServerRuntimeSnapshot;
	enumFromWails(snapshot.status, MCPServerStatus, `${operation}.status`);
	return snapshot;
}

function mcpAuthStatusFromWails(value: unknown, operation: string): MCPAuthStatus {
	const status = value as MCPAuthStatus;
	enumFromWails(status.authMode, MCPHTTPAuthMode, `${operation}.authMode`);
	enumFromWails(status.state, MCPAuthState, `${operation}.state`);
	return status;
}

function mcpOAuthAuthorizationFromWails(value: unknown, _operation: string): MCPOAuthAuthorization {
	return value as MCPOAuthAuthorization;
}

function mcpAuthHealthFromWails(value: unknown, operation: string): MCPAuthHealth {
	const health = value as MCPAuthHealth;
	enumFromWails(health.authMode, MCPHTTPAuthMode, `${operation}.authMode`);
	enumFromWails(health.state, MCPAuthHealthState, `${operation}.state`);
	return health;
}

function mcpServerRuntimeDetailsFromWails(value: unknown, operation: string): MCPServerRuntimeDetails {
	const details = value as MCPServerRuntimeDetails;
	mcpServerRuntimeSnapshotFromWails(details.connection, `${operation}.connection`);

	if (details.authorization !== null && details.authorization !== undefined) {
		mcpAuthStatusFromWails(details.authorization, `${operation}.authorization`);
	}

	if (details.pendingAuthorization !== null && details.pendingAuthorization !== undefined) {
		mcpOAuthAuthorizationFromWails(details.pendingAuthorization, `${operation}.pendingAuthorization`);
	}

	return details;
}

function serverDetailsFromWails(value: unknown, operation: string): MCPServerDetails {
	const details = value as MCPServerDetails;
	installationViewFromWails(details.settings, `${operation}.settings`);
	mcpPolicyFromWails(details.policy.body, `${operation}.policy.body`);
	mcpAuthHealthFromWails(details.authorization, `${operation}.authorization`);
	mcpServerRuntimeSnapshotFromWails(details.connection, `${operation}.connection`);
	return details;
}

function installationViewFromWails(value: unknown, operation: string): MCPServerInstallationView {
	const view = value as MCPServerInstallationView;
	mcpServerDocumentFromWails(view.document, `${operation}.document`);
	artifactFromWails(view.artifact, `${operation}.artifact`);
	return view;
}
