import { mapWithConcurrency, throwIfAborted } from '@/lib/async_utils';
import { getErrorMessage } from '@/lib/error_utils';
import { createSharedAsyncCatalog } from '@/lib/shared_async_catalog';
import { getUUIDv7 } from '@/lib/uuid_utils';

import * as toolStore from '@/apis/tools/tool_store';

import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/artifacts/plugin';
import type { ResolvedToolView, ToolListItem, ToolView } from '@/appsdk/tools/tool';
import type { IToolAppAPI } from '@/appsdk/tools/tool_app_interface';
import type { IToolManagementAPI } from '@/appsdk/tools/tool_management_interface';
import type { IToolManagementPageAPI } from '@/appsdk/tools/tool_management_page_interface';
import type { UIToolCatalogEntry, UIToolSelection, UIToolStoreChoice } from '@/appsdk/uispec/ui_tool';
import { ArtifactState, CapabilityTargetForm } from '@/appsdk/artifacts/artifact';
import {
	toolListItemFromView as rawToolListItemFromView,
	ToolImplType,
	ToolStoreChoiceType,
} from '@/appsdk/tools/tool';

export interface ToolPluginData {
	plugin: PluginListItem;
	tools: ToolListItem[];
	toolsLoaded: boolean;
	isLoadingTools: boolean;
	toolLoadError?: string;
}

export function toolIdentityKey(target: CapabilityTarget): string {
	if (target.form === CapabilityTargetForm.Artifact) {
		if (!target.artifact) {
			throw new Error(`Artifact target ${target.name} has no Artifact reference.`);
		}

		return JSON.stringify(['artifact', target.artifact.rootID, target.artifact.artifactID, target.type, target.name]);
	}

	return JSON.stringify([
		'direct',
		target.providerIdentity ?? '',
		target.providerLocalID ?? '',
		target.type,
		target.name,
	]);
}

/** Formats provider-facing tool names, not mapped target identifiers. */
export function getPrettyToolName(name: string): string {
	if (!name) {
		return 'Tool';
	}
	let base = name;
	if (base.includes('/')) {
		base = base.split('/').at(-1) || base;
	}
	if (base.includes('@')) {
		base = base.split('@')[0] || base;
	}
	return base.replaceAll(/[-_]/g, ' ');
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

export function toolArtifactKey(ref: ArtifactRef): string {
	return JSON.stringify([ref.rootID, ref.artifactID]);
}

export function toolDisplayName(tool: Pick<ToolView | ToolListItem, 'displayName' | 'name'>): string {
	return tool.displayName || tool.name;
}

export function toolPluginDisplayName(plugin: PluginListItem): string {
	return plugin.displayName || plugin.name;
}

function toolChoiceType(tool: ToolView): ToolStoreChoiceType {
	return tool.implementation.kind === ToolImplType.Go
		? ToolStoreChoiceType.Function
		: (tool.implementation.sdkToolType ?? ToolStoreChoiceType.Function);
}

export function uiToolStoreChoiceFromSelection(
	selection: UIToolSelection,
	resolved: ResolvedToolView
): UIToolStoreChoice {
	const tool = resolved.tool;

	return {
		choiceID: selection.choiceID,
		target: selection.target,
		autoExecute: selection.autoExecute,
		userArgSchemaInstance: selection.userArgSchemaInstance,
		toolType: toolChoiceType(tool),
		implementationKind: tool.implementation.kind,
		sdkType: tool.implementation.kind === ToolImplType.SDK ? tool.implementation.sdkType : undefined,
		displayName: toolDisplayName(tool),
		description: tool.description,
		toolVersion: tool.version,
		artifactRevision: tool.artifact.revision,
		definitionDigest: tool.definitionDigest,
		pluginRef: toolPluginRef(resolved.plugin),
		pluginName: resolved.plugin.displayName || resolved.plugin.name,
	};
}

export function uiToolChoiceFromCatalogEntry(
	item: UIToolCatalogEntry,
	autoExecute = item.toolDefinition.autoExecute
): UIToolStoreChoice {
	const tool = item.toolDefinition;

	return {
		choiceID: getUUIDv7(),
		target: item.target,
		autoExecute: tool.implementation.kind === ToolImplType.Go && autoExecute,
		toolType: toolChoiceType(tool),
		implementationKind: tool.implementation.kind,
		sdkType: tool.implementation.kind === ToolImplType.SDK ? tool.implementation.sdkType : undefined,
		displayName: toolDisplayName(tool),
		description: tool.description,
		toolVersion: tool.version,
		artifactRevision: tool.artifact.revision,
		definitionDigest: tool.definitionDigest,
		pluginRef: item.pluginRef,
		pluginName: item.pluginName,
	};
}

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
