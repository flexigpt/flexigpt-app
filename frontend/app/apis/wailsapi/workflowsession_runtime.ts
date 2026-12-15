import { Events } from '@wailsio/runtime';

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
	ResumeTurnCommand,
	RetryCallCommand,
	SetAutomationHoldCommand,
	SkipCallCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/spec/session/base';
import type { SessionArtifactSelection, SessionCommandMeta, SessionID, TurnID } from '@/spec/session/base_core';
import type {
	MCPAppContextUpdate,
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/spec/session/base_mcp';
import type {
	DirectToolResponse,
	ExecuteDirectToolCommand,
	ResolveDirectToolWaitCommand,
} from '@/spec/session/base_tool';
import type {
	ListWorkflowExecutionsRequest,
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowExecutionListItem,
	WorkflowSessionPage,
} from '@/spec/session/store';
import type {
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowAcceptTriggerEventCommand,
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowCancelExecutionCommand,
	WorkflowCommandMeta,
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
	WorkflowSessionSubmissionRequest,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSetWorkflowDestinationPreferencesCommand,
	WorkflowSignalExecutionCommand,
	WorkflowSubmissionCommand,
	WorkflowTriggerID,
	WorkflowTriggerRegistrationCommand,
	WorkflowTriggerRegistrationPresentation,
} from '@/spec/session/workflow';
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
} from '@/spec/session/workflow_base';
import { SessionAutomationHoldScope, SessionRuntimeEventKind } from '@/spec/session/base';
import { DirectToolOrigin, DirectToolTargetKind, SessionWaitResolution } from '@/spec/session/base_tool';
import { WorkflowTriggerRegistrationState, WorkflowWaitResolution } from '@/spec/session/workflow';
import { WorkflowDestinationKind, WorkflowDestinationOverrideState } from '@/spec/session/workflow_base';

