import type {
	InstructionSkillPreviewRequest,
	InstructionSkillPreviewResult,
	RenameSessionCommand,
	SaveNextTurnInputCommand,
	UpdateSessionConfigurationCommand,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/appsdk/sessions/spec/base';
import type { CommandID, SessionArtifactSelection, SessionID } from '@/appsdk/sessions/spec/base_core';
import type { MCPAppContextUpdate } from '@/appsdk/sessions/spec/base_mcp';
import type {
	DirectToolResponse,
	ExecuteDirectToolCommand,
	ResolveDirectToolWaitCommand,
} from '@/appsdk/sessions/spec/base_tool';
import type {
	ListWorkflowExecutionsRequest,
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	WorkflowExecutionListItem,
	WorkflowSessionPage,
} from '@/appsdk/sessions/spec/store';
import type {
	RuntimeEventReplayResult,
	SessionCommandOutcomeReadResult,
	SessionLifecycleReadResult,
	UnifiedSessionReadResult,
	WorkflowAcceptTriggerEventCommand,
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowCancelExecutionCommand,
	WorkflowCommandMeta,
	WorkflowEntryDescription,
	WorkflowEntryDescriptionRequest,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecutionID,
	WorkflowExecutionReuseDraft,
	WorkflowMessageEditDraft,
	WorkflowPauseExecutionCommand,
	WorkflowPreparationRequest,
	WorkflowPreparationSummary,
	WorkflowPublishExecutionResultCommand,
	WorkflowRemoveTriggerRegistrationCommand,
	WorkflowResolveWaitCommand,
	WorkflowResponseOperationFacts,
	WorkflowResponseOperationFactsRequest,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSessionDeleteCommand,
	WorkflowSessionSubmissionRequest,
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
	WorkflowDestinationOverride,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationRef,
	WorkflowDestinationTargetChoice,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/spec/workflow_base';
import { DirectToolOrigin, DirectToolTargetKind, SessionWaitResolution } from '@/appsdk/sessions/spec/base_tool';
import { WorkflowTriggerRegistrationState, WorkflowWaitResolution } from '@/appsdk/sessions/spec/workflow';
import { WorkflowDestinationKind, WorkflowDestinationOverrideState } from '@/appsdk/sessions/spec/workflow_base';

import { apiDiagnostics } from '@/apis/api_diagnostics';
import { enumToWails, fromWails, goBytesToWails, jsonTextFromWails, toWails } from '@/apis/apiutils/transport';
import {
	workflowResponseOperationFactsFromWails,
	workflowRuntimeEventReplayResultFromWails,
	workflowSessionBindingOptionsFromWails,
	workflowSessionCatalogOptionsFromWails,
	workflowSessionCommandOutcomeReadResultFromWails,
	workflowSessionDestinationPreferencesFromWails,
	workflowSessionDestinationTargetChoicesFromWails,
	workflowSessionDirectToolResponseFromWails,
	workflowSessionEntryDescriptionFromWails,
	workflowSessionExecutionListFromWails,
	workflowSessionExecutionReuseDraftFromWails,
	workflowSessionLifecycleReadResultFromWails,
	workflowSessionPreparationSummaryFromWails,
	workflowSessionRuntimeCommandReceiptFromWails,
	workflowSessionTriggerRegistrationPresentationFromWails,
	workflowUnifiedSessionReadResultFromWails,
	workflowWorkflowMessageEditDraftFromWails,
} from '@/apis/sessions/workflowsession_projection';
import {
	ExportSemanticSession,
	ListWorkflowExecutions,
	ListWorkflowSessions,
	SearchWorkflowSessions,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/sessionstorewrapper';
import {
	AcceptTriggerEvent,
	ApplySessionPreferencesAndSubmit,
	CancelExecution,
	CreateSession,
	DeleteSession,
	EditAndResend,
	ExecuteDirectTool,
	ExecuteWorkItems,
	GetRuntimeEventsSince,
	GetSessionCommandOutcome,
	GetSessionLifecycleReadResult,
	GetSessionReadResult,
	GetTriggerRegistration,
	GetWorkflowDestinationPreferences,
	GetWorkflowEntryDescription,
	GetWorkflowResponseOperationFacts,
	ListTriggerRegistrations,
	ListWorkflowBindingOptions,
	ListWorkflowDestinationOptions,
	ListWorkflowOptions,
	PauseExecution,
	PrepareExecutionReuseDraft,
	PrepareMessageEditDraft,
	PrepareUserMessageSkillTemplate,
	PrepareWorkflowSubmission,
	PreviewInstructionSkill,
	PublishExecutionResult,
	RegisterWorkflowTriggers,
	RemoveTriggerRegistration,
	RenameSession,
	ResolveApplicationDefaultModel,
	ResolveDirectToolWait,
	ResolveWorkflowWait,
	ResumeExecution,
	RetryWorkItem,
	SaveNextTurnInput,
	SelectWorkflow,
	SetTriggerRegistrationState,
	SetWorkflowDestinationPreferences,
	SignalExecution,
	Submit,
	UpdateSessionConfiguration,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/workflowsessionwrapper';

type WailsSetTriggerRegistrationStateCommand = Parameters<typeof SetTriggerRegistrationState>[0];
type WailsResolveWorkflowWaitCommand = Parameters<typeof ResolveWorkflowWait>[0];
type WailsExecuteDirectToolCommand = Parameters<typeof ExecuteDirectTool>[0];
type WailsResolveDirectToolWaitCommand = Parameters<typeof ResolveDirectToolWait>[0];
type WailsPublishExecutionResultCommand = Parameters<typeof PublishExecutionResult>[0];
type WailsRemoveTriggerRegistrationCommand = Parameters<typeof RemoveTriggerRegistration>[0];
type WailsRegisterWorkflowTriggersCommand = Parameters<typeof RegisterWorkflowTriggers>[0];
type WailsWorkflowBindingOptionRequest = Parameters<typeof ListWorkflowBindingOptions>[0];
type WailsWorkflowSelectionRequest = Parameters<typeof SelectWorkflow>[2];
type WailsWorkflowEntryDescriptionRequest = Parameters<typeof GetWorkflowEntryDescription>[0];
type WailsWorkflowSessionCreateCommand = Parameters<typeof CreateSession>[0];
type WailsSetWorkflowDestinationPreferencesCommand = Parameters<typeof SetWorkflowDestinationPreferences>[0];
type WailsWorkflowDestinationOptionRequest = Parameters<typeof ListWorkflowDestinationOptions>[0];
type WailsApplySessionPreferencesAndSubmitCommand = Parameters<typeof ApplySessionPreferencesAndSubmit>[0];
type WailsSaveNextTurnInputCommand = Parameters<typeof SaveNextTurnInput>[0];

function workflowMetaToWails(meta: WorkflowCommandMeta) {
	return {
		id: meta.id,
		expectedWorkflowRevision: meta.expectedWorkflowRevision,
		expectedExecutionRevision: meta.expectedExecutionRevision,
		expectedBindingGeneration: meta.expectedBindingGeneration,
	};
}

function sessionMetaToWails(meta: WorkflowSessionCommandMeta) {
	return {
		id: meta.id,
		expectedBaseRevision: meta.expectedBaseRevision,
		expectedWorkflowRevision: meta.expectedWorkflowRevision,
		expectedTurnRevision: meta.expectedTurnRevision,
		expectedExecutionRevision: meta.expectedExecutionRevision,
		expectedBindingGeneration: meta.expectedBindingGeneration,
	};
}

function workflowSelectionToWails(selection: WorkflowSelectionRequest): WailsWorkflowSelectionRequest {
	return toWails<WailsWorkflowSelectionRequest>({
		workflow: {
			rootID: selection.workflow.rootID,
			artifactID: selection.workflow.artifactID,
			expectedRevision: selection.workflow.expectedRevision,
			expectedDigest: selection.workflow.expectedDigest,
		},
		...(selection.bindings === undefined ? {} : { bindings: selection.bindings }),
	});
}

function workflowDestinationRefToWails(
	destination: WorkflowDestinationRef,
	operation: string
): Record<string, unknown> {
	return {
		...destination,
		kind: enumToWails(destination.kind, WorkflowDestinationKind, `${operation}.kind`),
	};
}

function workflowDestinationOverrideToWails(
	override: WorkflowDestinationOverride,
	operation: string
): Record<string, unknown> {
	const { destination, state, ...rest } = override;

	return {
		...rest,
		destination: workflowDestinationRefToWails(destination, `${operation}.destination`),
		state: enumToWails(state, WorkflowDestinationOverrideState, `${operation}.state`),
	};
}

function workflowDestinationOverridesToWails(
	overrides: WorkflowDestinationOverride[] | undefined,
	operation: string
): Record<string, unknown>[] | undefined {
	return overrides?.map((override, index) => workflowDestinationOverrideToWails(override, `${operation}[${index}]`));
}

function workflowBindingOptionRequestToWails(request: WorkflowBindingOptionRequest): WailsWorkflowBindingOptionRequest {
	const output: WailsWorkflowBindingOptionRequest = {
		bindingKey: request.bindingKey,
	};

	if (request.sessionID !== undefined) {
		output.sessionID = request.sessionID;
	}

	if (request.selection !== undefined) {
		output.selection = request.selection === null ? null : workflowSelectionToWails(request.selection);
	}

	if (request.candidates !== undefined) {
		output.candidates = request.candidates;
	}

	return output;
}

function workflowDestinationOptionRequestToWails(
	request: WorkflowDestinationOptionRequest
): WailsWorkflowDestinationOptionRequest {
	const { destination, selection, candidates, ...rest } = request;

	return toWails<WailsWorkflowDestinationOptionRequest>({
		...rest,
		destination: workflowDestinationRefToWails(destination, 'WorkflowDestinationOptionRequest.destination'),
		...(selection === undefined
			? {}
			: {
					selection: workflowSelectionToWails(selection),
				}),
		...(candidates === undefined ? {} : { candidates }),
	});
}

function workflowEntryDescriptionRequestToWails(
	request: WorkflowEntryDescriptionRequest
): WailsWorkflowEntryDescriptionRequest {
	const { selection, ...rest } = request;

	return toWails<WailsWorkflowEntryDescriptionRequest>({
		...rest,
		...(selection === undefined ? {} : { selection: workflowSelectionToWails(selection) }),
	});
}

function createSessionCommandToWails(command: WorkflowSessionCreateCommand): WailsWorkflowSessionCreateCommand {
	const { workflow, owner, ...rest } = command;

	return toWails<WailsWorkflowSessionCreateCommand>({
		...rest,
		meta: sessionMetaToWails(command.meta),
		...(owner === undefined ? {} : { owner: owner as WailsWorkflowSessionCreateCommand['owner'] }),
		...(workflow === undefined ? {} : { workflow: workflowSelectionToWails(workflow) }),
	});
}

function saveNextTurnInputCommandToWails(command: SaveNextTurnInputCommand): WailsSaveNextTurnInputCommand {
	const { input, ...rest } = command;

	return toWails<WailsSaveNextTurnInputCommand>({
		...rest,
		input: withWailsAppContext(input, 'SaveNextTurnInput.input'),
	});
}

export function appContextUpdateToWails(update: MCPAppContextUpdate, operation: string): Record<string, unknown> {
	const { content, ...rest } = update;

	return {
		...rest,
		...(content === undefined
			? {}
			: {
					content: content.map((item, index) => {
						const { data, ...contentRest } = item;

						return {
							...contentRest,
							...(data === undefined
								? {}
								: {
										data: goBytesToWails(data, `${operation}.content[${index}].data`),
									}),
						};
					}),
				}),
	};
}

export function withWailsAppContext(
	value: { appContext?: MCPAppContextUpdate[] },
	operation: string
): Record<string, unknown> {
	const { appContext, ...rest } = value;

	return {
		...rest,
		...(appContext === undefined
			? {}
			: {
					appContext: appContext.map((update, index) =>
						appContextUpdateToWails(update, `${operation}.appContext[${index}]`)
					),
				}),
	};
}

function submitCommandToWails(command: WorkflowSubmissionCommand) {
	const { configuration, destinationOverrides, input, workflowSelection, ...rest } = command;
	const { message, ...inputRest } = input;

	return {
		...rest,
		meta: sessionMetaToWails(command.meta),
		input: {
			...inputRest,
			...(message === undefined
				? {}
				: {
						message: withWailsAppContext(message, 'SubmitCommand.input.message'),
					}),
		},
		...(configuration === undefined ? {} : { configuration }),
		...(destinationOverrides === undefined
			? {}
			: {
					destinationOverrides: workflowDestinationOverridesToWails(
						destinationOverrides,
						'SubmitCommand.destinationOverrides'
					),
				}),
		...(workflowSelection === undefined ? {} : { workflowSelection: workflowSelectionToWails(workflowSelection) }),
	};
}

function workflowSessionSubmissionRequestToWails(
	request: WorkflowSessionSubmissionRequest,
	operation: string
): Record<string, unknown> {
	const { destinationOverrides, input, workflowSelection, ...rest } = request;
	const { message, ...inputRest } = input;

	return {
		...rest,
		input: {
			...inputRest,
			...(message === undefined
				? {}
				: {
						message: withWailsAppContext(message, `${operation}.input.message`),
					}),
		},
		...(destinationOverrides === undefined
			? {}
			: {
					destinationOverrides: workflowDestinationOverridesToWails(
						destinationOverrides,
						`${operation}.destinationOverrides`
					),
				}),
		...(workflowSelection === undefined
			? {}
			: {
					workflowSelection: workflowSelectionToWails(workflowSelection),
				}),
	};
}

function applySessionPreferencesAndSubmitCommandToWails(
	command: WorkflowApplySessionPreferencesAndSubmitCommand
): WailsApplySessionPreferencesAndSubmitCommand {
	const { meta, sessionDefaults, destinationPreferences, submission, ...rest } = command;

	return toWails<WailsApplySessionPreferencesAndSubmitCommand>({
		...rest,
		meta: sessionMetaToWails(meta),
		...(sessionDefaults === undefined ? {} : { sessionDefaults }),
		...(destinationPreferences === undefined
			? {}
			: {
					destinationPreferences: workflowDestinationOverridesToWails(
						destinationPreferences,
						'ApplySessionPreferencesAndSubmitCommand.destinationPreferences'
					),
				}),
		submission: workflowSessionSubmissionRequestToWails(
			submission,
			'ApplySessionPreferencesAndSubmitCommand.submission'
		),
	});
}

function workflowPreparationRequestToWails(request: WorkflowPreparationRequest) {
	const { configuration, destinationOverrides, input, workflowSelection, ...rest } = request;
	const { message, ...inputRest } = input;

	return {
		...rest,
		input: {
			...inputRest,
			...(message === undefined
				? {}
				: {
						message: withWailsAppContext(message, 'WorkflowPreparationRequest.input.message'),
					}),
		},
		...(configuration === undefined ? {} : { configuration }),
		...(destinationOverrides === undefined
			? {}
			: {
					destinationOverrides: workflowDestinationOverridesToWails(
						destinationOverrides,
						'WorkflowPreparationRequest.destinationOverrides'
					),
				}),
		...(workflowSelection === undefined ? {} : { workflowSelection: workflowSelectionToWails(workflowSelection) }),
	};
}

function publishExecutionResultCommandToWails(
	command: WorkflowPublishExecutionResultCommand
): WailsPublishExecutionResultCommand {
	return toWails<WailsPublishExecutionResultCommand>({
		...command,
		meta: sessionMetaToWails(command.meta),
	});
}

function removeTriggerRegistrationCommandToWails(
	command: WorkflowRemoveTriggerRegistrationCommand
): WailsRemoveTriggerRegistrationCommand {
	return toWails<WailsRemoveTriggerRegistrationCommand>({
		...command,
		meta: sessionMetaToWails(command.meta),
	});
}

function registerWorkflowTriggersCommandToWails(
	command: WorkflowTriggerRegistrationCommand
): WailsRegisterWorkflowTriggersCommand {
	const { workflowSelection, ...rest } = command;

	return toWails<WailsRegisterWorkflowTriggersCommand>({
		...rest,
		meta: sessionMetaToWails(command.meta),
		...(workflowSelection === undefined ? {} : { workflowSelection: workflowSelectionToWails(workflowSelection) }),
	});
}

function setWorkflowDestinationPreferencesCommandToWails(
	command: WorkflowSetWorkflowDestinationPreferencesCommand
): WailsSetWorkflowDestinationPreferencesCommand {
	const { overrides, workflowSelection, ...rest } = command;

	return toWails<WailsSetWorkflowDestinationPreferencesCommand>({
		...rest,
		meta: sessionMetaToWails(command.meta),
		overrides: workflowDestinationOverridesToWails(overrides, 'SetWorkflowDestinationPreferencesCommand.overrides'),
		...(workflowSelection === undefined ? {} : { workflowSelection: workflowSelectionToWails(workflowSelection) }),
	});
}

function deleteSessionCommandToWails(command: WorkflowSessionDeleteCommand) {
	return {
		...command,
		meta: sessionMetaToWails(command.meta),
	};
}

function triggerRegistrationStateCommandToWails(
	command: WorkflowSetTriggerRegistrationStateCommand
): WailsSetTriggerRegistrationStateCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		state: enumToWails<WorkflowTriggerRegistrationState, WailsSetTriggerRegistrationStateCommand['state']>(
			command.state,
			WorkflowTriggerRegistrationState,
			'SetTriggerRegistrationStateCommand.state'
		),
	};
}

function resolveWorkflowWaitCommandToWails(command: WorkflowResolveWaitCommand): WailsResolveWorkflowWaitCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		resolution: enumToWails<WorkflowWaitResolution, WailsResolveWorkflowWaitCommand['resolution']>(
			command.resolution,
			WorkflowWaitResolution,
			'ResolveWorkflowWaitCommand.resolution'
		),
	};
}

