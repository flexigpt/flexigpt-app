import type { ReactNode } from 'react';
import { useCallback } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import type {
	MCPAuthHealth,
	MCPPluginView,
	MCPPromptRef,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPServerRuntimeSnapshot,
	MCPServerView,
	MCPToolCapability,
} from '@/appsdk/mcps/spec/mcp';
import { ModalSection } from '@/appsdk/app/components/modal/modal_section';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { collectAllPages } from '@/appsdk/app/lib/pagination_util';
import { mcpAppAPI } from '@/appsdk/app/spec/appapi';
import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';
import {
	getMCPApprovalRuleLabel,
	getMCPExecutionModeLabel,
	getMCPHTTPAuthModeLabel,
	getMCPServerAuthHealthBadgeClass,
	getMCPServerAuthHealthLabel,
	getMCPStatusBadgeClass,
	getMCPStatusLabel,
	getMCPToolRiskLabel,
	getMCPTrustLevelLabel,
} from '@/appsdk/mcps/lib/mcp_label';
import { getAuthMode, getEffectiveMCPServerStatus } from '@/appsdk/mcps/lib/mcp_server_utils';
import { MCPServerType, MCPToolRisk } from '@/appsdk/mcps/spec/mcp';

import { ManagementDetailsModal } from '@/managementsdk/app/components/managementui/management_details_modal';
import { ManagementInfoGrid } from '@/managementsdk/app/components/managementui/management_info_grid';
import { ManagementInfoRow } from '@/managementsdk/app/components/managementui/management_info_row';
import { ManagementItemCard } from '@/managementsdk/app/components/managementui/management_item_card';
import { ManagementJSONSource } from '@/managementsdk/app/components/managementui/management_json_source';
import { MetadataPill } from '@/managementsdk/app/components/managementui/metadata_pill';
import { StatusBadge } from '@/managementsdk/app/components/managementui/status_badge';
import { mcpManagementAPI } from '@/managementsdk/app/spec/managementapi';

import { MCPResourceSource } from '@/mcpservers/mcp_resource_source';
import { requireMCPRuntimeServerID } from '@/mcpservers/mcp_utils';

interface MCPServerDetailsModalProps {
	isOpen: boolean;
	onClose: () => void;
	plugin: MCPPluginView | null;
	server: MCPServerView | null;
	runtime?: MCPServerRuntimeSnapshot;
	authHealth?: MCPAuthHealth;
}

interface DiscoveryData {
	tools: MCPToolCapability[];
	resources: MCPResourceRef[];
	resourceTemplates: MCPResourceTemplateRef[];
	prompts: MCPPromptRef[];
	error?: string;
}

const DISCOVERY_PAGE_SIZE = 100;

type MCPToolSchemaKind = 'input' | 'output';

function getMCPToolSchema(tool: MCPToolCapability, kind: MCPToolSchemaKind): Record<string, unknown> | undefined {
	return kind === 'input' ? tool.inputSchema : tool.outputSchema;
}

function mcpToolSchemaFileName(toolName: string, kind: MCPToolSchemaKind): string {
	const stem =
		toolName
			.trim()
			.toLowerCase()
			.replaceAll(/[^a-z0-9._-]+/g, '-')
			.replaceAll(/^-+|-+$/g, '')
			.slice(0, 96) || 'tool';

	return `${stem}.${kind}.schema.json`;
}

function MCPToolSchemaSource({ tool, kind }: { tool: MCPToolCapability; kind: MCPToolSchemaKind }) {
	const schema = getMCPToolSchema(tool, kind);
	const label = kind === 'input' ? 'input schema JSON' : 'output schema JSON';

	return schema === undefined ? (
		<p className="text-base-content/60 text-xs">No {kind} schema is declared.</p>
	) : (
		<ManagementJSONSource
			label={label}
			fileName={mcpToolSchemaFileName(tool.toolName, kind)}
			load={async () => schema}
			note={`This is the shareable ${kind} schema reported by the MCP server.`}
		/>
	);
}

function Field({ label, children }: { label: string; children: ReactNode }) {
	return <ManagementInfoRow label={label}>{children}</ManagementInfoRow>;
}

