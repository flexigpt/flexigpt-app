import type { SaveNextTurnInputCommand } from '@/appsdk/sessions/spec/base';
import type { SessionArtifactSelection, SessionID } from '@/appsdk/sessions/spec/base_core';
import type { ListWorkflowExecutionsRequest, WorkflowExecutionListItem } from '@/appsdk/sessions/spec/store';
import type {
	WorkflowAcceptTriggerEventCommand,
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowCancelExecutionCommand,
	WorkflowEntryDescription,
	WorkflowEntryDescriptionRequest,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecutionID,
	WorkflowExecutionReuseDraft,
	WorkflowPauseExecutionCommand,
	WorkflowPreparationRequest,
	WorkflowPreparationSummary,
	WorkflowPublishExecutionResultCommand,
	WorkflowRemoveTriggerRegistrationCommand,
	WorkflowResolveWaitCommand,
	WorkflowResponseControlCommand,
	WorkflowResponseOperationFacts,
	WorkflowResponseOperationFactsRequest,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSetWorkflowDestinationPreferencesCommand,
	WorkflowSignalExecutionCommand,
	WorkflowSubmissionCommand,
	WorkflowTriggerID,
	WorkflowTriggerRegistrationCommand,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/spec/workflow';
import type {
	WorkflowBindingOption,
	WorkflowBindingOptionRequest,
	WorkflowCatalogOption,
	WorkflowDestinationOptionRequest,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationTargetChoice,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/spec/workflow_base';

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

	/**
	 * Reads safe recorded facts for one selected Model operation.
	 * This is an on-demand detail read, not a Session hydration API.
	 */
	getWorkflowResponseOperationFacts(
		request: WorkflowResponseOperationFactsRequest
	): Promise<WorkflowResponseOperationFacts>;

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

	saveNextTurnInput(command: SaveNextTurnInputCommand): Promise<WorkflowSessionCommandReceipt>;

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

	/**
	 * Returns a safe immutable draft for a new execution based on historical
	 * accepted input. It does not return a raw execution graph.
	 */
	prepareExecutionReuseDraft(
		sessionID: SessionID,
		executionID: WorkflowExecutionID
	): Promise<WorkflowExecutionReuseDraft>;

	listWorkflowExecutions(request: ListWorkflowExecutionsRequest): Promise<WorkflowExecutionListItem[]>;

	/**
	 * Resolves the durable default Model selection used by Session and
	 * Workflow commands.
	 */
	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection>;
}