function directToolCommandToWails(command: ExecuteDirectToolCommand): WailsExecuteDirectToolCommand {
	const { origin, target, ...rest } = command;

	return {
		...rest,
		...(origin === undefined
			? {}
			: {
					origin: enumToWails(origin, DirectToolOrigin, 'ExecuteDirectToolCommand.origin'),
				}),
		target: {
			...target,
			kind: enumToWails(target.kind, DirectToolTargetKind, 'ExecuteDirectToolCommand.target.kind'),
		},
	};
}

function resolveDirectToolWaitCommandToWails(command: ResolveDirectToolWaitCommand): WailsResolveDirectToolWaitCommand {
	return {
		...command,
		resolution: enumToWails<SessionWaitResolution, WailsResolveDirectToolWaitCommand['resolution']>(
			command.resolution,
			SessionWaitResolution,
			'ResolveDirectToolWaitCommand.resolution'
		),
	};
}

export async function getRuntimeSessionReadResult(sessionID: SessionID): Promise<UnifiedSessionReadResult> {
	return workflowUnifiedSessionReadResultFromWails(
		await GetSessionReadResult(sessionID as Parameters<typeof GetSessionReadResult>[0]),
		'GetSessionReadResult'
	);
}

export async function getRuntimeEventsSince(
	sessionID: SessionID,
	eventStreamID: string,
	afterEventSequence: number
): Promise<RuntimeEventReplayResult> {
	return workflowRuntimeEventReplayResultFromWails(
		await GetRuntimeEventsSince(
			sessionID as Parameters<typeof GetRuntimeEventsSince>[0],
			eventStreamID as Parameters<typeof GetRuntimeEventsSince>[1],
			afterEventSequence as Parameters<typeof GetRuntimeEventsSince>[2]
		),
		'GetRuntimeEventsSince'
	);
}

