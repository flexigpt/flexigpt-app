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
import type { SessionArtifactSelection, SessionID, TurnID } from '@/appsdk/sessions/base_core';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/appsdk/sessions/base_mcp';
import type {
	DirectToolResponse,
	ExecuteDirectToolCommand,
	ResolveDirectToolWaitCommand,
} from '@/appsdk/sessions/base_tool';
import type {
	ListWorkflowExecutionsRequest,
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowExecutionListItem,
	WorkflowSessionPage,
} from '@/appsdk/sessions/store';
import type {
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowAcceptTriggerEventCommand,
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowCancelExecutionCommand,
	WorkflowEntryDescription,
	WorkflowEntryDescriptionRequest,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowPauseExecutionCommand,
	WorkflowPreparationRequest,
	WorkflowPreparationSummary,
	WorkflowProjection,
	WorkflowPublishExecutionResultCommand,
	WorkflowRemoveTriggerRegistrationCommand,
	WorkflowResolveWaitCommand,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
	WorkflowSession,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSessionDeleteCommand,
	WorkflowSessionEvent,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSetWorkflowDestinationPreferencesCommand,
	WorkflowSignalExecutionCommand,
	WorkflowSubmissionCommand,
	WorkflowTriggerID,
	WorkflowTriggerRegistrationCommand,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/workflow';
import type {
	WorkflowBindingOption,
	WorkflowBindingOptionRequest,
	WorkflowCatalogOption,
	WorkflowDestinationOptionRequest,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationTargetChoice,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/workflow_base';

/**
 * Request-response helpers remain Base-owned but are reached only through
 * WorkflowSession in the application.
 */
export interface IWorkflowSessionHelperAPI {
	prepareUserMessageSkillTemplate: (
		command: UserMessageSkillTemplatePreparationRequest
	) => Promise<UserMessageSkillTemplateResult>;
	previewInstructionSkill: (command: InstructionSkillPreviewRequest) => Promise<InstructionSkillPreviewResult>;
}

/**
 * Private frontend transport contract for the backend-owned
 * WorkflowSessionWrapper.
 *
 * Wails implementations are private. Application code receives this contract
 * only through WorkflowSessionManagementAPI.
 */
export interface IWorkflowSessionTransportAPI {
	subscribeRuntimeEvents: (listener: (event: WorkflowSessionEvent) => void) => () => void;

	createSession: (command: WorkflowSessionCreateCommand) => Promise<WorkflowSessionCommandReceipt>;
	listWorkflowOptions: () => Promise<WorkflowCatalogOption[]>;
	listWorkflowBindingOptions: (request: WorkflowBindingOptionRequest) => Promise<WorkflowBindingOption[]>;
	getWorkflowEntryDescription: (request: WorkflowEntryDescriptionRequest) => Promise<WorkflowEntryDescription>;
	getSessionReadResult: (sessionID: SessionID) => Promise<UnifiedSessionReadResult>;
	getTriggerRegistration: (
		sessionID: SessionID,
		triggerID: WorkflowTriggerID
	) => Promise<WorkflowTriggerRegistrationPresentation>;
	getWorkflowDestinationPreferences: (
		sessionID: SessionID,
		selection?: WorkflowSelectionRequest
	) => Promise<[WorkflowDestinationPreferenceSet, boolean]>;
	listTriggerRegistrations: (sessionID: SessionID) => Promise<WorkflowTriggerRegistrationPresentation[]>;
	prepareWorkflowSubmission: (request: WorkflowPreparationRequest) => Promise<WorkflowPreparationSummary>;
	submit: (command: WorkflowSubmissionCommand) => Promise<WorkflowSessionCommandReceipt>;
	selectWorkflow: (
		meta: WorkflowSessionCommandMeta,
		sessionID: SessionID,
		selection: WorkflowSelectionRequest
	) => Promise<WorkflowSessionCommandReceipt>;
	setWorkflowDestinationPreferences: (
		command: WorkflowSetWorkflowDestinationPreferencesCommand
	) => Promise<WorkflowSessionCommandReceipt>;
	registerWorkflowTriggers: (command: WorkflowTriggerRegistrationCommand) => Promise<WorkflowSessionCommandReceipt>;
	removeTriggerRegistration: (
		command: WorkflowRemoveTriggerRegistrationCommand
	) => Promise<WorkflowSessionCommandReceipt>;
	setTriggerRegistrationState: (
		command: WorkflowSetTriggerRegistrationStateCommand
	) => Promise<WorkflowSessionCommandReceipt>;
	acceptTriggerEvent: (command: WorkflowAcceptTriggerEventCommand) => Promise<WorkflowSessionCommandReceipt>;
	signalExecution: (command: WorkflowSignalExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	executeWorkItems: (command: WorkflowExecuteWorkItemsCommand) => Promise<WorkflowSessionCommandReceipt>;
	retryWorkItem: (command: WorkflowRetryWorkItemCommand) => Promise<WorkflowSessionCommandReceipt>;
	pauseExecution: (command: WorkflowPauseExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	resumeExecution: (command: WorkflowResumeExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	cancelExecution: (command: WorkflowCancelExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	resolveWorkflowWait: (command: WorkflowResolveWaitCommand) => Promise<WorkflowSessionCommandReceipt>;

	updateSessionConfiguration: (command: UpdateSessionConfigurationCommand) => Promise<WorkflowSessionCommandReceipt>;
	renameSession: (command: RenameSessionCommand) => Promise<WorkflowSessionCommandReceipt>;
	deleteSession: (command: WorkflowSessionDeleteCommand) => Promise<WorkflowSessionCommandReceipt>;
	updateContinuationInput: (command: UpdateContinuationInputCommand) => Promise<WorkflowSessionCommandReceipt>;
	continueTurn: (command: ContinueTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	executeCalls: (command: ExecuteCallsCommand) => Promise<WorkflowSessionCommandReceipt>;
	retryCall: (command: RetryCallCommand) => Promise<WorkflowSessionCommandReceipt>;
	skipCall: (command: SkipCallCommand) => Promise<WorkflowSessionCommandReceipt>;
	completeCallAsError: (command: CompleteCallAsErrorCommand) => Promise<WorkflowSessionCommandReceipt>;
	resolveTurnWait: (command: ResolveWaitCommand) => Promise<WorkflowSessionCommandReceipt>;
	setAutomationHold: (command: SetAutomationHoldCommand) => Promise<WorkflowSessionCommandReceipt>;
	pauseTurn: (command: PauseTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	resumeTurn: (command: ResumeTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	cancelTurn: (command: CancelTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	editAndResend: (command: WorkflowSubmissionCommand) => Promise<WorkflowSessionCommandReceipt>;

	prepareUserMessageSkillTemplate: (
		command: UserMessageSkillTemplatePreparationRequest
	) => Promise<UserMessageSkillTemplateResult>;
	previewInstructionSkill: (command: InstructionSkillPreviewRequest) => Promise<InstructionSkillPreviewResult>;

	openAppView: (command: MCPAppOpenViewCommand) => Promise<WorkflowSessionCommandReceipt>;
	executeAppTool: (command: MCPAppExecuteToolCommand) => Promise<WorkflowSessionCommandReceipt>;
	stageAppContext: (command: MCPAppStageContextCommand) => Promise<WorkflowSessionCommandReceipt>;
	readAppResource: (request: MCPAppReadResourceRequest) => Promise<MCPAppResourceReadResult>;

	executeDirectTool: (command: ExecuteDirectToolCommand) => Promise<DirectToolResponse>;
	resolveDirectToolWait: (command: ResolveDirectToolWaitCommand) => Promise<DirectToolResponse>;

	publishExecutionResult: (command: WorkflowPublishExecutionResultCommand) => Promise<WorkflowSessionCommandReceipt>;

	getConversation: (sessionID: SessionID) => Promise<ConversationProjection>;
	getSessionSnapshot: (sessionID: SessionID) => Promise<UnifiedSessionSnapshot>;
	getTurnSnapshot: (turnID: TurnID) => Promise<UnifiedTurnSnapshot>;
	readWorkflow: (sessionID: SessionID) => Promise<WorkflowProjection>;
	readWorkflowSession: (sessionID: SessionID) => Promise<WorkflowSession>;
	readWorkflowExecution: (sessionID: SessionID, executionID: WorkflowExecutionID) => Promise<WorkflowExecution>;
	listWorkflowSessions(request: ListWorkflowSessionsRequest): Promise<WorkflowSessionPage>;
	searchWorkflowSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage>;
	listWorkflowExecutions: (request: ListWorkflowExecutionsRequest) => Promise<WorkflowExecutionListItem[]>;
	exportSemanticSession: (sessionID: SessionID) => Promise<SemanticSessionExport>;
	applySessionPreferencesAndSubmit(
		command: WorkflowApplySessionPreferencesAndSubmitCommand
	): Promise<WorkflowSessionCommandReceipt>;

	listWorkflowDestinationOptions(request: WorkflowDestinationOptionRequest): Promise<WorkflowDestinationTargetChoice[]>;
	/**
	 * resolveApplicationDefaultModel implements the WorkflowSession setup
	 * boundary. It exposes only the current effective Artifact selection and
	 * never exposes Provider credentials or runtime Model configuration.
	 */
	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection>;
}
