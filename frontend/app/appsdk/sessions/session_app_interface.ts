import type {
	InstructionSkillPreviewRequest,
	InstructionSkillPreviewResult,
	RenameSessionCommand,
	UpdateSessionConfigurationCommand,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/appsdk/sessions/base';
import type { SessionID } from '@/appsdk/sessions/base_core';
import type { IDirectToolAppAPI } from '@/appsdk/sessions/direct_tool_app_interface';
import type {
	SessionAttachmentContentReadRequest,
	SessionAttachmentContentReadResult,
} from '@/appsdk/sessions/session_attachment';
import type { IMCPAppSessionAPI } from '@/appsdk/sessions/session_mcp_app_interface';
import type {
	SessionMessageEditDraft,
	SessionRuntimeEvent,
	SessionRuntimeInvalidation,
	SessionRuntimeReadResult,
} from '@/appsdk/sessions/session_runtime';
import type {
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowSessionPage,
} from '@/appsdk/sessions/store';
import type {
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSessionDeleteCommand,
} from '@/appsdk/sessions/workflow';
import type { IWorkflowAppAPI } from '@/appsdk/sessions/workflow_app_interface';

interface IBaseSessionAppAPI {
	subscribeRuntimeEvents(
		listener: (event: SessionRuntimeEvent) => void,
		onInvalidated?: (invalidation: SessionRuntimeInvalidation) => void
	): () => void;

	/**
	 * This observer does not read Session state.
	 * Attachment must precede the owning store's hydration read.
	 */
	observeRuntimeSession(
		sessionID: SessionID,
		listener: (event: SessionRuntimeEvent) => void,
		onInvalidated?: (invalidation: SessionRuntimeInvalidation) => void
	): () => void;

	/**
	 * Initial hydration or explicit delivery recovery only.
	 * Ordinary events, receipts, focus events, and timers must not call it.
	 */
	getRuntimeSessionReadResult(sessionID: SessionID): Promise<SessionRuntimeReadResult>;

	createSession(command: WorkflowSessionCreateCommand): Promise<WorkflowSessionCommandReceipt>;

	prepareMessageEditDraft(sessionID: SessionID, messageID: string): Promise<SessionMessageEditDraft>;

	readAttachmentContent(request: SessionAttachmentContentReadRequest): Promise<SessionAttachmentContentReadResult>;

	prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult>;

	previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult>;

	listSessions(request?: ListWorkflowSessionsRequest): Promise<WorkflowSessionPage>;

	searchSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage>;

	exportSemanticSession(sessionID: SessionID): Promise<SemanticSessionExport>;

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