import { chatTrace, chatTraceError } from '@/lib/chat_trace';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';
import { enumToWails, fromWails, goBytesToWails, toWails } from '@/apis/wailsapi/transport';
import {
	workflowSessionBindingOptionsFromWails,
	workflowSessionCatalogOptionsFromWails,
	workflowSessionConversationProjectionFromWails,
	workflowSessionDestinationPreferencesFromWails,
	workflowSessionDestinationTargetChoicesFromWails,
	workflowSessionDirectToolResponseFromWails,
	workflowSessionEntryDescriptionFromWails,
	workflowSessionEventFromWails,
	workflowSessionExecutionFromWails,
	workflowSessionExecutionListFromWails,
	workflowSessionFromWails,
	workflowSessionPreparationSummaryFromWails,
	workflowSessionReadResultFromWails,
	workflowSessionRuntimeCommandReceiptFromWails,
	workflowSessionSemanticSessionExportFromWails,
	workflowSessionTriggerRegistrationPresentationFromWails,
	workflowSessionUnifiedSessionSnapshotFromWails,
	workflowSessionUnifiedTurnSnapshotFromWails,
	workflowSessionWorkflowProjectionFromWails,
} from '@/apis/wailsapi/workflowsession_projection';
import {
	ExportSemanticSession,
	ListWorkflowExecutions,
	ListWorkflowSessions,
	ReadWorkflow,
	ReadWorkflowExecution,
	ReadWorkflowSession,
	SearchWorkflowSessions,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/sessionstorewrapper';
import {
	AcceptTriggerEvent,
	ApplySessionPreferencesAndSubmit,
	CancelExecution,
	CancelTurn,
	CompleteCallAsError as completeToolCallWithError,
	ContinueTurn,
	CreateSession,
	DeleteSession,
	EditAndResend,
	ExecuteAppTool,
	ExecuteCalls,
	ExecuteDirectTool,
	ExecuteWorkItems,
	GetConversation,
	GetSessionReadResult,
	GetSessionSnapshot,
	GetTriggerRegistration,
	GetTurnSnapshot,
	GetWorkflowDestinationPreferences,
	GetWorkflowEntryDescription,
	ListTriggerRegistrations,
	ListWorkflowBindingOptions,
	ListWorkflowDestinationOptions,
	ListWorkflowOptions,
	OpenAppView,
	PauseExecution,
	PauseTurn,
	PrepareUserMessageSkillTemplate,
	PrepareWorkflowSubmission,
	PreviewInstructionSkill,
	PublishExecutionResult,
	ReadAppResource,
	RegisterWorkflowTriggers,
	RemoveTriggerRegistration,
	RenameSession,
	ResolveApplicationDefaultModel,
	ResolveDirectToolWait,
	ResolveTurnWait,
	ResolveWorkflowWait,
	ResumeExecution,
	ResumeTurn,
	RetryCall,
	RetryWorkItem,
	SelectWorkflow,
	SetAutomationHold,
	SetTriggerRegistrationState,
	SetWorkflowDestinationPreferences,
	SignalExecution,
	SkipCall,
	StageAppContext,
	Submit,
	UpdateContinuationInput,
	UpdateSessionConfiguration,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/workflowsessionwrapper';

const WORKFLOW_SESSION_RUNTIME_EVENT_NAME = 'workflow-session:event';

type RuntimeEventListener = (event: WorkflowSessionEvent) => void;

const runtimeEventListeners = new Set<RuntimeEventListener>();
let runtimeEventBridgeAttached = false;
let runtimeEventBridgeUnsubscribe: (() => void) | undefined;

type WailsSetTriggerRegistrationStateCommand = Parameters<typeof SetTriggerRegistrationState>[0];
type WailsResolveWorkflowWaitCommand = Parameters<typeof ResolveWorkflowWait>[0];
type WailsResolveTurnWaitCommand = Parameters<typeof ResolveTurnWait>[0];
type WailsSetAutomationHoldCommand = Parameters<typeof SetAutomationHold>[0];
type WailsExecuteDirectToolCommand = Parameters<typeof ExecuteDirectTool>[0];
type WailsResolveDirectToolWaitCommand = Parameters<typeof ResolveDirectToolWait>[0];
type WailsStageAppContextCommand = Parameters<typeof StageAppContext>[0];
type WailsUpdateContinuationInputCommand = Parameters<typeof UpdateContinuationInput>[0];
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

function runtimeEventPayload(raw: unknown): unknown {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return raw;
	}

	const envelope = raw as Record<string, unknown>;

	// Wails delivers an event envelope to Events.On. The workflow event is
	// stored in `data`; parsing the envelope itself makes `owner` undefined.
	if (
		envelope.name === WORKFLOW_SESSION_RUNTIME_EVENT_NAME &&
		Object.hasOwn(envelope, 'data') &&
		envelope.data !== undefined
	) {
		return envelope.data;
	}

	return raw;
}

function dispatchRuntimeEvent(raw: unknown): void {
	let event: WorkflowSessionEvent;

	try {
		event = workflowSessionEventFromWails(runtimeEventPayload(raw), WORKFLOW_SESSION_RUNTIME_EVENT_NAME);
	} catch (error) {
		console.error('Invalid WorkflowSession runtime event payload:', error, raw);
		return;
	}

	if (event.base?.kind !== SessionRuntimeEventKind.ModelOutputAppended) {
		chatTrace('transport.runtime-event.received', {
			sessionID: event.sessionID,
			owner: event.owner,
			baseKind: event.base?.kind,
			workflowKind: event.workflow?.kind,
		});
	}

	for (const listener of runtimeEventListeners) {
		try {
			listener(event);
		} catch (error) {
			console.error('WorkflowSession runtime event listener failed:', error);
		}
	}
}

function attachRuntimeEventBridge(): void {
	if (runtimeEventBridgeAttached) {
		return;
	}

	runtimeEventBridgeUnsubscribe = Events.On(WORKFLOW_SESSION_RUNTIME_EVENT_NAME, event => {
		dispatchRuntimeEvent(event);
	});
	runtimeEventBridgeAttached = true;
}

function detachRuntimeEventBridgeWhenUnused(): void {
	if (!runtimeEventBridgeAttached || runtimeEventListeners.size > 0) {
		return;
	}

	const unsubscribe = runtimeEventBridgeUnsubscribe;
	runtimeEventBridgeUnsubscribe = undefined;
	runtimeEventBridgeAttached = false;
	unsubscribe?.();
}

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
	const { workflow, ...rest } = command;

	return toWails<WailsWorkflowSessionCreateCommand>({
		...rest,
		meta: sessionMetaToWails(command.meta),
		...(workflow === undefined ? {} : { workflow: workflowSelectionToWails(workflow) }),
	});
}

