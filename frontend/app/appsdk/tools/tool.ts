import type { ArtifactRef, ArtifactState, StoreArtifact } from '@/appsdk/artifacts/artifact';
import type { PluginView } from '@/appsdk/artifacts/plugin';
import type { JSONObject } from '@/appsdk/jsonschema/json';
import { ToolType } from '@/appsdk/models/inference';

export interface AttachedToolArgsTarget {
	kind: 'attached';
	selectionID: string;
}

export interface ConversationToolArgsTarget {
	kind: 'conversation';
	key: string;
}

export interface WebSearchToolArgsTarget {
	kind: 'webSearch';
}

export type ToolArgsTarget = AttachedToolArgsTarget | ConversationToolArgsTarget | WebSearchToolArgsTarget;

export enum ToolImplType {
	Go = 'go',
	SDK = 'sdk',
}

/**
 * Matches the supported backend SDK tool types.
 * Go tools are advertised to inference as Function.
 */
export enum ToolStoreChoiceType {
	Function = 'function',
	Custom = 'custom',
	WebSearch = 'webSearch',
}

export function toolStoreChoiceTypeFromInference(type: ToolType): ToolStoreChoiceType {
	switch (type) {
		case ToolType.Function:
			return ToolStoreChoiceType.Function;
		case ToolType.Custom:
			return ToolStoreChoiceType.Custom;
		case ToolType.WebSearch:
			return ToolStoreChoiceType.WebSearch;
	}
}

export type ToolJSONSchema = JSONObject | boolean;

/**
 * Exact generated DTO shape. The backend always supplies the fields needed
 * for its selected kind, but Wails models them as optional properties.
 */
export interface ToolImplementationView {
	kind: ToolImplType;
	function?: string;
	/**
	 * Backend-owned SDK identifier. It intentionally remains a string because
	 * provider SDK registrations are backend-extensible.
	 */
	sdkType?: string;
	sdkToolType?: ToolStoreChoiceType;
}

export interface ToolView {
	artifact: StoreArtifact;
	definitionDigest: string;
	name: string;
	version: string;
	displayName: string;
	description?: string;
	tags?: string[];
	autoExecute: boolean;
	builtIn: boolean;

	inputSchema: ToolJSONSchema;
	userArgSchema?: ToolJSONSchema;
	outputSchema?: ToolJSONSchema;

	implementation: ToolImplementationView;
}

export interface ResolvedToolView {
	tool: ToolView;
	plugin: PluginView;
}

/**
 * Exact frontend projection of generated `tool.ToolListItem`.
 */
export interface ToolListItem {
	ref: ArtifactRef;
	name: string;
	displayName: string;
	description?: string;
	state: ArtifactState;
	enabled: boolean;
	revision: number;
	definitionDigest?: string;
	builtIn: boolean;
}

export function toolListItemFromView(tool: ToolView): ToolListItem {
	return {
		ref: {
			rootID: tool.artifact.rootID,
			artifactID: tool.artifact.id,
		},
		name: tool.name,
		displayName: tool.displayName,
		description: tool.description,
		state: tool.artifact.state,
		enabled: tool.artifact.enabled,
		revision: tool.artifact.revision,
		definitionDigest: tool.definitionDigest,
		builtIn: tool.builtIn,
	};
}
