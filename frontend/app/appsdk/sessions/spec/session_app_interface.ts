import type {
	InstructionSkillPreviewRequest,
	InstructionSkillPreviewResult,
	RenameSessionCommand,
	UpdateSessionConfigurationCommand,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/appsdk/sessions/spec/base';
import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type { IDirectToolAppAPI } from '@/appsdk/sessions/spec/direct_tool_app_interface';
import type {
	SessionAttachmentContentReadRequest,
	SessionAttachmentContentReadResult,
} from '@/appsdk/sessions/spec/session_attachment';
import type { IMCPAppSessionAPI } from '@/appsdk/sessions/spec/session_mcp_app_interface';
import type {
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	WorkflowSessionPage,
} from '@/appsdk/sessions/spec/store';
import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/spec/ui_workflow';
import type {
	RuntimeEventReplayResult,
	SessionCommandOutcomeReadResult,
	SessionLifecycleReadResult,
	SessionRuntimeEvent,
	UnifiedSessionReadResult,
	WorkflowMessageEditDraft,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSessionDeleteCommand,
} from '@/appsdk/sessions/spec/workflow';
import type { IWorkflowAppAPI } from '@/appsdk/sessions/spec/workflow_app_interface';

interface IBaseSessionAppAPI {
	subscribeRuntimeEvents(
		listener: (event: SessionRuntimeEvent) => void,
		onInvalidated?: (invalidation: UIWorkflowSessionInvalidation) => void
	): () => void;

	/**
	 * This observer does not read Session state.
	 * Attachment must precede the owning store's hydration read.
	 */
	observeRuntimeSession(
		sessionID: SessionID,
		listener: (event: SessionRuntimeEvent) => void,
		onInvalidated?: (invalidation: UIWorkflowSessionInvalidation) => void
	): () => void;

	/**
	 * Initial hydration or delivery recovery only. A completed response
	 * missing its action presentation permits bounded reconciliation.
	 * Not a polling, focus refresh, or command-completion API.
	 */
	getRuntimeSessionReadResult(sessionID: SessionID): Promise<UnifiedSessionReadResult>;

	/**
	 * Reads contiguous public events after one retained delivery cursor.
	 *
	 * A false `available` result requires a new authoritative Session
	 * snapshot. This endpoint never substitutes for initial hydration.
	 */
	getRuntimeEventsSince(
		sessionID: SessionID,
		eventStreamID: string,
		afterEventSequence: number
	): Promise<RuntimeEventReplayResult>;

	/**
	 * Narrow lifecycle recovery read for deletion observers.
	 */
	getSessionLifecycleReadResult(sessionID: SessionID): Promise<SessionLifecycleReadResult>;

	/**
	 * Narrow durable command outcome lookup for ambiguous submissions.
	 */
	getSessionCommandOutcome(sessionID: SessionID, commandID: string): Promise<SessionCommandOutcomeReadResult>;

	createSession(command: WorkflowSessionCreateCommand): Promise<WorkflowSessionCommandReceipt>;

	prepareMessageEditDraft(sessionID: SessionID, messageID: string): Promise<WorkflowMessageEditDraft>;

	readAttachmentContent(request: SessionAttachmentContentReadRequest): Promise<SessionAttachmentContentReadResult>;

	prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult>;

	previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult>;

	listSessions(request?: ListWorkflowSessionsRequest): Promise<WorkflowSessionPage>;

	searchSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage>;

	exportSemanticSession(sessionID: SessionID): Promise<string>;

	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<WorkflowSessionCommandReceipt>;

	renameSession(command: RenameSessionCommand): Promise<WorkflowSessionCommandReceipt>;

	deleteSession(command: WorkflowSessionDeleteCommand): Promise<WorkflowSessionCommandReceipt>;
}

/**
 * Runtime controls use Workflow response targets through IWorkflowAppAPI.
 * Base Turn controls and snapshot observers are not application APIs.
 */
export interface IWorkflowSessionAppAPI
	extends IBaseSessionAppAPI, IWorkflowAppAPI, IMCPAppSessionAPI, IDirectToolAppAPI {
	dispose(): void;
}
