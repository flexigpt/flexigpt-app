import type { MCPPluginView } from '@/appsdk/mcps/spec/mcp';

import { ManagementArtifactSource } from '@/managementsdk/app/components/managementui/management_artifact_source';
import { ManagementDetailsModal } from '@/managementsdk/app/components/managementui/management_details_modal';
import { ManagementInfoGrid } from '@/managementsdk/app/components/managementui/management_info_grid';
import { ManagementInfoRow } from '@/managementsdk/app/components/managementui/management_info_row';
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
		<ManagementDetailsModal
			isOpen={isOpen}
			onClose={onClose}
			title="MCP Plugin Details"
			description={
				serversLoaded ? `${serverCount} configured server${serverCount === 1 ? '' : 's'}` : 'Server contents not loaded'
			}
			modalKey={`mcp-plugin:${plugin.ref.rootID}:${plugin.ref.artifactID}:${plugin.plugin.revision}`}
		>
			<ManagementInfoGrid>
				<ManagementInfoRow label="Display Name">{plugin.displayName}</ManagementInfoRow>
				<ManagementInfoRow label="Baseline">{plugin.baseline ? 'Yes' : 'No'}</ManagementInfoRow>
				<ManagementInfoRow label="Built-in">{plugin.builtIn ? 'Yes' : 'No'}</ManagementInfoRow>
				<ManagementInfoRow label="Enabled">{plugin.enabled ? 'Yes' : 'No'}</ManagementInfoRow>
				<ManagementInfoRow label="State">{plugin.plugin.state}</ManagementInfoRow>
				<ManagementInfoRow label="Servers">{serversLoaded ? serverCount : 'Not loaded'}</ManagementInfoRow>
				<ManagementInfoRow label="Description">
					<span className="whitespace-pre-wrap">{plugin.description || '—'}</span>
				</ManagementInfoRow>
			</ManagementInfoGrid>
			<ManagementArtifactSource
				label="MCP plugin YAML"
				load={() => mcpManagementAPI.exportMCPPluginSource(plugin.ref)}
				note="This portable Plugin declaration excludes local state, source metadata, revisions, and resolved targets."
			/>
		</ManagementDetailsModal>
	);
}