export async function getSessionLifecycleReadResult(sessionID: SessionID): Promise<SessionLifecycleReadResult> {
	return workflowSessionLifecycleReadResultFromWails(
		await GetSessionLifecycleReadResult(sessionID as Parameters<typeof GetSessionLifecycleReadResult>[0]),
		'GetSessionLifecycleReadResult'
	);
}

export async function getSessionCommandOutcome(
	sessionID: SessionID,
	commandID: CommandID
): Promise<SessionCommandOutcomeReadResult> {
	return workflowSessionCommandOutcomeReadResultFromWails(
		await GetSessionCommandOutcome(
			sessionID as Parameters<typeof GetSessionCommandOutcome>[0],
			commandID as Parameters<typeof GetSessionCommandOutcome>[1]
		),
		'GetSessionCommandOutcome'
	);
}

export async function prepareMessageEditDraft(
	sessionID: SessionID,
	messageID: string
): Promise<WorkflowMessageEditDraft> {
	return workflowWorkflowMessageEditDraftFromWails(
		await PrepareMessageEditDraft(
			sessionID as Parameters<typeof PrepareMessageEditDraft>[0],
			messageID as Parameters<typeof PrepareMessageEditDraft>[1]
		),
		'PrepareMessageEditDraft'
	);
}

export async function prepareExecutionReuseDraft(
	sessionID: SessionID,
	executionID: WorkflowExecutionID
): Promise<WorkflowExecutionReuseDraft> {
	return workflowSessionExecutionReuseDraftFromWails(
		await PrepareExecutionReuseDraft(
			sessionID as Parameters<typeof PrepareExecutionReuseDraft>[0],
			executionID as Parameters<typeof PrepareExecutionReuseDraft>[1]
		),
		'PrepareExecutionReuseDraft'
	);
}

