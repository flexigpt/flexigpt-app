import type {
	MCPArgumentDefinition,
	MCPAuthHealth,
	MCPPluginView,
	MCPPromptRef,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimePromptSelection,
	MCPRuntimeResourceTemplateSelection,
	MCPRuntimeServerID,
	MCPServerRuntimeSnapshot,
	MCPServerView,
	MCPToolCapability,
	MCPTransportType,
} from '@/spec/mcp';
import type { UIMCPConversationContext, UIMCPRuntimeToolSelection } from '@/spec/session/ui_mcp';
import { MCPToolExposure } from '@/spec/session/base_mcp';

export interface MCPComposerServerOption {
	plugin: MCPPluginView;
	server: MCPServerView;
	runtimeServerID: MCPRuntimeServerID;
	transport: MCPTransportType;
	runtime?: MCPServerRuntimeSnapshot;
	authHealth?: MCPAuthHealth;

	tools: MCPToolCapability[];
	resources: MCPResourceRef[];
	resourceTemplates: MCPResourceTemplateRef[];
	prompts: MCPPromptRef[];

	discoveryLoaded: boolean;
	discoveryLoading: boolean;
	discoveryError?: string;
}

export interface MCPComposerServerSelection {
	server: MCPRuntimeServerID;
	snapshotDigest?: string;
	toolExposure: MCPToolExposure;
	selectedTools: UIMCPRuntimeToolSelection[];
	selectedResources: MCPResourceRef[];
	selectedResourceTemplates: MCPRuntimeResourceTemplateSelection[];
	selectedPrompts: MCPRuntimePromptSelection[];
	includeServerInstructions?: boolean;
}

/**
 * This mirrors the Session Runtime Agent MCP baseline:
 *
 * - all model-visible server tools are exposed;
 * - no explicit resource or prompt selection is added;
 * - server instructions are included.
 *
 * The Composer uses this only as an inherited projection. It is never sent as
 * a Session `Add` unless the user edits the inherited row.
 */
export function agentBaselineMCPSelection(option: MCPComposerServerOption): MCPComposerServerSelection {
	return {
		server: option.runtimeServerID,
		snapshotDigest: option.runtime?.snapshotDigest,
		toolExposure: MCPToolExposure.All,
		selectedTools: [],
		selectedResources: [],
		selectedResourceTemplates: [],
		selectedPrompts: [],
		includeServerInstructions: true,
	};
}

export interface UseComposerMCPResult {
	options: MCPComposerServerOption[];
	loading: boolean;
	error?: string;
	selectedByServerKey: Record<string, MCPComposerServerSelection>;
	mcpContext?: UIMCPConversationContext;
	selectedServerCount: number;
	selectedToolCount: number;
	selectedResourceCount: number;
	selectedPromptCount: number;
	requiredArgumentMissingCount: number;
	argumentsBlocked: boolean;

	refreshAll: () => Promise<void>;
	refreshRuntimeStates: () => Promise<void>;
	refreshServer: (server: MCPRuntimeServerID) => Promise<void>;
	ensureDiscoveryLoaded: (server: MCPRuntimeServerID) => Promise<void>;
	prepareForSubmit: () => Promise<UIMCPConversationContext | undefined>;

	connectServer: (server: MCPRuntimeServerID) => Promise<void>;
	disconnectServer: (server: MCPRuntimeServerID) => Promise<void>;
	cancelOAuth: (server: MCPRuntimeServerID) => Promise<void>;
	openAuthURL: (url: string) => void;

