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
import { AgentImportIssueSeverity, AgentImportRelationshipStatus, AgentSkillUseMode } from '@/appsdk/agents/spec/agent';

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
import {
	CapabilityResolutionStatus,
	CapabilityTargetForm,
	CapabilityTargetProvenance,
} from '@/appsdk/artifacts/spec/artifact';

import { MCPHTTPAuthMode, MCPInputKind, MCPTransportType } from '@/appsdk/mcps/spec/mcp';

import {
	arrayField,
	enumField,
	objectField,
	optionalEnumField,
	projectWailsEnumSchema,
} from '@/apis/apiutils/enum_projection';
import {
	agentViewFromWails,
	capabilityTargetFromWails,
	pluginCapabilityPlanFromWails,
	pluginDirectMembershipFromWails,
	pluginListItemFromWails,
	pluginResultFromWails,
	pluginViewFromWails,
} from '@/apis/apiutils/list_item_projection';
import { enumFromWails, fromWails } from '@/apis/apiutils/transport';
import {
	AddAgentPluginArtifactMember,
	AddAgentPluginMember,
	ClearDefaultAgent,
	CommitAgentImport,
	CreateAgentPlugin,
	DeleteAgentPlugin,
	DeleteManagedAgent,
	ExportAgent,
	GetAgent,
	GetAgentPlugin,
	GetDefaultAgent,
	ListAgentImportDestinations,
	ListAgentPluginMembers,
	ListAgentPlugins,
	ListAgentPluginsForManagement,
	ListAgents,
	ListAgentsForManagement,
	PreviewAgentImport,
	RemoveAgentPluginMember,
	ResolveAgent,
	ResolveAgentCapabilities,
	ResolveAgentPluginCapabilities,
	SetAgentEnabled,
	SetAgentPluginEnabled,
	SetDefaultAgent,
	UpdateAgentPlugin,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/agentstorewrapper';

function agentCapabilityPlanFromWails(value: unknown, operation: string): AgentCapabilityPlan {
	const plan = value as Record<string, unknown>;

	if (Array.isArray(plan.occurrences)) {
		plan.occurrences.forEach((occurrenceValue, index) => {
			const occurrence = occurrenceValue as Record<string, unknown>;
			const field = `${operation}.occurrences[${index}]`;

			enumFromWails(occurrence.status, CapabilityResolutionStatus, `${field}.status`);

			if (occurrence.target !== null && occurrence.target !== undefined) {
				capabilityTargetFromWails(occurrence.target, `${field}.target`);
			}

			if (occurrence.skillUseMode !== null && occurrence.skillUseMode !== undefined) {
				enumFromWails(occurrence.skillUseMode, AgentSkillUseMode, `${field}.skillUseMode`);
			}
		});
	}

	return fromWails<AgentCapabilityPlan>(value);
}

function agentResolutionFromWails(value: unknown, operation: string): AgentResolution {
	const resolution = value as Record<string, unknown>;
	agentViewFromWails(resolution.agent, `${operation}.agent`);
	agentCapabilityPlanFromWails(resolution.capabilities, `${operation}.capabilities`);
	return fromWails<AgentResolution>(value);
}

const capabilityTargetEnumSchema = objectField({
	form: enumField(CapabilityTargetForm),
	provenance: enumField(CapabilityTargetProvenance),
});

const agentMCPSetupDescriptorEnumSchema = objectField({
	transport: optionalEnumField(MCPTransportType),
	authMode: optionalEnumField(MCPHTTPAuthMode),
	inputs: arrayField(
		objectField({
			kind: enumField(MCPInputKind),
		})
	),
});

const agentImportPreviewEnumSchema = objectField({
	issues: arrayField(
		objectField({
			severity: enumField(AgentImportIssueSeverity),
		})
	),
	relationships: arrayField(
		objectField({
			status: enumField(AgentImportRelationshipStatus),
			target: capabilityTargetEnumSchema,
		})
	),
	mcpSetupDescriptors: arrayField(agentMCPSetupDescriptorEnumSchema),
});

const agentImportCommitEnumSchema = objectField({
	mcpSetupDescriptors: arrayField(agentMCPSetupDescriptorEnumSchema),
});

export async function listAgents(request: ListAgentsRequest): Promise<AgentView[]> {
	const agents = fromWails<AgentView[]>(await ListAgents(request as Parameters<typeof ListAgents>[0]));
	agents.forEach((agent, index) => agentViewFromWails(agent, `ListAgents[${index}]`));
	return agents;
}

export async function listAgentsForManagement(): Promise<AgentView[]> {
	const agents = fromWails<AgentView[]>(await ListAgentsForManagement());
	agents.forEach((agent, index) => agentViewFromWails(agent, `ListAgentsForManagement[${index}]`));
	return agents;
}

export async function getAgent(agent: ArtifactRef): Promise<AgentView> {
	return agentViewFromWails(await GetAgent(agent as Parameters<typeof GetAgent>[0]), 'GetAgent');
}

export async function resolveAgent(agent: ArtifactRef): Promise<AgentResolution> {
	return agentResolutionFromWails(await ResolveAgent(agent as Parameters<typeof ResolveAgent>[0]), 'ResolveAgent');
}

export async function resolveAgentCapabilities(agent: ArtifactRef): Promise<AgentCapabilityPlan> {
	return agentCapabilityPlanFromWails(
		await ResolveAgentCapabilities(agent as Parameters<typeof ResolveAgentCapabilities>[0]),
		'ResolveAgentCapabilities'
	);
}

export async function setAgentEnabled(
	agent: ArtifactRef,
	expectedRevision: number,
	enabled: boolean
): Promise<AgentView> {
	return agentViewFromWails(
		await SetAgentEnabled(agent as Parameters<typeof SetAgentEnabled>[0], expectedRevision, enabled),
		'SetAgentEnabled'
	);
}

export async function addAgentPluginMember(request: AddPluginMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await AddAgentPluginMember(request as Parameters<typeof AddAgentPluginMember>[0]),
		'AddAgentPluginMember'
	);
}

