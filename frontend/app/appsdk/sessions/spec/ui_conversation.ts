import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type {
	Attachment,
	AttachmentContentBlockMode,
	AttachmentErrorReason,
	AttachmentHandle,
} from '@/appsdk/contexts/spec/attachment';
import type { UIMCPConversationContext, UIMCPProviderToolMapping } from '@/appsdk/mcps/spec/ui_mcp';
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
} from '@/appsdk/models/spec/inference';
import type { OperationResolutionSummary, SessionModelOperationFacts } from '@/appsdk/sessions/spec/base';
import type { MCPAppContextUpdate } from '@/appsdk/sessions/spec/base_mcp';
import type {
	UIToolCall,
	UIToolOutput,
	UIToolSelection,
	UIToolSelectionIssue,
	UIToolStoreChoice,
} from '@/appsdk/tools/spec/ui_tool';
import type { WorkspaceConversationSelection, WorkspaceConversationUsage } from '@/appsdk/workspaces/spec/workspace';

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
	/**
	 * Safe recorded operation facts loaded after completion or on demand.
	 * This is a frontend projection of a domain read, not a backend UI DTO.
	 */
	operationFacts?: SessionModelOperationFacts;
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
