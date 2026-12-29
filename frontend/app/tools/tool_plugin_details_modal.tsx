import type { PluginListItem } from '@/appsdk/artifacts/spec/plugin';
import { ManagementDetailsModal } from '@/appsdk/app/components/patterns/details_modal';
import { ManagementInfoGrid } from '@/appsdk/app/components/patterns/info/grid';
import { ManagementInfoRow } from '@/appsdk/app/components/patterns/info/row';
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
		<ManagementDetailsModal
			isOpen={isOpen}
			onClose={onClose}
			title="Tool Plugin Details"
			modalKey={`tool-plugin:${plugin.ref.rootID}:${plugin.ref.artifactID}:${plugin.revision}`}
		>
			<ManagementInfoGrid>
				<ManagementInfoRow label="Display name">{plugin.displayName || plugin.name}</ManagementInfoRow>
				<ManagementInfoRow label="Built-in">{plugin.builtIn ? 'Yes' : 'No'}</ManagementInfoRow>
				<ManagementInfoRow label="Enabled">{plugin.enabled ? 'Yes' : 'No'}</ManagementInfoRow>
				<ManagementInfoRow label="Description">
					<span className="whitespace-pre-wrap">{plugin.description || '—'}</span>
				</ManagementInfoRow>
			</ManagementInfoGrid>

			<PluginSource
				label="tool plugin YAML"
				pluginName={plugin.name}
				load={() => toolManagementAPI.getToolPlugin(plugin.ref)}
			/>
		</ManagementDetailsModal>
	);
}
