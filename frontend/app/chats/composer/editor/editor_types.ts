import type { ArtifactRef, CapabilityTarget } from '@/spec/artifact';
import type { Attachment, AttachmentHandle, UIAttachment } from '@/spec/attachment';
import type { UIToolOutput } from '@/spec/inference';
import type { UIModelSelectionSource } from '@/spec/model';
import type { ActiveSkillOverride, InstructionOverride, SessionConfiguration } from '@/spec/session_base';
import type { SessionArtifactSelection, SessionOpaqueJSON } from '@/spec/session_base_core';
import type { UIMCPAppModelContextUpdate, UIMCPConversationContext } from '@/spec/session_base_mcp';
import type { WorkflowSubmissionLimits } from '@/spec/session_workflow';
import type { UIWorkflowSessionPreferenceScope } from '@/spec/session_workflow_ui';
import type { UISelectedToolStoreChoice, UIToolSelectionIssue, UIToolStoreChoice } from '@/spec/tool';
import type { WorkflowSelectionRequest } from '@/spec/workflow';
import type { WorkspaceConversationSelection, WorkspaceRuntimePlan } from '@/spec/workspace';

type AgentCapabilityExclusionKind = 'instruction' | 'tool' | 'skill' | 'mcp';

/**
 * Frontend-authored removal intent for an effective Agent baseline
 * contribution. It carries the backend-owned canonical target rather than a
 * display name or a transient Composer list identity.
 */
export interface AgentCapabilityExclusion {
	key: string;
	kind: AgentCapabilityExclusionKind;
	target: CapabilityTarget;
}

export interface EditorExternalMessage {
	text: string;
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
	toolChoices?: UIToolStoreChoice[];
	toolSelectionIssues?: UIToolSelectionIssue[];
	mcpContext?: UIMCPConversationContext;
	mcpAppContextUpdates?: UIMCPAppModelContextUpdate[];
	toolOutputs?: UIToolOutput[];
	enabledSkillRefs?: ArtifactRef[];
	activeSkillRefs?: ArtifactRef[];
	workspaceSelection?: WorkspaceConversationSelection;
}

export interface EditorSubmitPayload {
	text: string;
	draftIdentity: string;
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
	agentRef?: ArtifactRef;
	agentSelection?: SessionArtifactSelection;
	agentSelectionRefreshRequested?: boolean;
	modelSelectionSource?: UIModelSelectionSource;
	agentCapabilityExclusions?: AgentCapabilityExclusion[];
	agentCapabilityInclusionKeys?: string[];
	agentSkillActivityOverrides?: ActiveSkillOverride[];
	agentSkillActivityInclusionKeys?: string[];
	sessionConfigurationBaseline?: SessionConfiguration;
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
	mcpAppContextUpdates?: UIMCPAppModelContextUpdate[];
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
	carryForwardToolResultIDs?: string[];
	workflowSelection?: WorkflowSelectionRequest;
	workflowData?: SessionOpaqueJSON;
	workflowBindings?: Record<string, SessionArtifactSelection>;
	workflowLimits?: WorkflowSubmissionLimits;
}
