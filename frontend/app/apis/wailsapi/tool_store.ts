import type { CapabilityTarget as WailsCapabilityTarget } from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition/models';
import {
	artifactFromWails,
	capabilityTargetFromWails,
	pluginListItemFromWails,
	pluginViewFromWails,
	toolListItemFromWails,
} from '@/apis/wailsapi/list_item_projection';
import { enumFromWails, fromWails, jsonSchemaFromWails, toWails } from '@/apis/wailsapi/transport';
import {
	GetTool,
	GetToolPlugin,
	ListPluginTools,
	ListToolPlugins,
	MapToolTarget,
	ResolveToolTarget,
	SetToolEnabled,
	SetToolPluginEnabled,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/toolstorewrapper';

import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/artifacts/plugin';
import type { IToolStoreAPI } from '@/appsdk/tools/old_tool_app_interface';
import type { ResolvedToolView, ToolImplementationView, ToolListItem, ToolView } from '@/appsdk/tools/tool';
import { CapabilityTargetForm } from '@/appsdk/artifacts/artifact';
import { ToolImplType, ToolStoreChoiceType } from '@/appsdk/tools/tool';

function toolViewFromWails(value: unknown, operation: string): ToolView {
	const tool = value as ToolView & Record<string, unknown>;
	const implementation = tool.implementation as ToolImplementationView & Record<string, unknown>;
	const kind = enumFromWails(implementation.kind, ToolImplType, `${operation}.implementation.kind`);

	artifactFromWails(tool.artifact, `${operation}.artifact`);
	if (kind === ToolImplType.SDK && implementation.sdkToolType !== null && implementation.sdkToolType !== undefined) {
		implementation.sdkToolType = enumFromWails(
			implementation.sdkToolType,
			ToolStoreChoiceType,
			`${operation}.implementation.sdkToolType`
		);
	}

	tool.inputSchema = jsonSchemaFromWails(tool.inputSchema, `${operation}.inputSchema`);

	if (tool.userArgSchema !== null && tool.userArgSchema !== undefined) {
		tool.userArgSchema = jsonSchemaFromWails(tool.userArgSchema, `${operation}.userArgSchema`);
	}

	if (tool.outputSchema !== null && tool.outputSchema !== undefined) {
		tool.outputSchema = jsonSchemaFromWails(tool.outputSchema, `${operation}.outputSchema`);
	}

	return tool;
}

function resolvedToolViewFromWails(value: unknown, operation: string): ResolvedToolView {
	const resolved = value as ResolvedToolView;
	toolViewFromWails(resolved.tool, `${operation}.tool`);
	pluginViewFromWails(resolved.plugin, `${operation}.plugin`);
	return resolved;
}

function capabilityTargetToWails(target: CapabilityTarget): WailsCapabilityTarget {
	if (target.form !== CapabilityTargetForm.Artifact) {
		throw new Error('ResolveToolTarget supports only Artifact capability targets.');
	}

	if (!target.artifact) {
		throw new Error('Artifact capability target has no Artifact reference.');
	}

	return toWails<WailsCapabilityTarget>(target);
}

export class WailsToolStoreAPI implements IToolStoreAPI {
	async listToolPlugins(): Promise<PluginListItem[]> {
		const plugins = fromWails<PluginListItem[]>(await ListToolPlugins());
		plugins.forEach((plugin, index) => pluginListItemFromWails(plugin, `ListToolPlugins[${index}]`));
		return plugins;
	}

	async getToolPlugin(plugin: ArtifactRef): Promise<PluginView> {
		return pluginViewFromWails(await GetToolPlugin(plugin as Parameters<typeof GetToolPlugin>[0]), 'GetToolPlugin');
	}

	async listPluginTools(plugin: ArtifactRef): Promise<ToolListItem[]> {
		const tools = fromWails<ToolListItem[]>(await ListPluginTools(plugin as Parameters<typeof ListPluginTools>[0]));
		tools.forEach((tool, index) => toolListItemFromWails(tool, `ListPluginTools[${index}]`));
		return tools;
	}

	async getTool(tool: ArtifactRef): Promise<ToolView> {
		return toolViewFromWails(await GetTool(tool as Parameters<typeof GetTool>[0]), 'GetTool');
	}

	async setToolEnabled(tool: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<ToolView> {
		return toolViewFromWails(
			await SetToolEnabled(tool as Parameters<typeof SetToolEnabled>[0], expectedRevision, enabled),
			'SetToolEnabled'
		);
	}

	async setToolPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView> {
		return pluginViewFromWails(
			await SetToolPluginEnabled(plugin as Parameters<typeof SetToolPluginEnabled>[0], expectedRevision, enabled),
			'SetToolPluginEnabled'
		);
	}

	async mapToolTarget(tool: ArtifactRef): Promise<CapabilityTarget> {
		return capabilityTargetFromWails(await MapToolTarget(tool as Parameters<typeof MapToolTarget>[0]), 'MapToolTarget');
	}

	async resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView> {
		return resolvedToolViewFromWails(await ResolveToolTarget(capabilityTargetToWails(target)), 'ResolveToolTarget');
	}
}