export async function getTriggerRegistration(
	sessionID: SessionID,
	triggerID: WorkflowTriggerID
): Promise<WorkflowTriggerRegistrationPresentation> {
	return workflowSessionTriggerRegistrationPresentationFromWails(
		await GetTriggerRegistration(
			sessionID as Parameters<typeof GetTriggerRegistration>[0],
			triggerID as Parameters<typeof GetTriggerRegistration>[1]
		),
		'GetTriggerRegistration'
	);
}

export async function getWorkflowDestinationPreferences(
	sessionID: SessionID,
	selection?: WorkflowSelectionRequest
): Promise<[WorkflowDestinationPreferenceSet, boolean]> {
	return workflowSessionDestinationPreferencesFromWails(
		await GetWorkflowDestinationPreferences(
			sessionID as Parameters<typeof GetWorkflowDestinationPreferences>[0],
			selection === undefined ? null : workflowSelectionToWails(selection)
		),
		'GetWorkflowDestinationPreferences'
	);
}

export async function listTriggerRegistrations(
	sessionID: SessionID
): Promise<WorkflowTriggerRegistrationPresentation[]> {
	const values = (await ListTriggerRegistrations(sessionID as Parameters<typeof ListTriggerRegistrations>[0])) ?? [];

	return values.map((value, index) =>
		workflowSessionTriggerRegistrationPresentationFromWails(value, `ListTriggerRegistrations[${index}]`)
	);
}

