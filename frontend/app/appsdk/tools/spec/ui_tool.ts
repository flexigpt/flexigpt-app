import type { JSONRawString } from '@/appsdk/app/lib/jsonschema';

import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/spec/artifact';

import type {
	UIMCPAppRenderTarget,
	UIMCPRuntimeToolSelection,
	UIMCPToolAppRenderInfo,
} from '@/appsdk/mcps/spec/ui_mcp';

import type { WebSearchToolCallItemUnion, WebSearchToolOutputItemUnion } from '@/appsdk/models/spec/inference';

import type { ModelOperationID, SessionID, TurnID, WaitID } from '@/appsdk/sessions/spec/base_core';
import type { SessionToolCallSource, SessionToolCallState } from '@/appsdk/sessions/spec/base_tool';
import type { WorkflowResponseTarget } from '@/appsdk/sessions/spec/workflow';

import type { ToolImplType, ToolStoreChoiceType, ToolView } from '@/appsdk/tools/spec/tool';
import type { ToolOutputFile, ToolOutputImage, ToolOutputText } from '@/appsdk/tools/spec/tool_output';
import { ToolOutputKind } from '@/appsdk/tools/spec/tool_output';

export enum UIToolCallStatus {
	Pending = 'pending',
	Running = 'running',
	Succeeded = 'succeeded',
	Failed = 'failed',
	Discarded = 'discarded',
	Blocked = 'blocked',
	Uncertain = 'uncertain',
	Waiting = 'waiting',
	Cancelled = 'cancelled',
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
 * UI output kinds use the exact backend-neutral tool output kind values.
 *
 * Existing imports retain enum-style value access and the same string values.
 */
export { ToolOutputKind as UIToolOutputKind };

type UIToolOutputText = ToolOutputText;

type UIToolOutputFile = Omit<ToolOutputFile, 'fileData'> & {
	fileData?: string;
	fileURL?: string;
};

type UIToolOutputImage = Omit<ToolOutputImage, 'detail' | 'imageData'> & {
	detail: string;
	imageData?: string;
	imageURL?: string;
};

/**
 * Frontend rendering payload.
 *
 * Backend output is assignable to this type. This remains a separate UI
 * contract because UI-created outputs can use imageURL or fileURL instead of
 * carrying base64 data.
 */
export interface UIToolOutputUnion {
	kind: ToolOutputKind;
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

interface UISessionToolCallOwner {
	sessionID: SessionID;
	turnID: TurnID;
}

export interface UISessionToolCallActions {
	canExecute: boolean;
	canRetry: boolean;
	canSkip: boolean;
	canUseError: boolean;
	reason?: string;
}

/**
 * UI representation of a tool call (for chips).
 * `type` is the inference ToolType (`function` | `custom` | `webSearch`),
 * but kept as string here to avoid a circular import.
 */
export interface UIToolCall {
	id: string;
	callID: string;
	name: string;
	displayName?: string;
	description?: string;
	arguments?: string;
	webSearchToolCallItems?: WebSearchToolCallItemUnion[];
	type: ToolStoreChoiceType;
	choiceID: string;
	status: UIToolCallStatus;
	sessionState?: SessionToolCallState;
	responseTarget?: WorkflowResponseTarget;
	sessionOwner?: UISessionToolCallOwner;
	sessionActions?: UISessionToolCallActions;
	providerManaged?: boolean;
	consumedByOperationID?: ModelOperationID;
	waitID?: WaitID;
	source?: SessionToolCallSource;
	/**
	 * Optional. Some tool calls are injected at runtime (e.g. skills-*) and do not
	 * correspond to a stored UIToolSelection.
	 */
	/**
	 * Session Runtime-owned execution preference for this proposed call.
	 * This is distinct from frontend-only tool picker state and is projected
	 * directly from SessionToolCall.automatic.
	 */
	automatic?: boolean;

	toolStoreChoice?: UIToolStoreChoice;

	/** Original selection, including when its current Tool metadata is unavailable. */
	toolSelection?: UIToolSelection;

	/**
	 * Optional MCP identity for dynamically hydrated MCP tool calls.
	 * Static FlexiGPT tools use `toolStoreChoice`; MCP tools use this.
	 */
	mcpToolSelection?: UIMCPRuntimeToolSelection;

	/**
	 * UI-only hydration flag.
	 * Restored tool calls from persisted history should be shown and remain
	 * manually runnable, but must not enter the auto-exec / auto-submit flow
	 * just because the underlying tool choice has autoExecute=true.
	 */
	suppressAutoExecute?: boolean;

	errorMessage?: string;
}

export interface UIToolOutput {
	id: string;
	callID: string;
	/** Local inspection identity for a result not yet published in history. */
	responseTarget?: WorkflowResponseTarget;
	name: string;
	displayName?: string;
	description?: string;

	/**
	 * Runtime-only MCP App protocol tool name.
	 *
	 * This field is not user-facing. Normal chat UI must use `displayName`
	 * and must never render this value.
	 */
	appToolName?: string;

	type: ToolStoreChoiceType;
	choiceID: string;

	/**
	 * Optional for the same reason as UIToolCall.toolStoreChoice.
	 * For regular tool-store tools we typically hydrate this.
	 */
	toolStoreChoice?: UIToolStoreChoice;
	/** Original selection retained independently of current metadata availability. */
	toolSelection?: UIToolSelection;
	/**
	 * Optional MCP identity for dynamically executed MCP tool outputs.
	 */
	mcpToolSelection?: UIMCPRuntimeToolSelection;
	/**
	 * Optional MCP Apps render info for tool calls that produced a UI resource.
	 */
	mcpApp?: UIMCPToolAppRenderInfo;

	/**
	 * Session-scoped route for an MCP App created by this Tool result.
	 * Unlike mcpApp metadata, this identifies the authoritative Session Runtime
	 * command boundary for resource reads, app tools, and staged context.
	 */
	sessionApp?: UIMCPAppRenderTarget;

	/** Short human-readable label used in chips. */
	summary: string;
	toolOutputs?: UIToolOutputUnion[];
	webSearchToolOutputItems?: WebSearchToolOutputItemUnion[];

	isError?: boolean;
	isSkipped?: boolean;
	isUncertain?: boolean;
	source?: SessionToolCallSource;
	errorMessage?: string;

	/**
	 * UI/runtime metadata returned by built-in Skill orchestration.
	 * This is not provider tool content and must not be presented as model-authored output.
	 */
	skillRuntimeMeta?: Record<string, unknown>;

	arguments?: string;
	webSearchToolCallItems?: WebSearchToolCallItemUnion[];
}
