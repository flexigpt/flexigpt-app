import type { SessionArtifactSelection, SessionID } from '@/appsdk/sessions/base_core';
import type { ListWorkflowExecutionsRequest, WorkflowExecutionListItem } from '@/appsdk/sessions/store';
import type { UIWorkflowExecutionObservation } from '@/appsdk/sessions/ui_workflow';
import type {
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
import type { WorkflowResponseControlCommand } from '@/appsdk/sessions/workflow_response';

/**
 * Provides Workflow catalog, submission, execution, trigger, and result
 * publication operations for an application.
 */
export interface IWorkflowAppAPI {
	listWorkflowOptions(): Promise<WorkflowCatalogOption[]>;

	/**
	 * Lists Artifact selections that can be supplied to Workflow binding and
	 * destination option queries.
	 */
	listWorkflowTargetCandidates(): Promise<SessionArtifactSelection[]>;

	listWorkflowBindingOptions(request: WorkflowBindingOptionRequest): Promise<WorkflowBindingOption[]>;

	listWorkflowDestinationOptions(request: WorkflowDestinationOptionRequest): Promise<WorkflowDestinationTargetChoice[]>;

	getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest): Promise<WorkflowEntryDescription>;

	prepareWorkflowSubmission(request: WorkflowPreparationRequest): Promise<WorkflowPreparationSummary>;

	submit(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt>;

	applySessionPreferencesAndSubmit(
		command: WorkflowApplySessionPreferencesAndSubmitCommand
	): Promise<WorkflowSessionCommandReceipt>;

	editAndResend(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt>;

	selectWorkflow(
		meta: WorkflowSessionCommandMeta,
		sessionID: SessionID,
		selection: WorkflowSelectionRequest
	): Promise<WorkflowSessionCommandReceipt>;

	getWorkflowDestinationPreferences(
		sessionID: SessionID,
		selection?: WorkflowSelectionRequest
	): Promise<[WorkflowDestinationPreferenceSet, boolean]>;

	setWorkflowDestinationPreferences(
		command: WorkflowSetWorkflowDestinationPreferencesCommand
	): Promise<WorkflowSessionCommandReceipt>;

	getTriggerRegistration(
		sessionID: SessionID,
		triggerID: WorkflowTriggerID
	): Promise<WorkflowTriggerRegistrationPresentation>;

	listTriggerRegistrations(sessionID: SessionID): Promise<WorkflowTriggerRegistrationPresentation[]>;

	registerWorkflowTriggers(command: WorkflowTriggerRegistrationCommand): Promise<WorkflowSessionCommandReceipt>;

	removeTriggerRegistration(command: WorkflowRemoveTriggerRegistrationCommand): Promise<WorkflowSessionCommandReceipt>;

	setTriggerRegistrationState(
		command: WorkflowSetTriggerRegistrationStateCommand
	): Promise<WorkflowSessionCommandReceipt>;

	acceptTriggerEvent(command: WorkflowAcceptTriggerEventCommand): Promise<WorkflowSessionCommandReceipt>;

	signalExecution(command: WorkflowSignalExecutionCommand): Promise<WorkflowSessionCommandReceipt>;

	executeWorkItems(command: WorkflowExecuteWorkItemsCommand): Promise<WorkflowSessionCommandReceipt>;

	retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<WorkflowSessionCommandReceipt>;

	pauseExecution(command: WorkflowPauseExecutionCommand): Promise<WorkflowSessionCommandReceipt>;

	resumeExecution(command: WorkflowResumeExecutionCommand): Promise<WorkflowSessionCommandReceipt>;

	cancelExecution(command: WorkflowCancelExecutionCommand): Promise<WorkflowSessionCommandReceipt>;

	controlResponse(command: WorkflowResponseControlCommand): Promise<WorkflowSessionCommandReceipt>;

	resolveWorkflowWait(command: WorkflowResolveWaitCommand): Promise<WorkflowSessionCommandReceipt>;

	publishExecutionResult(command: WorkflowPublishExecutionResultCommand): Promise<WorkflowSessionCommandReceipt>;

	readWorkflow(sessionID: SessionID): Promise<WorkflowProjection>;

	readWorkflowSession(sessionID: SessionID): Promise<WorkflowSession>;

	readExecution(sessionID: SessionID, executionID: WorkflowExecutionID): Promise<WorkflowExecution>;

	listWorkflowExecutions(request: ListWorkflowExecutionsRequest): Promise<WorkflowExecutionListItem[]>;

	observeExecution(
		sessionID: SessionID,
		executionID: WorkflowExecutionID,
		listener: (observation: UIWorkflowExecutionObservation) => void
	): () => void;

	/**
	 * Resolves the durable default Model selection used by Session and
	 * Workflow commands.
	 */
	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection>;
}
