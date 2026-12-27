import type { Value } from 'platejs';

import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { Attachment, AttachmentHandle } from '@/appsdk/spec/contexts/attachment';
import type { UIMCPConversationContext } from '@/appsdk/spec/mcps/ui_mcp';
import type { UIModelSelectionSource } from '@/appsdk/spec/models/ui_model';
import type { InstructionOverride, SessionConfiguration, SessionHistorySelection } from '@/appsdk/spec/sessions/base';
import type { SessionArtifactSelection, SessionOpaqueJSON } from '@/appsdk/spec/sessions/base_core';
import type { MCPAppContextUpdate } from '@/appsdk/spec/sessions/base_mcp';
import type { UIAttachment } from '@/appsdk/spec/sessions/ui_conversation';
import type { UIWorkflowSessionPreferenceScope } from '@/appsdk/spec/sessions/ui_workflow';
import type { WorkflowResultSourceReference, WorkflowSubmissionLimits } from '@/appsdk/spec/sessions/workflow';
import type {
	WorkflowAttachmentSubmissionInput,
	WorkflowDestinationOverride,
	WorkflowSelectionRequest,
} from '@/appsdk/spec/sessions/workflow_base';
import type {
	UISelectedToolStoreChoice,
	UIToolOutput,
	UIToolSelectionIssue,
	UIToolStoreChoice,
} from '@/appsdk/spec/tools/ui_tool';
import type { WorkspaceConversationSelection, WorkspaceRuntimePlan } from '@/appsdk/spec/workspaces/workspace';

import type { ComposerAttachmentDraft } from '@/chats/composer/attachments/attachment_editor_utils';
import type { ComposerSkillSelectionSnapshot } from '@/chats/composer/skills/use_composer_skills';
import type { ConversationToolStateEntry } from '@/chats/composer/tools/lib/conversation_tool_utils';
import type { WebSearchChoiceTemplate } from '@/chats/composer/tools/websearch_utils';
import type { WorkflowSessionDraftSnapshot } from '@/chats/composer/workflows/use_workflow_draft';

export interface EditorExternalMessage {
	text: string;
	/** Append approved App text without replacing the existing draft. */
	appendToDraft?: boolean;
	/** Local-only snapshots. These values never enter a Session command. */
	editorDocument?: Value;
	conversationToolsState?: ConversationToolStateEntry[];
	webSearchTemplates?: WebSearchChoiceTemplate[];
	renderOnlySkillRefs?: ArtifactRef[];
	skillSelectionSnapshot?: ComposerSkillSelectionSnapshot;
	/** Capture/restore edit context only for actual message edits. */
	isEditing?: boolean;
	/**
	 * Original operation configuration, used to resolve saved selections
	 * which are not synchronously materialized in a Session message projection.
	 */
	sessionConfiguration?: SessionConfiguration;
	attachments?: Attachment[];
	/**
	 * Immutable handles read from a durable BaseSession conversation message.
	 * They are preserved by edit-and-resend command construction, not loaded
	 * into Composer picker attachment state.
	 */
	attachmentHandles?: AttachmentHandle[];
	/**
	 * Retained local attachment presentation state. This is intentionally
	 * frontend-only and is never converted into Session input.
	 */
	attachmentDraft?: ComposerAttachmentDraft;
	/**
	 * Durable handles removed from the active edit draft but retained in the
	 * composer aggregate menu until restored, cleared, or submitted.
	 */
	removedAttachmentHandles?: AttachmentHandle[];
	toolChoices?: UIToolStoreChoice[];
	toolSelectionIssues?: UIToolSelectionIssue[];
	mcpContext?: UIMCPConversationContext;
	appContext?: MCPAppContextUpdate[];
	toolOutputs?: UIToolOutput[];
	enabledSkillRefs?: ArtifactRef[];
	activeSkillRefs?: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
	workflowResultSource?: WorkflowResultSourceReference;
	workflowData?: SessionOpaqueJSON;
	workflowSelection?: WorkflowSelectionRequest;
	/**
	 * An atomic Workflow restore. This distinguishes “restore no Workflow”
	 * from “leave the current Workflow selection unchanged”.
	 */
	workflowDraft?: WorkflowSessionDraftSnapshot;
	workflowLimits?: WorkflowSubmissionLimits;
	workflowDestinationOverrides?: WorkflowDestinationOverride[];
	workflowAttachmentRoutes?: Record<string, string>;
}

export interface EditorSubmitPayload {
	text: string;
	draftIdentity: string;
	/** Local Submit time. Presentation only, not a backend admission fact. */
	submittedAt?: string;
	continueAfterStaging?: boolean;
	preservedConfiguration?: SessionConfiguration;
	preferenceScope?: UIWorkflowSessionPreferenceScope;
	workflowDisplayName?: string;
	/**
	 * Text authored by non-session instruction sources, such as an explicit
	 * flattened Skill source. Restored Session instruction overrides are kept
	 * separately so their raw mode, key, and pinned Artifact selection survive.
	 */
	additionalSessionInstructionText?: string;
	selectedSessionInstructionOverrides?: InstructionOverride[];
	includeModelDefault?: boolean;
	modelSelectionSource?: UIModelSelectionSource;
	historySelection?: SessionHistorySelection;
	attachedTools: UISelectedToolStoreChoice[];
	attachments: UIAttachment[];
	/**
	 * Existing immutable handles to preserve during edit-and-resend.
	 * New picker attachments remain in `attachments`.
	 */
	existingAttachmentHandles?: AttachmentHandle[];
	toolOutputs: UIToolOutput[];
	finalToolChoices: UIToolStoreChoice[];
	mcpContext?: UIMCPConversationContext;
	appContext?: MCPAppContextUpdate[];
	enabledSkillRefs?: ArtifactRef[];
	enabledSkillSelections?: SessionArtifactSelection[];
	activeSkillRefs?: ArtifactRef[];
	activeSkillSelections?: SessionArtifactSelection[];
	unresolvedToolSelections?: UIToolSelectionIssue[];
	/**
	 * Skills whose content was rendered into draft text or inline system
	 * instructions for this turn. These are intentionally not Skill-session
	 * participants and must remove a matching inherited Agent/Workspace Skill
	 * baseline when Session intent is built.
	 *
	 * This is frontend-only intent metadata; it is converted into normal
	 * Session Skill Remove overrides before the request is sent.
	 */
	nonSessionSkillRefs?: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
	workspacePlan?: WorkspaceRuntimePlan;
	workflowSelection?: WorkflowSelectionRequest;
	workflowData?: SessionOpaqueJSON;
	workflowAttachments?: WorkflowAttachmentSubmissionInput[];
	workflowLimits?: WorkflowSubmissionLimits;
	workflowDestinationOverrides?: WorkflowDestinationOverride[];
	workflowResultSource?: WorkflowResultSourceReference;
}