function appContextUpdateToWails(update: MCPAppContextUpdate, operation: string): Record<string, unknown> {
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

function withWailsAppContext(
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

function updateContinuationInputCommandToWails(
	command: UpdateContinuationInputCommand
): WailsUpdateContinuationInputCommand {
	const { input, ...rest } = command;

	return toWails<WailsUpdateContinuationInputCommand>({
		...rest,
		input: withWailsAppContext(input, 'UpdateContinuationInputCommand.input'),
	});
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

function resolveTurnWaitCommandToWails(command: {
	meta: SessionCommandMeta;
	sessionID: SessionID;
	turnID: TurnID;
	waitID: string;
	resolution: SessionWaitResolution;
	input?: unknown;
}): WailsResolveTurnWaitCommand {
	return {
		...command,
		resolution: enumToWails<SessionWaitResolution, WailsResolveTurnWaitCommand['resolution']>(
			command.resolution,
			SessionWaitResolution,
			'ResolveTurnWaitCommand.resolution'
		),
	};
}

function automationHoldCommandToWails(command: SetAutomationHoldCommand): WailsSetAutomationHoldCommand {
	const { scope, ...rest } = command;

	return {
		...rest,
		...(scope === undefined
			? {}
			: {
					scope: enumToWails<SessionAutomationHoldScope, NonNullable<WailsSetAutomationHoldCommand['scope']>>(
						scope,
						SessionAutomationHoldScope,
						'SetAutomationHoldCommand.scope'
					),
				}),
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

function stageAppContextCommandToWails(command: MCPAppStageContextCommand): WailsStageAppContextCommand {
	const { update, ...rest } = command;

	return toWails<WailsStageAppContextCommand>({
		...rest,
		update: appContextUpdateToWails(update, 'StageAppContextCommand.update'),
	});
}

export class WailsWorkflowSessionAPI implements IWorkflowSessionTransportAPI {
	subscribeRuntimeEvents(listener: RuntimeEventListener): () => void {
		runtimeEventListeners.add(listener);
		attachRuntimeEventBridge();

		let stopped = false;

		return () => {
			if (stopped) {
				return;
			}

			stopped = true;
			runtimeEventListeners.delete(listener);
			detachRuntimeEventBridgeWhenUnused();
		};
	}

	async getSessionReadResult(sessionID: SessionID): Promise<UnifiedSessionReadResult> {
		return workflowSessionReadResultFromWails(
			await GetSessionReadResult(sessionID as Parameters<typeof GetSessionReadResult>[0]),
			'GetSessionReadResult'
		);
	}

	async getTriggerRegistration(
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

	async getWorkflowDestinationPreferences(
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

	async listTriggerRegistrations(sessionID: SessionID): Promise<WorkflowTriggerRegistrationPresentation[]> {
		const values = (await ListTriggerRegistrations(sessionID as Parameters<typeof ListTriggerRegistrations>[0])) ?? [];

		return values.map((value, index) =>
			workflowSessionTriggerRegistrationPresentationFromWails(value, `ListTriggerRegistrations[${index}]`)
		);
	}

	async listWorkflowBindingOptions(request: WorkflowBindingOptionRequest): Promise<WorkflowBindingOption[]> {
		return workflowSessionBindingOptionsFromWails(
			(await ListWorkflowBindingOptions(workflowBindingOptionRequestToWails(request))) ?? [],
			'ListWorkflowBindingOptions'
		);
	}

	async listWorkflowDestinationOptions(
		request: WorkflowDestinationOptionRequest
	): Promise<WorkflowDestinationTargetChoice[]> {
		return workflowSessionDestinationTargetChoicesFromWails(
			(await ListWorkflowDestinationOptions(workflowDestinationOptionRequestToWails(request))) ?? [],
			'ListWorkflowDestinationOptions'
		);
	}

	async listWorkflowOptions(): Promise<WorkflowCatalogOption[]> {
		return workflowSessionCatalogOptionsFromWails(await ListWorkflowOptions(), 'ListWorkflowOptions');
	}

	async getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest): Promise<WorkflowEntryDescription> {
		return workflowSessionEntryDescriptionFromWails(
			await GetWorkflowEntryDescription(workflowEntryDescriptionRequestToWails(request)),
			'GetWorkflowEntryDescription'
		);
	}

	async prepareWorkflowSubmission(request: WorkflowPreparationRequest): Promise<WorkflowPreparationSummary> {
		return workflowSessionPreparationSummaryFromWails(
			await PrepareWorkflowSubmission(
				workflowPreparationRequestToWails(request) as Parameters<typeof PrepareWorkflowSubmission>[0]
			),
			'PrepareWorkflowSubmission'
		);
	}

	async createSession(command: WorkflowSessionCreateCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await CreateSession(createSessionCommandToWails(command) as Parameters<typeof CreateSession>[0]),
			'CreateSession'
		);
	}

	async submit(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await Submit(submitCommandToWails(command) as Parameters<typeof Submit>[0]),
			'Submit'
		);
	}

	async applySessionPreferencesAndSubmit(
		command: WorkflowApplySessionPreferencesAndSubmitCommand
	): Promise<WorkflowSessionCommandReceipt> {
		chatTrace('transport.apply-submit.requested', {
			commandID: command.meta.id,
			sessionID: command.sessionID,
		});
		try {
			const receipt = workflowSessionRuntimeCommandReceiptFromWails(
				await ApplySessionPreferencesAndSubmit(applySessionPreferencesAndSubmitCommandToWails(command)),
				'ApplySessionPreferencesAndSubmit'
			);
			chatTrace('transport.apply-submit.receipt', {
				commandID: receipt.commandID,
				sessionID: receipt.sessionID || command.sessionID,
				accepted: receipt.accepted,
				committed: receipt.committed,
				pending: receipt.pending,
			});
			return receipt;
		} catch (error) {
			chatTraceError('transport.apply-submit.failed', error, {
				commandID: command.meta.id,
				sessionID: command.sessionID,
			});
			throw error;
		}
	}

	async selectWorkflow(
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

	async setWorkflowDestinationPreferences(
		command: WorkflowSetWorkflowDestinationPreferencesCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await SetWorkflowDestinationPreferences(setWorkflowDestinationPreferencesCommandToWails(command)),
			'SetWorkflowDestinationPreferences'
		);
	}

	async registerWorkflowTriggers(command: WorkflowTriggerRegistrationCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await RegisterWorkflowTriggers(registerWorkflowTriggersCommandToWails(command)),
			'RegisterWorkflowTriggers'
		);
	}

	async removeTriggerRegistration(
		command: WorkflowRemoveTriggerRegistrationCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await RemoveTriggerRegistration(removeTriggerRegistrationCommandToWails(command)),
			'RemoveTriggerRegistration'
		);
	}

	async setTriggerRegistrationState(
		command: WorkflowSetTriggerRegistrationStateCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await SetTriggerRegistrationState(triggerRegistrationStateCommandToWails(command)),
			'SetTriggerRegistrationState'
		);
	}

	async acceptTriggerEvent(command: WorkflowAcceptTriggerEventCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await AcceptTriggerEvent(command as Parameters<typeof AcceptTriggerEvent>[0]),
			'AcceptTriggerEvent'
		);
	}

	async signalExecution(command: WorkflowSignalExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await SignalExecution(command as Parameters<typeof SignalExecution>[0]),
			'SignalExecution'
		);
	}

	async executeWorkItems(command: WorkflowExecuteWorkItemsCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ExecuteWorkItems(command as Parameters<typeof ExecuteWorkItems>[0]),
			'ExecuteWorkItems'
		);
	}

	async retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await RetryWorkItem(command as Parameters<typeof RetryWorkItem>[0]),
			'RetryWorkItem'
		);
	}

	async pauseExecution(command: WorkflowPauseExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await PauseExecution(command as Parameters<typeof PauseExecution>[0]),
			'PauseExecution'
		);
	}

	async resumeExecution(command: WorkflowResumeExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ResumeExecution(command as Parameters<typeof ResumeExecution>[0]),
			'ResumeExecution'
		);
	}

	async cancelExecution(command: WorkflowCancelExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await CancelExecution(command as Parameters<typeof CancelExecution>[0]),
			'CancelExecution'
		);
	}

	async resolveWorkflowWait(command: WorkflowResolveWaitCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ResolveWorkflowWait(resolveWorkflowWaitCommandToWails(command)),
			'ResolveWorkflowWait'
		);
	}

	async updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await UpdateSessionConfiguration(command as Parameters<typeof UpdateSessionConfiguration>[0]),
			'UpdateSessionConfiguration'
		);
	}

	async renameSession(command: RenameSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await RenameSession(command as Parameters<typeof RenameSession>[0]),
			'RenameSession'
		);
	}

	async deleteSession(command: WorkflowSessionDeleteCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await DeleteSession(deleteSessionCommandToWails(command) as Parameters<typeof DeleteSession>[0]),
			'DeleteSession'
		);
	}

	async updateContinuationInput(command: UpdateContinuationInputCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await UpdateContinuationInput(updateContinuationInputCommandToWails(command)),
			'UpdateContinuationInput'
		);
	}

	async continueTurn(command: ContinueTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ContinueTurn(command as Parameters<typeof ContinueTurn>[0]),
			'ContinueTurn'
		);
	}

	async executeCalls(command: ExecuteCallsCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ExecuteCalls(command as Parameters<typeof ExecuteCalls>[0]),
			'ExecuteCalls'
		);
	}

	async retryCall(command: RetryCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await RetryCall(command as Parameters<typeof RetryCall>[0]),
			'retryCall'
		);
	}

	async skipCall(command: SkipCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await SkipCall(command as Parameters<typeof SkipCall>[0]),
			'SkipCall'
		);
	}

	async completeCallAsError(command: CompleteCallAsErrorCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await completeToolCallWithError(command as Parameters<typeof completeToolCallWithError>[0]),
			'CompleteCallAsError'
		);
	}

	async resolveTurnWait(command: {
		meta: SessionCommandMeta;
		sessionID: SessionID;
		turnID: TurnID;
		waitID: string;
		resolution: SessionWaitResolution;
		input?: unknown;
	}): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ResolveTurnWait(resolveTurnWaitCommandToWails(command)),
			'ResolveTurnWait'
		);
	}

	async setAutomationHold(command: SetAutomationHoldCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await SetAutomationHold(automationHoldCommandToWails(command)),
			'SetAutomationHold'
		);
	}

	async pauseTurn(command: PauseTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await PauseTurn(command as Parameters<typeof PauseTurn>[0]),
			'pauseTurn'
		);
	}

	async resumeTurn(command: ResumeTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ResumeTurn(command as Parameters<typeof ResumeTurn>[0]),
			'resumeTurn'
		);
	}

	async cancelTurn(command: CancelTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await CancelTurn(command as Parameters<typeof CancelTurn>[0]),
			'cancelTurn'
		);
	}

	async editAndResend(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await EditAndResend(submitCommandToWails(command) as Parameters<typeof EditAndResend>[0]),
			'EditAndResend'
		);
	}

	async prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult> {
		return (await PrepareUserMessageSkillTemplate(
			command as Parameters<typeof PrepareUserMessageSkillTemplate>[0]
		)) as UserMessageSkillTemplateResult;
	}

	async previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult> {
		return (await PreviewInstructionSkill(
			command as Parameters<typeof PreviewInstructionSkill>[0]
		)) as InstructionSkillPreviewResult;
	}

	async openAppView(command: MCPAppOpenViewCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await OpenAppView(command as Parameters<typeof OpenAppView>[0]),
			'OpenAppView'
		);
	}

	async executeAppTool(command: MCPAppExecuteToolCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await ExecuteAppTool(command as Parameters<typeof ExecuteAppTool>[0]),
			'ExecuteAppTool'
		);
	}

	async stageAppContext(command: MCPAppStageContextCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await StageAppContext(stageAppContextCommandToWails(command)),
			'StageAppContext'
		);
	}

	async readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return fromWails<MCPAppResourceReadResult>(await ReadAppResource(request as Parameters<typeof ReadAppResource>[0]));
	}

	async executeDirectTool(command: ExecuteDirectToolCommand): Promise<DirectToolResponse> {
		return workflowSessionDirectToolResponseFromWails(
			await ExecuteDirectTool(directToolCommandToWails(command)),
			'ExecuteDirectTool'
		);
	}

	async resolveDirectToolWait(command: ResolveDirectToolWaitCommand): Promise<DirectToolResponse> {
		return workflowSessionDirectToolResponseFromWails(
			await ResolveDirectToolWait(resolveDirectToolWaitCommandToWails(command)),
			'ResolveDirectToolWait'
		);
	}

	async publishExecutionResult(command: WorkflowPublishExecutionResultCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await PublishExecutionResult(publishExecutionResultCommandToWails(command)),
			'PublishExecutionResult'
		);
	}

	async getConversation(sessionID: SessionID): Promise<ConversationProjection> {
		return workflowSessionConversationProjectionFromWails(
			await GetConversation(sessionID as Parameters<typeof GetConversation>[0]),
			'GetConversation'
		);
	}

	async getSessionSnapshot(sessionID: SessionID): Promise<UnifiedSessionSnapshot> {
		return workflowSessionUnifiedSessionSnapshotFromWails(
			await GetSessionSnapshot(sessionID as Parameters<typeof GetSessionSnapshot>[0]),
			'GetSessionSnapshot'
		);
	}

	async getTurnSnapshot(turnID: TurnID): Promise<UnifiedTurnSnapshot> {
		return workflowSessionUnifiedTurnSnapshotFromWails(
			await GetTurnSnapshot(turnID as Parameters<typeof GetTurnSnapshot>[0]),
			'GetTurnSnapshot'
		);
	}

	async readWorkflow(sessionID: SessionID): Promise<WorkflowProjection> {
		return workflowSessionWorkflowProjectionFromWails(
			await ReadWorkflow(sessionID as Parameters<typeof ReadWorkflow>[0]),
			'ReadWorkflow'
		);
	}

	async readWorkflowSession(sessionID: SessionID): Promise<WorkflowSession> {
		return workflowSessionFromWails(
			await ReadWorkflowSession(sessionID as Parameters<typeof ReadWorkflowSession>[0]),
			'ReadWorkflowSession'
		);
	}

	async readWorkflowExecution(sessionID: SessionID, executionID: WorkflowExecutionID): Promise<WorkflowExecution> {
		return workflowSessionExecutionFromWails(
			await ReadWorkflowExecution(
				sessionID as Parameters<typeof ReadWorkflowExecution>[0],
				executionID as Parameters<typeof ReadWorkflowExecution>[1]
			),
			'ReadWorkflowExecution'
		);
	}

	async listWorkflowSessions(request: ListWorkflowSessionsRequest): Promise<WorkflowSessionPage> {
		return fromWails<WorkflowSessionPage>(
			await ListWorkflowSessions(request as Parameters<typeof ListWorkflowSessions>[0])
		);
	}

	async searchWorkflowSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage> {
		return fromWails<WorkflowSessionPage>(
			await SearchWorkflowSessions(request as Parameters<typeof SearchWorkflowSessions>[0])
		);
	}

	async listWorkflowExecutions(request: ListWorkflowExecutionsRequest): Promise<WorkflowExecutionListItem[]> {
		return workflowSessionExecutionListFromWails(
			await ListWorkflowExecutions(request as Parameters<typeof ListWorkflowExecutions>[0]),
			'ListWorkflowExecutions'
		);
	}

	async exportSemanticSession(sessionID: SessionID): Promise<SemanticSessionExport> {
		return workflowSessionSemanticSessionExportFromWails(
			await ExportSemanticSession(sessionID as Parameters<typeof ExportSemanticSession>[0]),
			'ExportSemanticSession'
		);
	}

	async resolveApplicationDefaultModel(): Promise<SessionArtifactSelection> {
		return fromWails<SessionArtifactSelection>(await ResolveApplicationDefaultModel());
	}
}
