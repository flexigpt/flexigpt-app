import type { OperationResolutionSummary } from '@/spec/session/base';
import type { MCPAppContextUpdate } from '@/spec/session/base_mcp';
import type { UIMCPConversationContext, UIMCPProviderToolMapping } from '@/spec/session/ui_mcp';
import type {
	UIToolCall,
	UIToolOutput,
	UIToolSelection,
	UIToolSelectionIssue,
	UIToolStoreChoice,
} from '@/spec/session/ui_tool';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type {
	Attachment,
	AttachmentContentBlockMode,
	AttachmentErrorReason,
	AttachmentHandle,
} from '@/appsdk/contexts/attachment';
import type {
	InferenceError,
	InferenceUsage,
	InputUnion,
	ModelParam,
	OutputUnion,
	ReasoningContent,
	RoleEnum,
	Status,
	ToolChoice,
	URLCitation,
} from '@/appsdk/models/inference';
import type { WorkspaceConversationSelection, WorkspaceConversationUsage } from '@/appsdk/workspaces/workspace';

/**
 * UIAttachment is the composer-side shape; it extends the backend
 * Attachment with required mode/availableContentBlockModes and error flags.
 */
export interface UIAttachment extends Attachment {
	mode: AttachmentContentBlockMode;
	availableContentBlockModes: AttachmentContentBlockMode[];
	isError?: boolean;
	errorReason?: AttachmentErrorReason;
}

/**
 * Session-derived frontend rendering projection.
 *
 * This is not the durable BaseSession aggregate.
 */
export interface UIConversationMessage {
	id: string;
	createdAt: string;
	role: RoleEnum;
	status: Status;

	modelParam?: ModelParam;
	modelOperationID?: string;
	modelRef?: ArtifactRef;
	inputs?: InputUnion[];
	outputs?: OutputUnion[];

	toolChoices?: ToolChoice[];
	toolSelections?: UIToolSelection[];
	mcpContext?: UIMCPConversationContext;
	mcpToolMappings?: UIMCPProviderToolMapping[];
	attachments?: Attachment[];
	attachmentHandles?: AttachmentHandle[];
	operationResolution?: OperationResolutionSummary;
	appContextUpdates?: MCPAppContextUpdate[];
	enabledSkillRefs?: ArtifactRef[];
	activeSkillRefs?: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
	workspaceUsage?: WorkspaceConversationUsage;

	usage?: InferenceUsage;
	error?: InferenceError;
	meta?: Record<string, unknown>;
	debugDetails?: unknown;
	debugDetailsError?: string;

	uiContent: string;
	uiReasoningContents?: ReasoningContent[];
	uiToolCalls?: UIToolCall[];
	uiToolOutputs?: UIToolOutput[];
	uiToolChoices?: UIToolStoreChoice[];
	uiToolSelectionIssues?: UIToolSelectionIssue[];
	uiCitations?: URLCitation[];
}

export interface UIConversation {
	schemaVersion: string;
	id: string;
	title: string;
	createdAt: string;
	updatedAt: string;
	messages: UIConversationMessage[];
	meta?: Record<string, unknown>;
}

export interface UIRestorableConversationContext {
	modelRef?: ArtifactRef;
	modelParam?: ModelParam;
	toolChoices: UIToolStoreChoice[];
	toolSelectionIssues?: UIToolSelectionIssue[];
	mcpContext?: UIMCPConversationContext;
	webSearchChoices: UIToolStoreChoice[];
	enabledSkillRefs: ArtifactRef[];
	activeSkillRefs: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
}
