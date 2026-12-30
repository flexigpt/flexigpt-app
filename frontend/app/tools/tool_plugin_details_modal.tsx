import { DetailsModal } from '@/appsdk/app/components/patterns/details_modal';
import { InfoGrid } from '@/appsdk/app/components/patterns/info_grid';
import { InfoRow } from '@/appsdk/app/components/patterns/info_row';

import type { PluginListItem } from '@/appsdk/artifacts/spec/plugin';
import { PluginSource } from '@/appsdk/artifacts/components/plugin_source';

import { toolManagementAPI } from '@/managementsdk/app/spec/managementapi';

interface ToolPluginDetailsModalProps {
	isOpen: boolean;
	plugin: PluginListItem | null;
	onClose: () => void;
}

export function ToolPluginDetailsModal({ isOpen, plugin, onClose }: ToolPluginDetailsModalProps) {
	if (!isOpen || !plugin) {
		return null;
	}

	return (
		<DetailsModal
			isOpen={isOpen}
			onClose={onClose}
			title="Tool Plugin Details"
			modalKey={`tool-plugin:${plugin.ref.rootID}:${plugin.ref.artifactID}:${plugin.revision}`}
		>
			<InfoGrid>
				<InfoRow label="Display name">{plugin.displayName || plugin.name}</InfoRow>
				<InfoRow label="Built-in">{plugin.builtIn ? 'Yes' : 'No'}</InfoRow>
				<InfoRow label="Enabled">{plugin.enabled ? 'Yes' : 'No'}</InfoRow>
				<InfoRow label="Description">
					<span className="whitespace-pre-wrap">{plugin.description || '—'}</span>
				</InfoRow>
			</InfoGrid>

			<PluginSource
				label="tool plugin YAML"
				pluginName={plugin.name}
				load={() => toolManagementAPI.getToolPlugin(plugin.ref)}
			/>
		</DetailsModal>
	);
}
