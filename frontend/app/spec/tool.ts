import type { ArtifactRef, ArtifactState, CapabilityTarget, StoreArtifact } from '@/spec/artifact';
import type { PluginView } from '@/spec/plugin';
import { ToolType } from '@/spec/inference';

import type { JSONObject, JSONRawString } from '@/lib/jsonschema_utils';

export type ToolArgsTarget =
	{ kind: 'attached'; selectionID: string } | { kind: 'conversation'; key: string } | { kind: 'webSearch' };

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

/**
 * Frontend-only composer selection.
 *
 * This is not `basesession.ToolSelection`.
 */
export interface UIToolSelection {
	choiceID: string;
	target: CapabilityTarget;
	autoExecute: boolean;
	userArgSchemaInstance?: JSONRawString;
}

/** UI-only diagnostic. The original selection remains available for inspection. */
export interface UIToolSelectionIssue {
	selection: UIToolSelection;
	message: string;
}

/**
 * Frontend-only metadata accompanying a `UIToolSelection`.
 * Obtain this metadata from the Tool aggregate, never by decoding target.
 */
export interface UIToolStoreChoice extends UIToolSelection {
	toolType: ToolStoreChoiceType;
	implementationKind: ToolImplType;
	sdkType?: string;

	displayName?: string;
	description?: string;
	toolVersion?: string;

	artifactRevision?: number;
	definitionDigest?: string;
	pluginRef?: ArtifactRef;
	pluginName?: string;
}

export interface UISelectedToolStoreChoice extends UIToolStoreChoice {
	selectionID: string;
}

/**
 * Frontend-only composer catalog entry hydrated from raw `ToolListItem`,
 * `GetTool`, and `MapToolTarget`.
 */
export interface UIToolCatalogEntry {
	target: CapabilityTarget;
	pluginRef: ArtifactRef;
	pluginName: string;
	toolDefinition: ToolView;
}

/**
 * Frontend rendering payload.
 *
 * This deliberately differs from backend `inference.ToolOutputItemUnion`.
 */
export enum UIToolOutputKind {
	None = 'none',
	Text = 'text',
	Image = 'image',
	File = 'file',
}

interface UIToolOutputFile {
	fileName: string;
	fileMIME: string;
	fileData: string;
}

interface UIToolOutputImage {
	detail: string;
	imageName: string;
	imageMIME: string;
	imageData: string;
}

interface UIToolOutputText {
	text: string;
}

export interface UIToolOutputUnion {
	kind: UIToolOutputKind;
	textItem?: UIToolOutputText;
	imageItem?: UIToolOutputImage;
	fileItem?: UIToolOutputFile;
}

export interface UIToolUserArgsStatus {
	hasSchema: boolean;
	requiredKeys: string[];
	missingRequired: string[];
	isInstancePresent: boolean;
	isInstanceJSONValid: boolean;
	isSatisfied: boolean;
}
