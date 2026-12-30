import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { ResolvedToolView, ToolView } from '@/appsdk/tools/spec/tool';
import type {
	UISelectedToolStoreChoice,
	UIToolCatalogEntry,
	UIToolSelection,
	UIToolStoreChoice,
} from '@/appsdk/tools/spec/ui_tool';
import { ToolImplType, ToolStoreChoiceType } from '@/appsdk/tools/spec/tool';

import { toolIdentityKey, toolPluginRef } from '@/chats/composer/tools/lib/identity_utils';

function toolChoiceType(tool: ToolView): ToolStoreChoiceType {
	return tool.implementation.kind === ToolImplType.Go
		? ToolStoreChoiceType.Function
		: (tool.implementation.sdkToolType ?? ToolStoreChoiceType.Function);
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
		displayName: tool.displayName || tool.name,
		description: tool.description,
		toolVersion: tool.version,
		artifactRevision: tool.artifact.revision,
		definitionDigest: tool.definitionDigest,
		pluginRef: item.pluginRef,
		pluginName: item.pluginName,
	};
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
		displayName: tool.displayName || tool.name,
		description: tool.description,
		toolVersion: tool.version,
		artifactRevision: tool.artifact.revision,
		definitionDigest: tool.definitionDigest,
		pluginRef: toolPluginRef(resolved.plugin),
		pluginName: resolved.plugin.displayName || resolved.plugin.name,
	};
}

/** Editor selection to frontend choice. */
export function uiToolChoiceToToolStoreChoice(att: UISelectedToolStoreChoice): UIToolStoreChoice {
	return {
		choiceID: att.choiceID,
		target: att.target,
		autoExecute: att.autoExecute,
		userArgSchemaInstance: att.userArgSchemaInstance,
		toolType: att.toolType,
		implementationKind: att.implementationKind,
		sdkType: att.sdkType,
		displayName: att.displayName,
		description: att.description,
		toolVersion: att.toolVersion,
		artifactRevision: att.artifactRevision,
		definitionDigest: att.definitionDigest,
		pluginRef: att.pluginRef,
		pluginName: att.pluginName,
	};
}

export function dedupeToolChoices<T extends UIToolSelection>(choices: T[]): T[] {
	const output: T[] = [];
	const seen = new Set<string>();

	for (const choice of choices ?? []) {
		const key = toolIdentityKey(choice.target);
		if (!seen.has(key)) {
			seen.add(key);
			output.push(choice);
		}
	}
	return output;
}