	setServerSelected: (
		option: MCPComposerServerOption,
		selected: boolean,
		fallbackSelection?: MCPComposerServerSelection
	) => void;
	ensureServerSelected: (server: MCPRuntimeServerID) => Promise<boolean>;
	setToolExposure: (
		server: MCPRuntimeServerID,
		exposure: MCPToolExposure,
		fallbackSelection?: MCPComposerServerSelection
	) => void;
	setIncludeServerInstructions: (
		server: MCPRuntimeServerID,
		include: boolean,
		fallbackSelection?: MCPComposerServerSelection
	) => void;
	toggleTool: (tool: MCPToolCapability, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => void;
	toggleResource: (resource: MCPResourceRef, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => void;
	toggleResourceTemplate: (
		template: MCPResourceTemplateRef,
		selected: boolean,
		fallbackSelection?: MCPComposerServerSelection
	) => void;
	togglePrompt: (prompt: MCPPromptRef, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => void;
	setResourceTemplateArgumentValue: (
		server: MCPRuntimeServerID,
		uriTemplate: string,
		argumentName: string,
		value: string,
		fallbackSelection?: MCPComposerServerSelection
	) => void;
	setPromptArgumentValue: (
		server: MCPRuntimeServerID,
		promptName: string,
		argumentName: string,
		value: string,
		fallbackSelection?: MCPComposerServerSelection
	) => void;
	clear: () => void;
	restoreContext: (context?: UIMCPConversationContext) => void;
}

export function mcpServerKey(server: MCPRuntimeServerID): string {
	return server;
}

export function mcpToolKey(tool: Pick<MCPToolCapability | UIMCPRuntimeToolSelection, 'server' | 'toolName'>): string {
	return `${mcpServerKey(tool.server)}::${tool.toolName}`;
}

export function mcpResourceKey(resource: Pick<MCPResourceRef, 'server' | 'uri'>): string {
	return `${mcpServerKey(resource.server)}::${resource.uri}`;
}

export function mcpResourceTemplateKey(template: Pick<MCPResourceTemplateRef, 'server' | 'uriTemplate'>): string {
	return `${mcpServerKey(template.server)}::${template.uriTemplate}`;
}

export function mcpPromptKey(prompt: Pick<MCPPromptRef, 'server' | 'promptName'>): string {
	return `${mcpServerKey(prompt.server)}::${prompt.promptName}`;
}

export function normalizeMCPArgumentDefinitions(
	args?: Record<string, MCPArgumentDefinition | string>
): MCPArgumentDefinition[] {
	if (!args) {
		return [];
	}

	return Object.entries(args)
		.map(([key, value]) => {
			if (typeof value === 'string') {
				return {
					name: key,
					description: value,
					required: false,
				} satisfies MCPArgumentDefinition;
			}

			return Object.assign({}, value, {
				name: value.name || key,
				required: Boolean(value.required),
			}) satisfies MCPArgumentDefinition;
		})
		.filter(arg => arg.name.trim().length > 0)
		.toSorted((a, b) => a.name.localeCompare(b.name));
}

export function countMissingRequiredMCPArguments(
	items: Array<{
		arguments?: Record<string, MCPArgumentDefinition | string>;
		argumentValues?: Record<string, string>;
	}>
): number {
	let count = 0;

	for (const item of items) {
		for (const arg of normalizeMCPArgumentDefinitions(item.arguments)) {
			if (!arg.required) {
				continue;
			}
			if (!item.argumentValues?.[arg.name]?.trim()) {
				count++;
			}
		}
	}

	return count;
}

export function mcpSelectionToContext(
	selectedByServerKey: Record<string, MCPComposerServerSelection>
): UIMCPConversationContext | undefined {
	const selections = Object.values(selectedByServerKey);
	if (selections.length === 0) {
		return undefined;
	}

	const servers = selections.map(selection => ({
		server: selection.server,
		snapshotDigest: selection.snapshotDigest,
		toolExposure: selection.toolExposure,
		selectedTools:
			selection.toolExposure !== MCPToolExposure.None && selection.selectedTools.length > 0
				? selection.selectedTools.map(tool =>
						Object.assign({}, tool, {
							server: tool.server ?? selection.server,
						})
					)
				: undefined,
		includeServerInstructions: selection.includeServerInstructions,
	}));

	const resources = selections.flatMap(selection => selection.selectedResources);
	const resourceTemplates = selections.flatMap(selection => selection.selectedResourceTemplates);
	const prompts = selections.flatMap(selection => selection.selectedPrompts);

	return {
		servers,
		resources: resources.length > 0 ? resources : undefined,
		resourceTemplates: resourceTemplates.length > 0 ? resourceTemplates : undefined,
		prompts: prompts.length > 0 ? prompts : undefined,
	};
}

export function mcpContextToSelectionMap(
	context?: UIMCPConversationContext
): Record<string, MCPComposerServerSelection> {
	if (!context) {
		return {};
	}

	const out: Record<string, MCPComposerServerSelection> = {};

	for (const server of context.servers ?? []) {
		const key = mcpServerKey(server.server);
		out[key] = {
			server: server.server,
			snapshotDigest: server.snapshotDigest,
			toolExposure: server.toolExposure,
			selectedTools: (server.selectedTools ?? []).map(tool =>
				Object.assign({}, tool, {
					server: tool.server ?? server.server,
				})
			),
			selectedResources: [],
			selectedResourceTemplates: [],
			selectedPrompts: [],
			includeServerInstructions: server.includeServerInstructions,
		};
	}

	for (const resource of context.resources ?? []) {
		const key = mcpServerKey(resource.server);

		if (!out[key]) {
			out[key] = {
				server: resource.server,
				toolExposure: MCPToolExposure.None,
				selectedTools: [],
				selectedResources: [],
				selectedResourceTemplates: [],
				selectedPrompts: [],
			};
		}
		out[key].selectedResources.push(resource);
	}

	for (const template of context.resourceTemplates ?? []) {
		const key = mcpServerKey(template.server);
		if (!out[key]) {
			out[key] = {
				server: template.server,
				toolExposure: MCPToolExposure.None,
				selectedTools: [],
				selectedResources: [],
				selectedResourceTemplates: [],
				selectedPrompts: [],
			};
		}
		out[key].selectedResourceTemplates.push(template);
	}

	for (const prompt of context.prompts ?? []) {
		const key = mcpServerKey(prompt.server);
		if (!out[key]) {
			out[key] = {
				server: prompt.server,
				toolExposure: MCPToolExposure.None,
				selectedTools: [],
				selectedResources: [],
				selectedResourceTemplates: [],
				selectedPrompts: [],
			};
		}
		out[key].selectedPrompts.push(prompt);
	}

	return out;
}
