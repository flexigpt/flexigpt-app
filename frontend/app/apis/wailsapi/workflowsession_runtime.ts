import { Events } from '@wailsio/runtime';

import type {
	CancelTurnCommand,
	CompleteCallAsErrorCommand,
	ContinueTurnCommand,
	DeleteSessionCommand,
	EditAndResendCommand,
	ExecuteCallsCommand,
	PauseTurnCommand,
	RenameSessionCommand,
	ResumeTurnCommand,
	RetryCallCommand,
	SessionInstructionSkillPreviewRequest,
	SessionInstructionSkillPreviewResult,
	SessionUserMessageSkillTemplateCommand,
	SessionUserMessageSkillTemplateResult,
	SetAutomationHoldCommand,
	SkipCallCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
} from '@/spec/session_base';
import type { SessionCommandMeta, SessionID, TurnID } from '@/spec/session_core';
import type {
	MCPAppContextUpdate,
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/spec/session_mcp';
import type { SessionStoreConversationProjection } from '@/spec/session_store';
import type {
	ExecuteSessionDirectToolCommand,
	ResolveSessionDirectToolWaitCommand,
	SessionDirectToolResponse,
} from '@/spec/session_tool';
import type {
	SessionWorkflowCommandMeta,
	SessionWorkflowCommandReceipt,
	SessionWorkflowCreateCommand,
	SessionWorkflowEvent,
	SessionWorkflowPage,
	SessionWorkflowPreparationRequest,
	SessionWorkflowSemanticExport,
	SessionWorkflowSnapshot,
	SessionWorkflowSubmitCommand,
	SessionWorkflowTurnSnapshot,
	WorkflowAcceptTriggerEventCommand,
	WorkflowCancelExecutionCommand,
	WorkflowCommandMeta,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowExecutionListItem,
	WorkflowPauseExecutionCommand,
	WorkflowProjection,
	WorkflowPublishConversationCommand,
	WorkflowResolveWaitCommand,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
	WorkflowSession,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSignalExecutionCommand,
} from '@/spec/session_workflow';
import type {
	WorkflowEntryDescription,
	WorkflowEntryDescriptionRequest,
	WorkflowOption,
	WorkflowPreparationSummary,
	WorkflowSelection,
} from '@/spec/workflow';
import { SessionAutomationHoldScope } from '@/spec/session_base';
import { SessionDirectToolOrigin, SessionDirectToolTargetKind, SessionWaitResolution } from '@/spec/session_tool';
import { WorkflowTriggerRegistrationState, WorkflowWaitResolution } from '@/spec/session_workflow';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';
import { enumToWails, goBytesToWails, requiredObject } from '@/apis/wailsapi/transport';
import {
	workflowSessionBaseCommandReceiptFromWails,
	workflowSessionCatalogOptionsFromWails,
	workflowSessionConversationProjectionFromWails,
	workflowSessionDirectToolResponseFromWails,
	workflowSessionEntryDescriptionFromWails,
	workflowSessionEventFromWails,
	workflowSessionExecutionFromWails,
	workflowSessionExecutionListFromWails,
	workflowSessionFromWails,
	workflowSessionPreparationSummaryFromWails,
	workflowSessionSemanticSessionExportFromWails,
	workflowSessionSessionCommandReceiptFromWails,
	workflowSessionSessionPageFromWails,
	workflowSessionUnifiedSessionSnapshotFromWails,
	workflowSessionUnifiedTurnSnapshotFromWails,
	workflowSessionWorkflowCommandReceiptFromWails,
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

type RuntimeEventListener = (event: SessionWorkflowEvent) => void;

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

function dispatchRuntimeEvent(raw: unknown): void {
	let event: SessionWorkflowEvent;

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

function sessionMetaToWails(meta: SessionWorkflowCommandMeta) {
	return {
		id: meta.id,
		expectedBaseRevision: meta.expectedBaseRevision,
		expectedWorkflowRevision: meta.expectedWorkflowRevision,
		expectedTurnRevision: meta.expectedTurnRevision,
		expectedExecutionRevision: meta.expectedExecutionRevision,
		expectedBindingGeneration: meta.expectedBindingGeneration,
	};
}

function workflowSelectionToWails(selection: WorkflowSelection) {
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

function createSessionCommandToWails(command: SessionWorkflowCreateCommand) {
	return {
		...command,
		meta: sessionMetaToWails(command.meta),
		workflow: command.workflow ? workflowSelectionToWails(command.workflow) : undefined,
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

function submitCommandToWails(command: SessionWorkflowSubmitCommand) {
	const { input, ...rest } = command;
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
		workflowSelection: command.workflowSelection ? workflowSelectionToWails(command.workflowSelection) : undefined,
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

function directToolCommandToWails(command: ExecuteSessionDirectToolCommand): WailsExecuteDirectToolCommand {
	const { origin, target, ...rest } = command;

	return {
		...rest,
		...(origin === undefined
			? {}
			: {
					origin: enumToWails(origin, SessionDirectToolOrigin, 'ExecuteDirectToolCommand.origin'),
				}),
		target: {
			...target,
			kind: enumToWails(target.kind, SessionDirectToolTargetKind, 'ExecuteDirectToolCommand.target.kind'),
		},
	};
}

function resolveDirectToolWaitCommandToWails(
	command: ResolveSessionDirectToolWaitCommand
): WailsResolveDirectToolWaitCommand {
	return {
		...command,
		resolution: enumToWails<SessionWaitResolution, WailsResolveDirectToolWaitCommand['resolution']>(
			command.resolution,
			SessionWaitResolution,
			'ResolveDirectToolWaitCommand.resolution'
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
			withWailsAppContext(message, `PublishConversationCommand.messages[${index}]`)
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

	async listWorkflowOptions(): Promise<WorkflowOption[]> {
		return workflowSessionCatalogOptionsFromWails(await ListWorkflowOptions(), 'ListWorkflowOptions');
	}

	async getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest): Promise<WorkflowEntryDescription> {
		return workflowSessionEntryDescriptionFromWails(
			await GetWorkflowEntryDescription(request as Parameters<typeof GetWorkflowEntryDescription>[0]),
			'GetWorkflowEntryDescription'
		);
	}

	async prepareWorkflowSubmission(request: SessionWorkflowPreparationRequest): Promise<WorkflowPreparationSummary> {
		return workflowSessionPreparationSummaryFromWails(
			await PrepareWorkflowSubmission(request as Parameters<typeof PrepareWorkflowSubmission>[0]),
			'PrepareWorkflowSubmission'
		);
	}

	async createSession(command: SessionWorkflowCreateCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionSessionCommandReceiptFromWails(
			await CreateSession(createSessionCommandToWails(command) as Parameters<typeof CreateSession>[0]),
			'CreateSession'
		);
	}

	async submit(command: SessionWorkflowSubmitCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionSessionCommandReceiptFromWails(
			await Submit(submitCommandToWails(command) as Parameters<typeof Submit>[0]),
			'Submit'
		);
	}

	async selectWorkflow(
		meta: SessionWorkflowCommandMeta,
		sessionID: SessionID,
		selection: WorkflowSelection
	): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionSessionCommandReceiptFromWails(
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
	): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await SetTriggerRegistrationState(triggerRegistrationStateCommandToWails(command)),
			'SetTriggerRegistrationState'
		);
	}

	async acceptTriggerEvent(command: WorkflowAcceptTriggerEventCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await AcceptTriggerEvent(command as Parameters<typeof AcceptTriggerEvent>[0]),
			'AcceptTriggerEvent'
		);
	}

	async signalExecution(command: WorkflowSignalExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await SignalExecution(command as Parameters<typeof SignalExecution>[0]),
			'SignalExecution'
		);
	}

	async executeWorkItems(command: WorkflowExecuteWorkItemsCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await ExecuteWorkItems(command as Parameters<typeof ExecuteWorkItems>[0]),
			'ExecuteWorkItems'
		);
	}

	async retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await RetryWorkItem(command as Parameters<typeof RetryWorkItem>[0]),
			'RetryWorkItem'
		);
	}

	async pauseExecution(command: WorkflowPauseExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await PauseExecution(command as Parameters<typeof PauseExecution>[0]),
			'PauseExecution'
		);
	}

	async resumeExecution(command: WorkflowResumeExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await ResumeExecution(command as Parameters<typeof ResumeExecution>[0]),
			'ResumeExecution'
		);
	}

	async cancelExecution(command: WorkflowCancelExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await CancelExecution(command as Parameters<typeof CancelExecution>[0]),
			'CancelExecution'
		);
	}

	async resolveWorkflowWait(command: WorkflowResolveWaitCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await ResolveWorkflowWait(resolveWorkflowWaitCommandToWails(command)),
			'ResolveWorkflowWait'
		);
	}

	async updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await UpdateSessionConfiguration(command as Parameters<typeof UpdateSessionConfiguration>[0])
		);
	}

	async renameSession(command: RenameSessionCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await RenameSession(command as Parameters<typeof RenameSession>[0])
		);
	}

	async deleteSession(command: DeleteSessionCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await DeleteSession(command as Parameters<typeof DeleteSession>[0])
		);
	}

	async updateContinuationInput(command: UpdateContinuationInputCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await UpdateContinuationInput(command as Parameters<typeof UpdateContinuationInput>[0])
		);
	}

	async continueTurn(command: ContinueTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await ContinueTurn(command as Parameters<typeof ContinueTurn>[0])
		);
	}

	async executeCalls(command: ExecuteCallsCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await ExecuteCalls(command as Parameters<typeof ExecuteCalls>[0])
		);
	}

	async retryCall(command: RetryCallCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await RetryCall(command as Parameters<typeof RetryCall>[0]));
	}

	async skipCall(command: SkipCallCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await SkipCall(command as Parameters<typeof SkipCall>[0]));
	}

	async completeCallAsError(command: CompleteCallAsErrorCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			// oxlint-disable-next-line unicorn/throw-new-error
			await CompleteCallAsError(command as Parameters<typeof CompleteCallAsError>[0])
		);
	}

	async resolveTurnWait(command: {
		meta: SessionCommandMeta;
		sessionID: SessionID;
		turnID: TurnID;
		waitID: string;
		resolution: SessionWaitResolution;
		input?: unknown;
	}): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await ResolveTurnWait(resolveTurnWaitCommandToWails(command)));
	}

	async setAutomationHold(command: SetAutomationHoldCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await SetAutomationHold(automationHoldCommandToWails(command)));
	}

	async pauseTurn(command: PauseTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await PauseTurn(command as Parameters<typeof PauseTurn>[0]));
	}

	async resumeTurn(command: ResumeTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await ResumeTurn(command as Parameters<typeof ResumeTurn>[0]));
	}

	async cancelTurn(command: CancelTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await CancelTurn(command as Parameters<typeof CancelTurn>[0]));
	}

	async editAndResend(command: EditAndResendCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await EditAndResend(command as Parameters<typeof EditAndResend>[0])
		);
	}

	async prepareUserMessageSkillTemplate(
		command: SessionUserMessageSkillTemplateCommand
	): Promise<SessionUserMessageSkillTemplateResult> {
		return requiredObject<SessionUserMessageSkillTemplateResult>(
			await PrepareUserMessageSkillTemplate(command as Parameters<typeof PrepareUserMessageSkillTemplate>[0]),
			'PrepareUserMessageSkillTemplate'
		);
	}

	async previewInstructionSkill(
		command: SessionInstructionSkillPreviewRequest
	): Promise<SessionInstructionSkillPreviewResult> {
		return requiredObject<SessionInstructionSkillPreviewResult>(
			await PreviewInstructionSkill(command as Parameters<typeof PreviewInstructionSkill>[0]),
			'PreviewInstructionSkill'
		);
	}

	async openAppView(command: MCPAppOpenViewCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await OpenAppView(command as Parameters<typeof OpenAppView>[0]));
	}

	async executeAppTool(command: MCPAppExecuteToolCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await ExecuteAppTool(command as Parameters<typeof ExecuteAppTool>[0])
		);
	}

	async stageAppContext(command: MCPAppStageContextCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await StageAppContext(stageAppContextCommandToWails(command)));
	}

	async readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return requiredObject<MCPAppResourceReadResult>(
			await ReadAppResource(request as Parameters<typeof ReadAppResource>[0]),
			'ReadAppResource'
		);
	}

	async executeDirectTool(command: ExecuteSessionDirectToolCommand): Promise<SessionDirectToolResponse> {
		return workflowSessionDirectToolResponseFromWails(
			await ExecuteDirectTool(directToolCommandToWails(command)),
			'ExecuteDirectTool'
		);
	}

	async resolveDirectToolWait(command: ResolveSessionDirectToolWaitCommand): Promise<SessionDirectToolResponse> {
		return workflowSessionDirectToolResponseFromWails(
			await ResolveDirectToolWait(resolveDirectToolWaitCommandToWails(command)),
			'ResolveDirectToolWait'
		);
	}

	async publishConversation(command: WorkflowPublishConversationCommand): Promise<SessionWorkflowCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await PublishConversation(publishConversationCommandToWails(command)),
			'PublishConversation'
		);
	}

	async getConversation(sessionID: SessionID): Promise<SessionStoreConversationProjection> {
		return workflowSessionConversationProjectionFromWails(
			await GetConversation(sessionID as Parameters<typeof GetConversation>[0]),
			'GetConversation'
		);
	}

	async getSessionSnapshot(sessionID: SessionID): Promise<SessionWorkflowSnapshot> {
		return workflowSessionUnifiedSessionSnapshotFromWails(
			await GetSessionSnapshot(sessionID as Parameters<typeof GetSessionSnapshot>[0]),
			'GetSessionSnapshot'
		);
	}

	async getTurnSnapshot(turnID: TurnID): Promise<SessionWorkflowTurnSnapshot> {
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

	async listWorkflowSessions(request: { pageSize?: number; pageToken?: string }): Promise<SessionWorkflowPage> {
		return workflowSessionSessionPageFromWails(
			await ListWorkflowSessions(request as Parameters<typeof ListWorkflowSessions>[0]),
			'ListWorkflowSessions'
		);
	}

	async searchWorkflowSessions(request: {
		query: string;
		pageSize?: number;
		pageToken?: string;
	}): Promise<SessionWorkflowPage> {
		return workflowSessionSessionPageFromWails(
			await SearchWorkflowSessions(request as Parameters<typeof SearchWorkflowSessions>[0]),
			'SearchWorkflowSessions'
		);
	}

	async listWorkflowExecutions(request: {
		sessionID: SessionID;
		activeOnly?: boolean;
		limit?: number;
	}): Promise<WorkflowExecutionListItem[]> {
		return workflowSessionExecutionListFromWails(
			await ListWorkflowExecutions(request as Parameters<typeof ListWorkflowExecutions>[0]),
			'ListWorkflowExecutions'
		);
	}

	async exportSemanticSession(sessionID: SessionID): Promise<SessionWorkflowSemanticExport> {
		return workflowSessionSemanticSessionExportFromWails(
			await ExportSemanticSession(sessionID as Parameters<typeof ExportSemanticSession>[0]),
			'ExportSemanticSession'
		);
	}
}