export async function listWorkflowBindingOptions(
	request: WorkflowBindingOptionRequest
): Promise<WorkflowBindingOption[]> {
	return workflowSessionBindingOptionsFromWails(
		(await ListWorkflowBindingOptions(workflowBindingOptionRequestToWails(request))) ?? [],
		'ListWorkflowBindingOptions'
	);
}

export async function listWorkflowDestinationOptions(
	request: WorkflowDestinationOptionRequest
): Promise<WorkflowDestinationTargetChoice[]> {
	return workflowSessionDestinationTargetChoicesFromWails(
		(await ListWorkflowDestinationOptions(workflowDestinationOptionRequestToWails(request))) ?? [],
		'ListWorkflowDestinationOptions'
	);
}

export async function listWorkflowOptions(): Promise<WorkflowCatalogOption[]> {
	return workflowSessionCatalogOptionsFromWails(await ListWorkflowOptions(), 'ListWorkflowOptions');
}

export async function getWorkflowEntryDescription(
	request: WorkflowEntryDescriptionRequest
): Promise<WorkflowEntryDescription> {
	return workflowSessionEntryDescriptionFromWails(
		await GetWorkflowEntryDescription(workflowEntryDescriptionRequestToWails(request)),
		'GetWorkflowEntryDescription'
	);
}

