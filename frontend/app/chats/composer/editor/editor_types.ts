import type { ArtifactRef, CapabilityTarget } from '@/spec/artifact';
import type { Attachment, UIAttachment } from '@/spec/attachment';
import type { UIToolOutput } from '@/spec/inference';
import type {
	SessionActiveSkillOverride,
	SessionAttachmentHandle,
	SessionConfiguration,
	SessionInstructionOverride,
} from '@/spec/session';
import type { SessionArtifactSelection } from '@/spec/session_base';
import type { MCPAppModelContextUpdate, MCPConversationContext } from '@/spec/session_mcp';
import type { SkillRef } from '@/spec/skill';
import type { ToolSelectionIssue, ToolStoreChoice, UIToolStoreChoice } from '@/spec/tool';
import type {
	WorkflowSessionCanonicalValue,
	WorkflowSessionSelectionRequest,
	WorkflowSessionSubmitLimits,
} from '@/spec/workflowsession';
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
	attachmentHandles?: SessionAttachmentHandle[];
	toolChoices?: ToolStoreChoice[];
	toolSelectionIssues?: ToolSelectionIssue[];
	mcpContext?: MCPConversationContext;
	mcpAppContextUpdates?: MCPAppModelContextUpdate[];
	toolOutputs?: UIToolOutput[];
	enabledSkillRefs?: SkillRef[];
	activeSkillRefs?: SkillRef[];
	workspaceSelection?: WorkspaceConversationSelection;
}

export interface EditorSubmitPayload {
	text: string;
	/**
	 * Text authored by non-session instruction sources, such as an explicit
	 * flattened Skill source. Restored Session instruction overrides are kept
	 * separately so their raw mode, key, and pinned Artifact selection survive.
	 */
	additionalSessionInstructionText?: string;
	selectedSessionInstructionOverrides?: SessionInstructionOverride[];
	includeModelDefault?: boolean;
	agentRef?: ArtifactRef;
	agentSelection?: SessionArtifactSelection;
	agentSelectionRefreshRequested?: boolean;
	modelSelectionSource?: 'session' | 'agent';
	agentCapabilityExclusions?: AgentCapabilityExclusion[];
	agentCapabilityInclusionKeys?: string[];
	agentSkillActivityOverrides?: SessionActiveSkillOverride[];
	agentSkillActivityInclusionKeys?: string[];
	sessionConfigurationBaseline?: SessionConfiguration;
	attachedTools: UIToolStoreChoice[];
	attachments: UIAttachment[];
	/**
	 * Existing immutable handles to preserve during edit-and-resend.
	 * New picker attachments remain in `attachments`.
	 */
	existingAttachmentHandles?: SessionAttachmentHandle[];
	toolOutputs: UIToolOutput[];
	finalToolChoices: ToolStoreChoice[];
	mcpContext?: MCPConversationContext;
	mcpAppContextUpdates?: MCPAppModelContextUpdate[];
	enabledSkillRefs?: SkillRef[];
	enabledSkillSelections?: SessionArtifactSelection[];
	activeSkillRefs?: SkillRef[];
	activeSkillSelections?: SessionArtifactSelection[];
	unresolvedToolSelections?: ToolSelectionIssue[];
	/**
	 * Skills whose content was rendered into draft text or inline system
	 * instructions for this turn. These are intentionally not Skill-session
	 * participants and must remove a matching inherited Agent/Workspace Skill
	 * baseline when Session intent is built.
	 *
	 * This is frontend-only intent metadata; it is converted into normal
	 * Session Skill Remove overrides before the request is sent.
	 */
	nonSessionSkillRefs?: SkillRef[];
	workspaceSelection?: WorkspaceConversationSelection;
	workspacePlan?: WorkspaceRuntimePlan;
	carryForwardToolResultIDs?: string[];
	workflowSelection?: WorkflowSessionSelectionRequest;
	workflowData?: WorkflowSessionCanonicalValue;
	workflowBindings?: Record<string, SessionArtifactSelection>;
	workflowLimits?: WorkflowSessionSubmitLimits;
}