export async function addAgentPluginArtifactMember(request: AddPluginArtifactMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await AddAgentPluginArtifactMember(request as Parameters<typeof AddAgentPluginArtifactMember>[0]),
		'AddAgentPluginArtifactMember'
	);
}

export async function removeAgentPluginMember(request: RemovePluginMemberRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await RemoveAgentPluginMember(request as Parameters<typeof RemoveAgentPluginMember>[0]),
		'RemoveAgentPluginMember'
	);
}

export async function resolveAgentPluginCapabilities(plugin: ArtifactRef): Promise<PluginCapabilityPlan> {
	return pluginCapabilityPlanFromWails(
		await ResolveAgentPluginCapabilities(plugin as Parameters<typeof ResolveAgentPluginCapabilities>[0]),
		'ResolveAgentPluginCapabilities'
	);
}

export async function listAgentPluginMembers(plugin: ArtifactRef): Promise<PluginDirectMembership> {
	return pluginDirectMembershipFromWails(
		await ListAgentPluginMembers(plugin as Parameters<typeof ListAgentPluginMembers>[0]),
		'ListAgentPluginMembers'
	);
}

export async function createAgentPlugin(request: CreatePluginRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await CreateAgentPlugin(request as Parameters<typeof CreateAgentPlugin>[0]),
		'CreateAgentPlugin'
	);
}

export async function getAgentPlugin(plugin: ArtifactRef): Promise<PluginView> {
	return pluginViewFromWails(await GetAgentPlugin(plugin as Parameters<typeof GetAgentPlugin>[0]), 'GetAgentPlugin');
}

export async function listAgentPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]> {
	const plugins = fromWails<PluginListItem[]>(await ListAgentPlugins(rootID as Parameters<typeof ListAgentPlugins>[0]));
	plugins.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListAgentPlugins[${index}]`));
	return plugins;
}

export async function listAgentPluginsForManagement(): Promise<PluginListItem[]> {
	const plugins = fromWails<PluginListItem[]>(await ListAgentPluginsForManagement());
	plugins.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListAgentPluginsForManagement[${index}]`));
	return plugins;
}

export async function updateAgentPlugin(request: UpdatePluginRequest): Promise<PluginView> {
	return pluginViewFromWails(
		await UpdateAgentPlugin(request as Parameters<typeof UpdateAgentPlugin>[0]),
		'UpdateAgentPlugin'
	);
}

export async function setAgentPluginEnabled(
	plugin: ArtifactRef,
	expectedRevision: number,
	enabled: boolean
): Promise<PluginView> {
	return pluginViewFromWails(
		await SetAgentPluginEnabled(plugin as Parameters<typeof SetAgentPluginEnabled>[0], expectedRevision, enabled),
		'SetAgentPluginEnabled'
	);
}

export async function deleteAgentPlugin(plugin: ArtifactRef, expectedRevision: number): Promise<void> {
	await DeleteAgentPlugin(plugin as Parameters<typeof DeleteAgentPlugin>[0], expectedRevision);
}

export async function listAgentImportDestinations(): Promise<AgentImportDestination[]> {
	return fromWails<AgentImportDestination[]>(await ListAgentImportDestinations());
}

export async function previewAgentImport(request: AgentImportPreviewRequest): Promise<AgentImportPreview> {
	const preview = await PreviewAgentImport(request as Parameters<typeof PreviewAgentImport>[0]);
	projectWailsEnumSchema(preview, agentImportPreviewEnumSchema, 'PreviewAgentImport');
	return fromWails<AgentImportPreview>(preview);
}

export async function commitAgentImport(request: AgentImportCommitRequest): Promise<AgentImportCommitResult> {
	const result = fromWails<AgentImportCommitResult>(
		pluginResultFromWails(
			await CommitAgentImport(request as Parameters<typeof CommitAgentImport>[0]),
			'CommitAgentImport'
		)
	);

	agentViewFromWails(result.agent, 'CommitAgentImport.agent');
	projectWailsEnumSchema(result, agentImportCommitEnumSchema, 'CommitAgentImport');
	return result;
}

export async function exportAgent(agent: ArtifactRef): Promise<AgentExportResult> {
	return fromWails<AgentExportResult>(await ExportAgent({ agent } as Parameters<typeof ExportAgent>[0]));
}

export async function deleteManagedAgent(agent: ArtifactRef, expectedRevision: number): Promise<void> {
	await DeleteManagedAgent({
		agent,
		expectedRevision,
	} as Parameters<typeof DeleteManagedAgent>[0]);
}

export async function clearDefaultAgent(): Promise<void> {
	await ClearDefaultAgent();
}

export async function getDefaultAgent(): Promise<ArtifactRef | null> {
	return fromWails<ArtifactRef | null>(await GetDefaultAgent());
}

export async function setDefaultAgent(ref: ArtifactRef): Promise<void> {
	await SetDefaultAgent(ref as Parameters<typeof SetDefaultAgent>[0]);
}
