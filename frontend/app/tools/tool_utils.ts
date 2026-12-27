import { getUUIDv7 } from '@/lib/uuid_utils';

import type { ArtifactRef, CapabilityTarget } from '@/appsdk/spec/artifacts/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/spec/artifacts/plugin';
import type { ResolvedToolView, ToolListItem, ToolView } from '@/appsdk/spec/tools/tool';
import type { UIToolCatalogEntry, UIToolSelection, UIToolStoreChoice } from '@/appsdk/spec/tools/ui_tool';
import { CapabilityTargetForm } from '@/appsdk/spec/artifacts/artifact';
import { ToolImplType, ToolStoreChoiceType } from '@/appsdk/spec/tools/tool';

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
