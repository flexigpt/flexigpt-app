import type { PluginListItem } from '@/appsdk/artifacts/spec/plugin';
import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';

export function canManageSkillPlugin(plugin: PluginListItem): boolean {
	return !plugin.builtIn && (plugin.baseline || plugin.editable);
}

export function canWriteSkillPlugin(plugin: PluginListItem): boolean {
	return canManageSkillPlugin(plugin) && plugin.enabled && plugin.state === ArtifactState.Available;
}
