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
} from '@/spec/session_base';
import type { SessionCommandMeta, SessionID, TurnID } from '@/spec/session_base_core';
import type {
	MCPAppContextUpdate,
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/spec/session_base_mcp';
import type {
	DirectToolResponse,
	ExecuteDirectToolCommand,
	ResolveDirectToolWaitCommand,
} from '@/spec/session_base_tool';
import type {
	ListWorkflowExecutionsRequest,
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowExecutionListItem,
	WorkflowSessionPage,
} from '@/spec/session_store';
import type {
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowAcceptTriggerEventCommand,
	WorkflowCancelExecutionCommand,
	WorkflowCommandMeta,
	WorkflowCommandReceipt,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowPauseExecutionCommand,
	WorkflowPreparationRequest,
	WorkflowProjection,
	WorkflowPublishConversationCommand,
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
	WorkflowSignalExecutionCommand,
	WorkflowSubmitCommand,
} from '@/spec/session_workflow';
import type {
	WorkflowCatalogOption,
	WorkflowEntryDescription,
	WorkflowEntryDescriptionRequest,
	WorkflowPreparationSummary,
	WorkflowSelectionRequest,
} from '@/spec/workflow';
import { SessionAutomationHoldScope } from '@/spec/session_base';
import { DirectToolOrigin, DirectToolTargetKind, SessionWaitResolution } from '@/spec/session_base_tool';
import { WorkflowTriggerRegistrationState, WorkflowWaitResolution, WorkflowWorkItemID } from '@/spec/session_workflow';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';
import {
	sessionConfigurationToWails,
	sessionContinuationToWails,
	sessionConversationMessageToWails,
	sessionUserInputToWails,
} from '@/apis/wailsapi/session_enum_projection';
import { enumToWails, goBytesToWails, requiredObject } from '@/apis/wailsapi/transport';
import {
	workflowCommandReceiptFromWails,
	workflowSessionCatalogOptionsFromWails,
	workflowSessionConversationProjectionFromWails,
	workflowSessionDirectToolResponseFromWails,
	workflowSessionEntryDescriptionFromWails,
	workflowSessionEventFromWails,
	workflowSessionExecutionFromWails,
	workflowSessionExecutionListFromWails,
	workflowSessionFromWails,
	workflowSessionPreparationSummaryFromWails,
	workflowSessionRuntimeCommandReceiptFromWails,
	workflowSessionSemanticSessionExportFromWails,
	workflowSessionSessionPageFromWails,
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
	CancelExecution,
	CancelTurn,
	CompleteCallAsError,
	ContinueTurn,
	CreateSession,
	DeleteSession,
	EditAndResend,
	ExecuteAppTool,
	ExecuteCalls,
	ExecuteDirectTool,
	ExecuteWorkItems,
	GetConversation,
	GetSessionSnapshot,
	GetTurnSnapshot,
	GetWorkflowEntryDescription,
	ListWorkflowOptions,
	OpenAppView,
	PauseExecution,
	PauseTurn,
	PrepareUserMessageSkillTemplate,
	PrepareWorkflowSubmission,
	PreviewInstructionSkill,
	PublishConversation,
	ReadAppResource,
	RenameSession,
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
type WailsPublishConversationCommand = Parameters<typeof PublishConversation>[0];
type WailsStageAppContextCommand = Parameters<typeof StageAppContext>[0];
type WailsUpdateContinuationInputCommand = Parameters<typeof UpdateContinuationInput>[0];
type WailsExecuteWorkItemsCommand = Parameters<typeof ExecuteWorkItems>[0];
type WailsRetryWorkItemCommand = Parameters<typeof RetryWorkItem>[0];

function dispatchRuntimeEvent(raw: unknown): void {
	let event: WorkflowSessionEvent;

	try {
		event = workflowSessionEventFromWails(raw, WORKFLOW_SESSION_RUNTIME_EVENT_NAME);
	} catch (error) {
		console.error('Invalid WorkflowSession runtime event payload:', error, raw);
		return;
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

	runtimeEventBridgeUnsubscribe = Events.On(WORKFLOW_SESSION_RUNTIME_EVENT_NAME, payload => {
		dispatchRuntimeEvent(payload);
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
		expectedSessionRevision: meta.expectedSessionRevision,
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

function workflowSelectionToWails(selection: WorkflowSelectionRequest) {
	return {
		workflow: {
			rootID: selection.workflow.rootID,
			artifactID: selection.workflow.artifactID,
			expectedRevision: selection.workflow.expectedRevision,
			expectedDigest: selection.workflow.expectedDigest,
		},
		bindings: selection.bindings,
	};
}

function createSessionCommandToWails(command: WorkflowSessionCreateCommand) {
	const { defaults, workflow, ...rest } = command;

	return {
		...rest,
		meta: sessionMetaToWails(command.meta),
		...(defaults === undefined
			? {}
			: { defaults: sessionConfigurationToWails(defaults, 'CreateSessionCommand.defaults') }),
		...(workflow === undefined ? {} : { workflow: workflowSelectionToWails(workflow) }),
	};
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

function submitCommandToWails(command: WorkflowSubmitCommand) {
	const { configuration, input, workflowSelection, ...rest } = command;
	const { message, ...inputRest } = input;

	return {
		...rest,
		meta: sessionMetaToWails(command.meta),
		input: {
			...inputRest,
			...(message === undefined
				? {}
				: {
						message: withWailsAppContext(
							sessionUserInputToWails(message, 'SubmitCommand.input.message'),
							'SubmitCommand.input.message'
						),
					}),
		},
		...(configuration === undefined
			? {}
			: {
					configuration: sessionConfigurationToWails(configuration, 'SubmitCommand.configuration'),
				}),
		...(workflowSelection === undefined ? {} : { workflowSelection: workflowSelectionToWails(workflowSelection) }),
	};
}

function workflowPreparationRequestToWails(request: WorkflowPreparationRequest) {
	const { configuration, input, workflowSelection, ...rest } = request;
	const { message, ...inputRest } = input;

	return {
		...rest,
		input: {
			...inputRest,
			...(message === undefined
				? {}
				: {
						message: withWailsAppContext(
							sessionUserInputToWails(message, 'WorkflowPreparationRequest.input.message'),
							'WorkflowPreparationRequest.input.message'
						),
					}),
		},
		...(configuration === undefined
			? {}
			: {
					configuration: sessionConfigurationToWails(configuration, 'WorkflowPreparationRequest.configuration'),
				}),
		...(workflowSelection === undefined ? {} : { workflowSelection: workflowSelectionToWails(workflowSelection) }),
	};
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

	return {
		...rest,
		input: withWailsAppContext(
			sessionContinuationToWails(input, 'UpdateContinuationInputCommand.input'),
			'UpdateContinuationInputCommand.input'
		),
	} as unknown as WailsUpdateContinuationInputCommand;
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

function executeWorkItemsCommandToWails(command: WorkflowExecuteWorkItemsCommand): WailsExecuteWorkItemsCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		workItemIDs: command.workItemIDs.map((workItemID, index) =>
			enumToWails<WorkflowWorkItemID, NonNullable<WailsExecuteWorkItemsCommand['workItemIDs']>[number]>(
				workItemID,
				WorkflowWorkItemID,
				`ExecuteWorkItemsCommand.workItemIDs[${index}]`
			)
		),
	};
}

function retryWorkItemCommandToWails(command: WorkflowRetryWorkItemCommand): WailsRetryWorkItemCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		workItemID: enumToWails<WorkflowWorkItemID, WailsRetryWorkItemCommand['workItemID']>(
			command.workItemID,
			WorkflowWorkItemID,
			'RetryWorkItemCommand.workItemID'
		),
	};
}

function publishConversationCommandToWails(
	command: WorkflowPublishConversationCommand
): WailsPublishConversationCommand {
	const { messages, ...rest } = command;

	return {
		...rest,
		meta: workflowMetaToWails(command.meta),
		messages: messages.map((message, index) =>
			withWailsAppContext(
				sessionConversationMessageToWails(message, `PublishConversationCommand.messages[${index}]`),
				`PublishConversationCommand.messages[${index}]`
			)
		),
	} as unknown as WailsPublishConversationCommand;
}

function stageAppContextCommandToWails(command: MCPAppStageContextCommand): WailsStageAppContextCommand {
	const { update, ...rest } = command;

	return {
		...rest,
		update: appContextUpdateToWails(update, 'StageAppContextCommand.update'),
	} as unknown as WailsStageAppContextCommand;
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

	async listWorkflowOptions(): Promise<WorkflowCatalogOption[]> {
		return workflowSessionCatalogOptionsFromWails(await ListWorkflowOptions(), 'ListWorkflowOptions');
	}

	async getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest): Promise<WorkflowEntryDescription> {
		return workflowSessionEntryDescriptionFromWails(
			await GetWorkflowEntryDescription(request as Parameters<typeof GetWorkflowEntryDescription>[0]),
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

	async submit(command: WorkflowSubmitCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await Submit(submitCommandToWails(command) as Parameters<typeof Submit>[0]),
			'Submit'
		);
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
				workflowSelectionToWails(selection) as Parameters<typeof SelectWorkflow>[2]
			),
			'SelectWorkflow'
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
			await ExecuteWorkItems(executeWorkItemsCommandToWails(command)),
			'ExecuteWorkItems'
		);
	}

	async retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await RetryWorkItem(retryWorkItemCommandToWails(command)),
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
			await UpdateSessionConfiguration({
				...command,
				defaults: sessionConfigurationToWails(command.defaults, 'UpdateSessionConfigurationCommand.defaults'),
			} as Parameters<typeof UpdateSessionConfiguration>[0]),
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
			// oxlint-disable-next-line unicorn/throw-new-error
			await CompleteCallAsError(command as Parameters<typeof CompleteCallAsError>[0]),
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

	async editAndResend(command: WorkflowSubmitCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntimeCommandReceiptFromWails(
			await EditAndResend(submitCommandToWails(command) as Parameters<typeof EditAndResend>[0]),
			'EditAndResend'
		);
	}

	async prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult> {
		return requiredObject<UserMessageSkillTemplateResult>(
			await PrepareUserMessageSkillTemplate(command as Parameters<typeof PrepareUserMessageSkillTemplate>[0]),
			'PrepareUserMessageSkillTemplate'
		);
	}

	async previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult> {
		return requiredObject<InstructionSkillPreviewResult>(
			await PreviewInstructionSkill(command as Parameters<typeof PreviewInstructionSkill>[0]),
			'PreviewInstructionSkill'
		);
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
		return requiredObject<MCPAppResourceReadResult>(
			await ReadAppResource(request as Parameters<typeof ReadAppResource>[0]),
			'ReadAppResource'
		);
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

	async publishConversation(command: WorkflowPublishConversationCommand): Promise<WorkflowCommandReceipt> {
		return workflowCommandReceiptFromWails(
			await PublishConversation(publishConversationCommandToWails(command)),
			'PublishConversation'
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
		return workflowSessionSessionPageFromWails(
			await ListWorkflowSessions(request as Parameters<typeof ListWorkflowSessions>[0]),
			'ListWorkflowSessions'
		);
	}

	async searchWorkflowSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage> {
		return workflowSessionSessionPageFromWails(
			await SearchWorkflowSessions(request as Parameters<typeof SearchWorkflowSessions>[0]),
			'SearchWorkflowSessions'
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
}
