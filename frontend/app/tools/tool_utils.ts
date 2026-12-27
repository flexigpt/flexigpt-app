import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/spec/artifacts/plugin';
import type { ToolListItem, ToolView } from '@/appsdk/spec/tools/tool';

export interface ToolPluginData {
	plugin: PluginListItem;
	tools: ToolListItem[];
	toolsLoaded: boolean;
	isLoadingTools: boolean;
	toolLoadError?: string;
}

export function toolArtifactRef(tool: ToolView | ToolListItem): ArtifactRef {
	if ('ref' in tool) {
		return tool.ref;
	}

	return {
		rootID: tool.artifact.rootID,
		artifactID: tool.artifact.id,
	};
}

export function toolPluginRef(plugin: PluginListItem | PluginView): ArtifactRef {
	if ('ref' in plugin) {
		return plugin.ref;
	}

	return {
		rootID: plugin.artifact.rootID,
		artifactID: plugin.artifact.id,
	};
}

export function toolDisplayName(tool: Pick<ToolView | ToolListItem, 'displayName' | 'name'>): string {
	return tool.displayName || tool.name;
}

export function toolPluginDisplayName(plugin: PluginListItem): string {
	return plugin.displayName || plugin.name;
}