export async function getWorkflowResponseOperationFacts(
	request: WorkflowResponseOperationFactsRequest
): Promise<WorkflowResponseOperationFacts> {
	const result = workflowResponseOperationFactsFromWails(
		await GetWorkflowResponseOperationFacts(
			toWails<Parameters<typeof GetWorkflowResponseOperationFacts>[0]>({
				target: { ...request.target },
				operationID: request.operationID,
			})
		),
		'GetWorkflowResponseOperationFacts'
	);

	if (
		result.sessionID !== request.target.sessionID ||
		result.executionID !== request.target.executionID ||
		result.workItemID !== request.target.workItemID ||
		result.operation.operationID !== request.operationID
	) {
		throw new Error('GetWorkflowResponseOperationFacts returned facts for another response operation.');
	}

	return result;
}

export async function prepareWorkflowSubmission(
	request: WorkflowPreparationRequest
): Promise<WorkflowPreparationSummary> {
	return workflowSessionPreparationSummaryFromWails(
		await PrepareWorkflowSubmission(
			workflowPreparationRequestToWails(request) as Parameters<typeof PrepareWorkflowSubmission>[0]
		),
		'PrepareWorkflowSubmission'
	);
}

export async function createSession(command: WorkflowSessionCreateCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await CreateSession(createSessionCommandToWails(command) as Parameters<typeof CreateSession>[0]),
		'CreateSession'
	);
}