function ArgumentSummary({
	arguments: values,
}: {
	arguments?: Record<string, { required?: boolean; description?: string }>;
}) {
	if (!values || Object.keys(values).length === 0) {
		return <span>—</span>;
	}

	return (
		<div className="flex flex-wrap gap-1">
			{Object.entries(values).map(([name, definition]) => (
				<MetadataPill key={name} title={definition.description}>
					{name}
					{definition.required ? '*' : ''}
				</MetadataPill>
			))}
		</div>
	);
}

function MCPServerDetailsModalContent({
	onClose,
	plugin,
	server,
	runtime,
	authHealth,
}: {
	onClose: () => void;
	plugin: MCPPluginView;
	server: MCPServerView;
	runtime?: MCPServerRuntimeSnapshot;
	authHealth?: MCPAuthHealth;
}) {
	const hasDiscoverySnapshot = Boolean(runtime?.snapshotDigest);

	const loadDiscovery = useCallback(
		async (_signal: AbortSignal): Promise<DiscoveryData> => {
			if (!hasDiscoverySnapshot) {
				return {
					tools: [],
					resources: [],
					resourceTemplates: [],
					prompts: [],
				};
			}

			const runtimeServerID = requireMCPRuntimeServerID(server);
			const results = await Promise.allSettled([
				collectAllPages(
					pageToken => mcpAppAPI.listMCPServerTools(runtimeServerID, DISCOVERY_PAGE_SIZE, pageToken),
					10_000
				),
				collectAllPages(
					pageToken => mcpAppAPI.listMCPServerResources(runtimeServerID, DISCOVERY_PAGE_SIZE, pageToken),
					10_000
				),
				collectAllPages(
					pageToken => mcpAppAPI.listMCPServerResourceTemplates(runtimeServerID, DISCOVERY_PAGE_SIZE, pageToken),
					10_000
				),
				collectAllPages(
					pageToken => mcpAppAPI.listMCPServerPrompts(runtimeServerID, DISCOVERY_PAGE_SIZE, pageToken),
					10_000
				),
			]);

			const [tools, resources, templates, prompts] = results;
			const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');

			return {
				tools: tools.status === 'fulfilled' ? tools.value : [],
				resources: resources.status === 'fulfilled' ? resources.value : [],
				resourceTemplates: templates.status === 'fulfilled' ? templates.value : [],
				prompts: prompts.status === 'fulfilled' ? prompts.value : [],
				error:
					failure?.reason instanceof Error
						? failure.reason.message
						: failure
							? 'Some discovery data could not be loaded.'
							: undefined,
			};
		},
		[hasDiscoverySnapshot, server]
	);

	const { data, error, isLoading } = useAsyncResource(loadDiscovery, {
		initialData: {
			tools: [],
			resources: [],
			resourceTemplates: [],
			prompts: [],
		},
	});

	const discoveryErrorMessage =
		data.error || (error instanceof Error ? error.message : error ? 'Discovery data could not be loaded.' : undefined);
	const status = getEffectiveMCPServerStatus(server, runtime?.status);
	const policy = server.policy?.body;
	const transport =
		server.document?.mcpServer.type === MCPServerType.Stdio
			? 'Stdio'
			: server.document
				? 'Streamable HTTP'
				: 'Unavailable';
	const approvalRequirements = policy
		? [
				policy.defaultPolicy.requireApprovalForUnknownRisk ? 'Unknown risk' : undefined,
				policy.defaultPolicy.requireApprovalForWrite ? 'Write actions' : undefined,
				policy.defaultPolicy.requireApprovalForDestructive ? 'Destructive actions' : undefined,
			].filter(Boolean)
		: [];
	return (
		<ManagementDetailsModal
			isOpen={true}
			onClose={onClose}
			title={server.displayName}
			description={`MCP server in ${plugin.displayName}`}
			modalKey={`mcp-server:${server.ref.rootID}:${server.ref.artifactID}:${server.artifact.revision}`}
			width="wide"
			height="tall"
		>
			{server.loadError ? (
				<div className="alert alert-error rounded-2xl text-sm">
					<LuCircleAlert size={14} />
					<span>{server.loadError}</span>
				</div>
			) : null}

			<ModalSection title="Server overview">
				<ManagementInfoGrid>
					<Field label="Display Name">{server.displayName}</Field>
					<Field label="Plugin">{plugin.displayName}</Field>
					<Field label="Transport">{transport}</Field>
					<Field label="Description">{server.document?.description || ''}</Field>
					<Field label="Authentication">{getMCPHTTPAuthModeLabel(getAuthMode(server))}</Field>
					<Field label="Built-in">{server.builtIn ? 'Yes' : 'No'}</Field>
					<Field label="Enabled">{server.enabled ? 'Yes' : 'No'}</Field>
					<Field label="Created">{new Date(server.artifact.createdAt).toLocaleString()}</Field>
					<Field label="Modified">{new Date(server.artifact.modifiedAt).toLocaleString()}</Field>

					<Field label="Connection">
						<span className={`badge rounded-xl ${getMCPStatusBadgeClass(status)}`}>{getMCPStatusLabel(status)}</span>
						{runtime?.lastError ? <div className="text-error mt-1 text-xs">{runtime.lastError}</div> : null}
					</Field>

					<Field label="Authorization">
						<span className={`badge rounded-xl ${getMCPServerAuthHealthBadgeClass(server, authHealth)}`}>
							{getMCPServerAuthHealthLabel(server, authHealth)}
						</span>
						{authHealth?.lastError ? <div className="text-error mt-1 text-xs">{authHealth.lastError}</div> : null}
					</Field>

					<Field label="Server implementation">
						{runtime?.serverInfo?.name
							? `${runtime.serverInfo.name}${runtime.serverInfo.version ? ` ${runtime.serverInfo.version}` : ''}`
							: 'Not reported'}
					</Field>

					<Field label="Available capabilities">
						<div className="flex flex-wrap gap-1">
							<MetadataPill label="Tools">{runtime?.toolCount ?? 0}</MetadataPill>
							<MetadataPill label="Resources">{runtime?.resourceCount ?? 0}</MetadataPill>
							<MetadataPill label="Templates">{runtime?.resourceTemplateCount ?? 0}</MetadataPill>
							<MetadataPill label="Prompts">{runtime?.promptCount ?? 0}</MetadataPill>
						</div>
					</Field>

					<Field label="Instructions">
						<div className="whitespace-pre-wrap">{runtime?.instructions || 'No server instructions'}</div>
					</Field>
				</ManagementInfoGrid>
			</ModalSection>
			{policy ? (
				<ModalSection title="Tool policy">
					<ManagementInfoGrid>
						<Field label="Trust">{getMCPTrustLevelLabel(policy.trustLevel)}</Field>
						<Field label="Default approval">{getMCPApprovalRuleLabel(policy.defaultPolicy.defaultApprovalRule)}</Field>
						<Field label="Default execution">
							{getMCPExecutionModeLabel(policy.defaultPolicy.defaultExecutionMode)}
						</Field>
						<Field label="Approval required for">
							{approvalRequirements.length > 0 ? approvalRequirements.join(', ') : 'No additional categories'}
						</Field>
						<Field label="Tool overrides">{Object.keys(policy.toolPolicies ?? {}).length}</Field>
						<Field label="MCP Apps">{policy.appsPolicy.enabled ? 'Enabled' : 'Disabled'}</Field>
					</ManagementInfoGrid>
				</ModalSection>
			) : null}

			<ViewArtifactSource
				label="MCP server YAML"
				load={() => mcpManagementAPI.exportMCPServerSource(server.ref)}
				note="This portable server declaration excludes installation secrets and OAuth tokens."
			/>

			<ModalSection title="Discovery" description="Tools, resources, templates, and prompts currently available.">
				{isLoading ? <div className="text-center text-sm">Loading discovery cache…</div> : null}

				{discoveryErrorMessage ? (
					<div className="alert alert-warning mb-4 rounded-2xl text-sm">
						<LuCircleAlert size={14} />
						<span>{discoveryErrorMessage}</span>
					</div>
				) : null}

				<div className="space-y-6">
					<div>
						<h4 className="mb-2 text-sm font-semibold">Tools ({data.tools.length})</h4>
						<div className="space-y-3">
							{data.tools.map(tool => (
								<ManagementItemCard
									key={`${tool.server}:${tool.toolName}:${tool.digest}`}
									title={tool.displayName || tool.title || tool.toolName}
									subtitle={tool.toolName}
									description={tool.description}
									status={
										<>
											<StatusBadge tone={tool.enabled ? 'success' : 'neutral'}>
												{tool.enabled ? 'Enabled' : 'Disabled'}
											</StatusBadge>
											<StatusBadge
												tone={
													tool.inferredRisk === MCPToolRisk.Read
														? 'success'
														: tool.inferredRisk === MCPToolRisk.Write
															? 'warning'
															: 'error'
												}
											>
												{getMCPToolRiskLabel(tool.inferredRisk)}
											</StatusBadge>
										</>
									}
									metadata={
										<>
											<MetadataPill label="Approval">{getMCPApprovalRuleLabel(tool.approvalRule)}</MetadataPill>
											<MetadataPill label="Execution">{getMCPExecutionModeLabel(tool.executionMode)}</MetadataPill>
											{tool.app?.resourceUri ? <MetadataPill label="App">Configured</MetadataPill> : null}
										</>
									}
								>
									<div className="mt-3 grid gap-3 xl:grid-cols-2">
										<MCPToolSchemaSource tool={tool} kind="input" />
										<MCPToolSchemaSource tool={tool} kind="output" />
									</div>
								</ManagementItemCard>
							))}
							{data.tools.length === 0 ? (
								<div className="border-base-content/10 rounded-2xl border py-6 text-center text-sm">
									No tools discovered.
								</div>
							) : null}
						</div>
					</div>

					<div>
						<h4 className="mb-2 text-sm font-semibold">Resources ({data.resources.length})</h4>
						<div className="space-y-3">
							{data.resources.map(resource => (
								<>
									<ManagementItemCard
										key={`${resource.server}:${resource.uri}:${resource.digest ?? ''}`}
										title={resource.displayName || resource.name || resource.uri}
										subtitle={resource.uri}
										description={resource.description}
										metadata={
											<>
												<MetadataPill label="MIME">{resource.mimeType || 'Unknown'}</MetadataPill>
												{resource.size !== undefined ? <MetadataPill label="Size">{resource.size}</MetadataPill> : null}
											</>
										}
									/>
									<MCPResourceSource server={server.runtimeServerID} resource={resource} />
								</>
							))}
							{data.resources.length === 0 ? (
								<div className="border-base-content/10 rounded-2xl border py-6 text-center text-sm">
									No resources discovered.
								</div>
							) : null}
						</div>
					</div>

					<div>
						<h4 className="mb-2 text-sm font-semibold">Resource Templates ({data.resourceTemplates.length})</h4>
						<div className="space-y-3">
							{data.resourceTemplates.map(template => (
								<ManagementItemCard
									key={`${template.server}:${template.uriTemplate}:${template.digest ?? ''}`}
									title={template.displayName || template.name || template.uriTemplate}
									subtitle={template.uriTemplate}
									description={template.description}
									metadata={
										<>
											<MetadataPill label="MIME">{template.mimeType || 'Unknown'}</MetadataPill>
											<ArgumentSummary arguments={template.arguments} />
										</>
									}
								/>
							))}
							{data.resourceTemplates.length === 0 ? (
								<div className="border-base-content/10 rounded-2xl border py-6 text-center text-sm">
									No resource templates discovered.
								</div>
							) : null}
						</div>
					</div>

					<div>
						<h4 className="mb-2 text-sm font-semibold">Prompts ({data.prompts.length})</h4>
						<div className="space-y-3">
							{data.prompts.map(prompt => (
								<ManagementItemCard
									key={`${prompt.server}:${prompt.promptName}:${prompt.digest ?? ''}`}
									title={prompt.displayName || prompt.promptName}
									subtitle={prompt.promptName}
									description={prompt.description}
									metadata={<ArgumentSummary arguments={prompt.arguments} />}
								/>
							))}
							{data.prompts.length === 0 ? (
								<div className="border-base-content/10 rounded-2xl border py-6 text-center text-sm">
									No prompts discovered.
								</div>
							) : null}
						</div>
					</div>
				</div>
			</ModalSection>
		</ManagementDetailsModal>
	);
}

export function MCPServerDetailsModal(props: MCPServerDetailsModalProps) {
	if (!props.isOpen || !props.plugin || !props.server) {
		return null;
	}

	return (
		<MCPServerDetailsModalContent
			key={`${props.server.ref.rootID}:${props.server.ref.artifactID}:${props.server.artifact.revision}`}
			onClose={props.onClose}
			plugin={props.plugin}
			server={props.server}
			runtime={props.runtime}
			authHealth={props.authHealth}
		/>
	);
}
