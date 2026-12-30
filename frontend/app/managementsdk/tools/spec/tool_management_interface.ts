import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/spec/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/artifacts/spec/plugin';

import type { ResolvedToolView, ToolListItem, ToolView } from '@/appsdk/tools/spec/tool';

/**
 * Manages Tool Plugins and Tool enablement.
 */
export interface IToolManagementAPI {
	listToolPlugins(): Promise<PluginListItem[]>;

	getToolPlugin(plugin: ArtifactRef): Promise<PluginView>;

	listPluginTools(plugin: ArtifactRef): Promise<ToolListItem[]>;

	getTool(tool: ArtifactRef): Promise<ToolView>;

	setToolEnabled(tool: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<ToolView>;

	setToolPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;

	mapToolTarget(tool: ArtifactRef): Promise<CapabilityTarget>;

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView>;
}