export async function saveNextTurnInput(command: SaveNextTurnInputCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await SaveNextTurnInput(saveNextTurnInputCommandToWails(command)),
		'SaveNextTurnInput'
	);
}

export async function submit(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await Submit(submitCommandToWails(command) as Parameters<typeof Submit>[0]),
		'Submit'
	);
}

export async function applySessionPreferencesAndSubmit(
	command: WorkflowApplySessionPreferencesAndSubmitCommand
): Promise<WorkflowSessionCommandReceipt> {
	try {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ApplySessionPreferencesAndSubmit(applySessionPreferencesAndSubmitCommandToWails(command)),
			'ApplySessionPreferencesAndSubmit'
		);
	} catch (error) {
		apiDiagnostics.reportError('transport.apply-submit.failed', error, {
			commandID: command.meta.id,
			sessionID: command.sessionID,
		});
		throw error;
	}
}

export async function selectWorkflow(
	meta: WorkflowSessionCommandMeta,
	sessionID: SessionID,
	selection: WorkflowSelectionRequest
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await SelectWorkflow(
			sessionMetaToWails(meta) as Parameters<typeof SelectWorkflow>[0],
			sessionID as Parameters<typeof SelectWorkflow>[1],
			workflowSelectionToWails(selection)
		),
		'SelectWorkflow'
	);
}

export async function setWorkflowDestinationPreferences(
	command: WorkflowSetWorkflowDestinationPreferencesCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await SetWorkflowDestinationPreferences(setWorkflowDestinationPreferencesCommandToWails(command)),
		'SetWorkflowDestinationPreferences'
	);
}

export async function registerWorkflowTriggers(
	command: WorkflowTriggerRegistrationCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await RegisterWorkflowTriggers(registerWorkflowTriggersCommandToWails(command)),
		'RegisterWorkflowTriggers'
	);
}

export async function removeTriggerRegistration(
	command: WorkflowRemoveTriggerRegistrationCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await RemoveTriggerRegistration(removeTriggerRegistrationCommandToWails(command)),
		'RemoveTriggerRegistration'
	);
}

export async function setTriggerRegistrationState(
	command: WorkflowSetTriggerRegistrationStateCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await SetTriggerRegistrationState(triggerRegistrationStateCommandToWails(command)),
		'SetTriggerRegistrationState'
	);
}

export async function acceptTriggerEvent(
	command: WorkflowAcceptTriggerEventCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await AcceptTriggerEvent(command as Parameters<typeof AcceptTriggerEvent>[0]),
		'AcceptTriggerEvent'
	);
}

export async function signalExecution(command: WorkflowSignalExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await SignalExecution(command as Parameters<typeof SignalExecution>[0]),
		'SignalExecution'
	);
}

export async function executeWorkItems(
	command: WorkflowExecuteWorkItemsCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await ExecuteWorkItems(command as Parameters<typeof ExecuteWorkItems>[0]),
		'ExecuteWorkItems'
	);
}

export async function retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await RetryWorkItem(command as Parameters<typeof RetryWorkItem>[0]),
		'RetryWorkItem'
	);
}

