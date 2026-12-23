import type {
	CancelTurnCommand,
	CompleteCallAsErrorCommand,
	ContinueTurnCommand,
	ConversationProjection,
	ExecuteCallsCommand,
	InstructionSkillPreviewRequest,
	InstructionSkillPreviewResult,
	PauseTurnCommand,
	RenameSessionCommand,
	ResolveWaitCommand,
	ResumeTurnCommand,
	RetryCallCommand,
	SetAutomationHoldCommand,
	SkipCallCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/appsdk/sessions/base';
import type { SessionID, TurnID } from '@/appsdk/sessions/base_core';
import type { IDirectToolAppAPI } from '@/appsdk/sessions/direct_tool_app_interface';
import type {
	SessionAttachmentContentReadRequest,
	SessionAttachmentContentReadResult,
} from '@/appsdk/sessions/session_attachment';
import type { IMCPAppSessionAPI } from '@/appsdk/sessions/session_mcp_app_interface';
import type {
	SessionMessageEditDraft,
	SessionRuntimeEvent,
	SessionRuntimeReadResult,
	SessionRuntimeSnapshot,
} from '@/appsdk/sessions/session_runtime';
import type {
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowSessionPage,
} from '@/appsdk/sessions/store';
import type {
	UIWorkflowSessionSnapshotObservation,
	UIWorkflowSessionTurnObservation,
} from '@/appsdk/sessions/ui_workflow';
import type {
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSessionDeleteCommand,
	WorkflowSessionEvent,
} from '@/appsdk/sessions/workflow';
import type { IWorkflowAppAPI } from '@/appsdk/sessions/workflow_app_interface';

/**
 * Provides conversation, turn, continuation, Tool-call, and wait operations
 * for a Session.
 */
export interface IBaseSessionAppAPI {
	subscribeRuntimeEvents(listener: (event: WorkflowSessionEvent) => void): () => void;

	createSession(command: WorkflowSessionCreateCommand): Promise<WorkflowSessionCommandReceipt>;

	prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult>;

	previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult>;

	listSessions(request?: ListWorkflowSessionsRequest): Promise<WorkflowSessionPage>;

	searchSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage>;

	getSessionReadResult(sessionID: SessionID): Promise<UnifiedSessionReadResult>;

	/**
	 * Reads the public runtime view used only for initial hydration or a
	 * detected cursor-gap recovery. It must not be called for ordinary events.
	 */
	getRuntimeSessionReadResult(sessionID: SessionID): Promise<SessionRuntimeReadResult>;

	/**
	 * Returns the public runtime view when a caller explicitly needs a full
	 * recovery read. Normal UI updates use observeRuntimeSession instead.
	 */
	getRuntimeSessionSnapshot(sessionID: SessionID): Promise<SessionRuntimeSnapshot>;

	/**
	 * Subscribes to typed incremental Session events. This observer never
	 * fetches a full Session snapshot.
	 */
	observeRuntimeSession(sessionID: SessionID, listener: (event: SessionRuntimeEvent) => void): () => void;

	/**
	 * Returns the safe backend-authored edit draft without reading a full
	 * Session snapshot or reconstructing a draft from UI state.
	 */
	prepareMessageEditDraft(sessionID: SessionID, messageID: string): Promise<SessionMessageEditDraft>;

	/** Reads the immutable representation of an explicitly selected attachment. */
	readAttachmentContent(request: SessionAttachmentContentReadRequest): Promise<SessionAttachmentContentReadResult>;

	getSessionSnapshot(sessionID: SessionID): Promise<UnifiedSessionSnapshot>;

	refreshSession(sessionID: SessionID): Promise<UnifiedSessionSnapshot>;

	getConversation(sessionID: SessionID): Promise<ConversationProjection>;

	exportSemanticSession(sessionID: SessionID): Promise<SemanticSessionExport>;

	observeSession(
		sessionID: SessionID,
		listener: (observation: UIWorkflowSessionSnapshotObservation) => void
	): () => void;

	getTurnSnapshot(turnID: TurnID): Promise<UnifiedTurnSnapshot>;

	observeTurn(
		sessionID: SessionID,
		turnID: TurnID,
		listener: (observation: UIWorkflowSessionTurnObservation) => void
	): () => void;

	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<WorkflowSessionCommandReceipt>;

	renameSession(command: RenameSessionCommand): Promise<WorkflowSessionCommandReceipt>;

	deleteSession(command: WorkflowSessionDeleteCommand): Promise<WorkflowSessionCommandReceipt>;

	updateContinuationInput(command: UpdateContinuationInputCommand): Promise<WorkflowSessionCommandReceipt>;

	continueTurn(command: ContinueTurnCommand): Promise<WorkflowSessionCommandReceipt>;

	executeCalls(command: ExecuteCallsCommand): Promise<WorkflowSessionCommandReceipt>;

	retryCall(command: RetryCallCommand): Promise<WorkflowSessionCommandReceipt>;

	skipCall(command: SkipCallCommand): Promise<WorkflowSessionCommandReceipt>;

	completeCallAsError(command: CompleteCallAsErrorCommand): Promise<WorkflowSessionCommandReceipt>;

	resolveTurnWait(command: ResolveWaitCommand): Promise<WorkflowSessionCommandReceipt>;

	setAutomationHold(command: SetAutomationHoldCommand): Promise<WorkflowSessionCommandReceipt>;

	pauseTurn(command: PauseTurnCommand): Promise<WorkflowSessionCommandReceipt>;

	resumeTurn(command: ResumeTurnCommand): Promise<WorkflowSessionCommandReceipt>;

	cancelTurn(command: CancelTurnCommand): Promise<WorkflowSessionCommandReceipt>;
}

/**
 * Provides the complete application-facing Workflow Session feature set.
 */
export interface IWorkflowSessionAppAPI
	extends IBaseSessionAppAPI, IWorkflowAppAPI, IMCPAppSessionAPI, IDirectToolAppAPI {
	dispose(): void;
}
