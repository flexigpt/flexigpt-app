import { DetailsModal } from '@/appsdk/app/components/patterns/details_modal';
import { InfoGrid } from '@/appsdk/app/components/patterns/info_grid';
import { InfoRow } from '@/appsdk/app/components/patterns/info_row';

import { ViewArtifactSource } from '@/appsdk/artifacts/components/view_artifact_source';

import type { MCPPluginView } from '@/appsdk/mcps/spec/mcp';

import { mcpManagementAPI } from '@/managementsdk/app/spec/managementapi';

interface MCPPluginDetailsModalProps {
	isOpen: boolean;
	onClose: () => void;
	plugin: MCPPluginView | null;
	serverCount: number;
	serversLoaded: boolean;
}

export function MCPPluginDetailsModal({
	isOpen,
	onClose,
	plugin,
	serverCount,
	serversLoaded,
}: MCPPluginDetailsModalProps) {
	if (!isOpen || !plugin) {
		return null;
	}

	return (
		<DetailsModal
			isOpen={isOpen}
			onClose={onClose}
			title="MCP Plugin Details"
			description={
				serversLoaded ? `${serverCount} configured server${serverCount === 1 ? '' : 's'}` : 'Server contents not loaded'
			}
			modalKey={`mcp-plugin:${plugin.ref.rootID}:${plugin.ref.artifactID}:${plugin.plugin.revision}`}
		>
			<InfoGrid>
				<InfoRow label="Display Name">{plugin.displayName}</InfoRow>
				<InfoRow label="Baseline">{plugin.baseline ? 'Yes' : 'No'}</InfoRow>
				<InfoRow label="Built-in">{plugin.builtIn ? 'Yes' : 'No'}</InfoRow>
				<InfoRow label="Enabled">{plugin.enabled ? 'Yes' : 'No'}</InfoRow>
				<InfoRow label="State">{plugin.plugin.state}</InfoRow>
				<InfoRow label="Servers">{serversLoaded ? serverCount : 'Not loaded'}</InfoRow>
				<InfoRow label="Description">
					<span className="whitespace-pre-wrap">{plugin.description || '—'}</span>
				</InfoRow>
			</InfoGrid>
			<ViewArtifactSource
				label="MCP plugin YAML"
				load={() => mcpManagementAPI.exportMCPPluginSource(plugin.ref)}
				note="This portable Plugin declaration excludes local state, source metadata, revisions, and resolved targets."
			/>
		</DetailsModal>
	);
}