export async function pauseExecution(command: WorkflowPauseExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await PauseExecution(command as Parameters<typeof PauseExecution>[0]),
		'PauseExecution'
	);
}

export async function resumeExecution(command: WorkflowResumeExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await ResumeExecution(command as Parameters<typeof ResumeExecution>[0]),
		'ResumeExecution'
	);
}

export async function cancelExecution(command: WorkflowCancelExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await CancelExecution(command as Parameters<typeof CancelExecution>[0]),
		'CancelExecution'
	);
}

export async function resolveWorkflowWait(command: WorkflowResolveWaitCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await ResolveWorkflowWait(resolveWorkflowWaitCommandToWails(command)),
		'ResolveWorkflowWait'
	);
}

export async function updateSessionConfiguration(
	command: UpdateSessionConfigurationCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await UpdateSessionConfiguration(command as Parameters<typeof UpdateSessionConfiguration>[0]),
		'UpdateSessionConfiguration'
	);
}

export async function renameSession(command: RenameSessionCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await RenameSession(command as Parameters<typeof RenameSession>[0]),
		'RenameSession'
	);
}

export async function deleteSession(command: WorkflowSessionDeleteCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await DeleteSession(deleteSessionCommandToWails(command) as Parameters<typeof DeleteSession>[0]),
		'DeleteSession'
	);
}

export async function editAndResend(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await EditAndResend(submitCommandToWails(command) as Parameters<typeof EditAndResend>[0]),
		'EditAndResend'
	);
}

export async function prepareUserMessageSkillTemplate(
	command: UserMessageSkillTemplatePreparationRequest
): Promise<UserMessageSkillTemplateResult> {
	return (await PrepareUserMessageSkillTemplate(
		command as Parameters<typeof PrepareUserMessageSkillTemplate>[0]
	)) as UserMessageSkillTemplateResult;
}

export async function previewInstructionSkill(
	command: InstructionSkillPreviewRequest
): Promise<InstructionSkillPreviewResult> {
	return (await PreviewInstructionSkill(
		command as Parameters<typeof PreviewInstructionSkill>[0]
	)) as InstructionSkillPreviewResult;
}

export async function executeDirectTool(command: ExecuteDirectToolCommand): Promise<DirectToolResponse> {
	return workflowSessionDirectToolResponseFromWails(
		await ExecuteDirectTool(directToolCommandToWails(command)),
		'ExecuteDirectTool'
	);
}

export async function resolveDirectToolWait(command: ResolveDirectToolWaitCommand): Promise<DirectToolResponse> {
	return workflowSessionDirectToolResponseFromWails(
		await ResolveDirectToolWait(resolveDirectToolWaitCommandToWails(command)),
		'ResolveDirectToolWait'
	);
}

export async function publishExecutionResult(
	command: WorkflowPublishExecutionResultCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await PublishExecutionResult(publishExecutionResultCommandToWails(command)),
		'PublishExecutionResult'
	);
}

export async function listWorkflowSessions(request: ListWorkflowSessionsRequest): Promise<WorkflowSessionPage> {
	return fromWails<WorkflowSessionPage>(
		await ListWorkflowSessions(request as Parameters<typeof ListWorkflowSessions>[0])
	);
}

export async function searchWorkflowSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage> {
	return fromWails<WorkflowSessionPage>(
		await SearchWorkflowSessions(request as Parameters<typeof SearchWorkflowSessions>[0])
	);
}

export async function listWorkflowExecutions(
	request: ListWorkflowExecutionsRequest
): Promise<WorkflowExecutionListItem[]> {
	return workflowSessionExecutionListFromWails(
		await ListWorkflowExecutions(request as Parameters<typeof ListWorkflowExecutions>[0]),
		'ListWorkflowExecutions'
	);
}

export async function exportSemanticSession(sessionID: SessionID): Promise<string> {
	return jsonTextFromWails(
		await ExportSemanticSession(sessionID as Parameters<typeof ExportSemanticSession>[0]),
		'ExportSemanticSession'
	);
}

export async function resolveApplicationDefaultModel(): Promise<SessionArtifactSelection> {
	return fromWails<SessionArtifactSelection>(await ResolveApplicationDefaultModel());
}
