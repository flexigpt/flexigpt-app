import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/spec/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/artifacts/spec/plugin';
import type { ResolvedToolView, ToolListItem, ToolView } from '@/appsdk/tools/spec/tool';
import type { IToolAppAPI } from '@/appsdk/tools/spec/tool_app_interface';
import type { UIToolCatalogEntry, UIToolSelection, UIToolStoreChoice } from '@/appsdk/tools/spec/ui_tool';
import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import { toolListItemFromView as rawToolListItemFromView } from '@/appsdk/tools/spec/tool';

import type { IToolManagementAPI } from '@/managementsdk/spec/tools/tool_management_interface';
import type { IToolManagementPageAPI, ToolPluginData } from '@/managementsdk/spec/tools/tool_management_page_interface';

import { mapWithConcurrency, throwIfAborted } from '@/lib/async_utils';
import { getErrorMessage } from '@/lib/error_utils';
import { createSharedAsyncCatalog } from '@/lib/shared_async_catalog';

import * as toolStore from '@/apis/tools/tool_store';

import { uiToolStoreChoiceFromSelection } from '@/chats/composer/tools/lib/tool_choice_utils';
import { toolArtifactRef, toolPluginDisplayName, toolPluginRef } from '@/tools/tool_utils';

/**
 * Management and selection façade for Artifact-backed Tools. Session Runtime
 * owns accepted tool execution and routes prepared Go, MCP, and Skill bindings.
 */
export class ToolManagementAPI implements IToolAppAPI, IToolManagementAPI, IToolManagementPageAPI {
	private readonly composerSelectableToolsCatalog = createSharedAsyncCatalog<UIToolCatalogEntry[]>(() =>
		this.listSelectableToolsUncached()
	);

	listToolPlugins(): Promise<PluginListItem[]> {
		return toolStore.listToolPlugins();
	}

	getToolPlugin(plugin: ArtifactRef): Promise<PluginView> {
		return toolStore.getToolPlugin(plugin);
	}

	listPluginTools(plugin: ArtifactRef): Promise<ToolListItem[]> {
		return toolStore.listPluginTools(plugin);
	}

	getTool(tool: ArtifactRef): Promise<ToolView> {
		return toolStore.getTool(tool);
	}

	async setToolEnabled(tool: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<ToolView> {
		const updated = await toolStore.setToolEnabled(tool, expectedRevision, enabled);
		this.invalidateComposerSelectableTools();
		return updated;
	}

	async setToolPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView> {
		const updated = await toolStore.setToolPluginEnabled(plugin, expectedRevision, enabled);
		this.invalidateComposerSelectableTools();
		return updated;
	}

	async loadManagementPageData(signal: AbortSignal): Promise<ToolPluginData[]> {
		const plugins = await toolStore.listToolPlugins();
		throwIfAborted(signal);

		return plugins
			.map(plugin => ({
				plugin,
				tools: [],
				toolsLoaded: false,
				isLoadingTools: false,
			}))
			.toSorted((left, right) =>
				toolPluginDisplayName(left.plugin).localeCompare(toolPluginDisplayName(right.plugin), undefined, {
					sensitivity: 'base',
				})
			);
	}

	async loadPluginTools(
		plugin: PluginListItem,
		signal: AbortSignal
	): Promise<Pick<ToolPluginData, 'tools' | 'toolsLoaded' | 'toolLoadError'>> {
		try {
			const tools = await toolStore.listPluginTools(toolPluginRef(plugin));
			throwIfAborted(signal);

			return {
				tools,
				toolsLoaded: true,
			};
		} catch (error) {
			throwIfAborted(signal);

			return {
				tools: [],
				toolsLoaded: false,
				toolLoadError: getErrorMessage(error, 'Tools could not be loaded for this Plugin.'),
			};
		}
	}

	listComposerSelectableTools(force = false): Promise<UIToolCatalogEntry[]> {
		return this.composerSelectableToolsCatalog.load(force);
	}

	invalidateComposerSelectableTools(): void {
		this.composerSelectableToolsCatalog.invalidate();
	}

	async refreshToolCatalog(): Promise<void> {
		await this.composerSelectableToolsCatalog.load(true);
	}

	listSelectableTools(signal?: AbortSignal): Promise<UIToolCatalogEntry[]> {
		return this.listSelectableToolsUncached(signal);
	}

	mapToolTarget(tool: ArtifactRef): Promise<CapabilityTarget> {
		return toolStore.mapToolTarget(tool);
	}

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView> {
		return toolStore.resolveToolTarget(target);
	}

	async getToolTarget(target: CapabilityTarget): Promise<ToolView> {
		return (await toolStore.resolveToolTarget(target)).tool;
	}

	async hydrateToolSelection(selection: UIToolSelection): Promise<UIToolStoreChoice> {
		return uiToolStoreChoiceFromSelection(selection, await toolStore.resolveToolTarget(selection.target));
	}

	hydrateToolSelections(selections: UIToolSelection[]): Promise<UIToolStoreChoice[]> {
		return mapWithConcurrency(selections, 4, selection => this.hydrateToolSelection(selection));
	}

	toolListItemFromView(tool: ToolView): ToolListItem {
		return rawToolListItemFromView(tool);
	}

	private async listSelectableToolsUncached(signal?: AbortSignal): Promise<UIToolCatalogEntry[]> {
		const plugins = await toolStore.listToolPlugins();
		if (signal) {
			throwIfAborted(signal);
		}

		const enabledPlugins = plugins.filter(value => value.enabled && value.state === ArtifactState.Available);
		const groups = await mapWithConcurrency(
			enabledPlugins,
			4,
			async plugin => {
				const tools = await toolStore.listPluginTools(toolPluginRef(plugin));

				return tools
					.filter(tool => tool.enabled && tool.state === ArtifactState.Available)
					.map(tool => ({ plugin, tool }));
			},
			signal
		);

		const items = await mapWithConcurrency(
			groups.flat(),
			4,
			async ({ plugin, tool: listed }) => {
				const [tool, target] = await Promise.all([
					toolStore.getTool(toolArtifactRef(listed)),
					toolStore.mapToolTarget(toolArtifactRef(listed)),
				]);

				return {
					target,
					pluginRef: toolPluginRef(plugin),
					pluginName: toolPluginDisplayName(plugin),
					toolDefinition: tool,
				};
			},
			signal
		);

		if (signal) {
			throwIfAborted(signal);
		}

		return items;
	}
}
