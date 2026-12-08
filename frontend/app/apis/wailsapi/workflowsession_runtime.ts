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
} from '@/spec/session';
import type { SessionCommandMeta, SessionID, TurnID } from '@/spec/session_base';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/spec/session_mcp';
import type { SessionStoreConversationProjection } from '@/spec/sessionstore';
import type {
	WorkflowExecutionID,
	WorkflowSessionAcceptTriggerEventCommand,
	WorkflowSessionCancelExecutionCommand,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateSessionCommand,
	WorkflowSessionDirectToolResponse,
	WorkflowSessionExecuteDirectToolCommand,
	WorkflowSessionExecuteWorkItemsCommand,
	WorkflowSessionExecution,
	WorkflowSessionExecutionListItem,
	WorkflowSessionID,
	WorkflowSessionPauseExecutionCommand,
	WorkflowSessionPublishConversationCommand,
	WorkflowSessionResolveDirectToolWaitCommand,
	WorkflowSessionResolveWorkflowWaitCommand,
	WorkflowSessionResumeExecutionCommand,
	WorkflowSessionRetryWorkItemCommand,
	WorkflowSessionRuntimeEvent,
	WorkflowSessionSemanticExport,
	WorkflowSessionSessionCommandMeta,
	WorkflowSessionSessionPage,
	WorkflowSessionSetTriggerRegistrationStateCommand,
	WorkflowSessionSignalExecutionCommand,
	WorkflowSessionSubmitCommand,
	WorkflowSessionUnifiedSessionSnapshot,
	WorkflowSessionUnifiedTurnSnapshot,
	WorkflowSessionWorkflowCommandMeta,
	WorkflowSessionWorkflowProjection,
	WorkflowSessionWorkflowSelectionRequest,
	WorkflowSessionWorkflowSession,
} from '@/spec/workflowsession';
import type {
	WorkflowSessionCatalogOption,
	WorkflowSessionEntryDescription,
	WorkflowSessionEntryDescriptionRequest,
	WorkflowSessionPreparationRequest,
	WorkflowSessionPreparationSummary,
} from '@/spec/workflowsession_catalog';
import { SessionAutomationHoldScope, SessionWaitResolution } from '@/spec/session_base';
import { WorkflowSessionTriggerRegistrationState, WorkflowSessionWaitResolution } from '@/spec/workflowsession';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';
import { enumToWails, requiredObject } from '@/apis/wailsapi/transport';
import {
	workflowSessionBaseCommandReceiptFromWails,
	workflowSessionCatalogOptionsFromWails,
	workflowSessionConversationProjectionFromWails,
	workflowSessionDirectToolResponseFromWails,
	workflowSessionEntryDescriptionFromWails,
	workflowSessionExecutionFromWails,
	workflowSessionExecutionListFromWails,
	workflowSessionPreparationSummaryFromWails,
	workflowSessionRuntimeEventFromWails,
	workflowSessionSemanticSessionExportFromWails,
	workflowSessionSessionCommandReceiptFromWails,
	workflowSessionSessionPageFromWails,
	workflowSessionUnifiedSessionSnapshotFromWails,
	workflowSessionUnifiedTurnSnapshotFromWails,
	workflowSessionWorkflowCommandReceiptFromWails,
	workflowSessionWorkflowProjectionFromWails,
	workflowSessionWorkflowSessionFromWails,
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

type RuntimeEventListener = (event: WorkflowSessionRuntimeEvent) => void;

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

function dispatchRuntimeEvent(raw: unknown): void {
	let event: WorkflowSessionRuntimeEvent;

	try {
		event = workflowSessionRuntimeEventFromWails(raw, WORKFLOW_SESSION_RUNTIME_EVENT_NAME);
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

function workflowMetaToWails(meta: WorkflowSessionWorkflowCommandMeta) {
	return {
		id: meta.id,
		expectedSessionRevision: meta.expectedSessionRevision,
		expectedExecutionRevision: meta.expectedExecutionRevision,
		expectedBindingGeneration: meta.expectedBindingGeneration,
	};
}

function sessionMetaToWails(meta: WorkflowSessionSessionCommandMeta) {
	return {
		id: meta.id,
		expectedBaseRevision: meta.expectedBaseRevision,
		expectedWorkflowRevision: meta.expectedWorkflowRevision,
		expectedTurnRevision: meta.expectedTurnRevision,
		expectedExecutionRevision: meta.expectedExecutionRevision,
		expectedBindingGeneration: meta.expectedBindingGeneration,
	};
}

function workflowSelectionToWails(selection: WorkflowSessionWorkflowSelectionRequest) {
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

function createSessionCommandToWails(command: WorkflowSessionCreateSessionCommand) {
	return {
		...command,
		meta: sessionMetaToWails(command.meta),
		workflow: command.workflow ? workflowSelectionToWails(command.workflow) : undefined,
	};
}

function submitCommandToWails(command: WorkflowSessionSubmitCommand) {
	return {
		...command,
		meta: sessionMetaToWails(command.meta),
		workflowSelection: command.workflowSelection ? workflowSelectionToWails(command.workflowSelection) : undefined,
	};
}

function triggerRegistrationStateCommandToWails(
	command: WorkflowSessionSetTriggerRegistrationStateCommand
): WailsSetTriggerRegistrationStateCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		state: enumToWails<WorkflowSessionTriggerRegistrationState, WailsSetTriggerRegistrationStateCommand['state']>(
			command.state,
			WorkflowSessionTriggerRegistrationState,
			'SetTriggerRegistrationStateCommand.state'
		),
	};
}

function resolveWorkflowWaitCommandToWails(
	command: WorkflowSessionResolveWorkflowWaitCommand
): WailsResolveWorkflowWaitCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		resolution: enumToWails<WorkflowSessionWaitResolution, WailsResolveWorkflowWaitCommand['resolution']>(
			command.resolution,
			WorkflowSessionWaitResolution,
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

function directToolCommandToWails(command: WorkflowSessionExecuteDirectToolCommand): WailsExecuteDirectToolCommand {
	const { origin, target, ...rest } = command;

	return {
		...rest,
		...(origin === undefined
			? {}
			: {
					origin: enumToWails<
						NonNullable<WorkflowSessionExecuteDirectToolCommand['origin']>,
						NonNullable<WailsExecuteDirectToolCommand['origin']>
					>(
						origin,
						{
							Model: 'model',
							User: 'user',
							App: 'app',
							Automation: 'automation',
						} as const,
						'ExecuteDirectToolCommand.origin'
					),
				}),
		target: {
			...target,
			kind: enumToWails<
				WorkflowSessionExecuteDirectToolCommand['target']['kind'],
				WailsExecuteDirectToolCommand['target']['kind']
			>(
				target.kind,
				{
					Artifact: 'artifact',
					MCP: 'mcp',
				} as const,
				'ExecuteDirectToolCommand.target.kind'
			),
		},
	};
}

function resolveDirectToolWaitCommandToWails(
	command: WorkflowSessionResolveDirectToolWaitCommand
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
	command: WorkflowSessionPublishConversationCommand
): WailsPublishConversationCommand {
	/*
	 * WorkflowSessionPublishConversationCommand deliberately exposes frontend
	 * projection records. The generated wrapper requires its backend DTO.
	 * The command carries no frontend-only state, and the backend remains the
	 * authoritative validator of the publication message group.
	 */
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
	} as unknown as WailsPublishConversationCommand;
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

	async listWorkflowOptions(): Promise<WorkflowSessionCatalogOption[]> {
		return workflowSessionCatalogOptionsFromWails(await ListWorkflowOptions(), 'ListWorkflowOptions');
	}

	async getWorkflowEntryDescription(
		request: WorkflowSessionEntryDescriptionRequest
	): Promise<WorkflowSessionEntryDescription> {
		return workflowSessionEntryDescriptionFromWails(
			await GetWorkflowEntryDescription(request as Parameters<typeof GetWorkflowEntryDescription>[0]),
			'GetWorkflowEntryDescription'
		);
	}

	async prepareWorkflowSubmission(
		request: WorkflowSessionPreparationRequest
	): Promise<WorkflowSessionPreparationSummary> {
		return workflowSessionPreparationSummaryFromWails(
			await PrepareWorkflowSubmission(request as Parameters<typeof PrepareWorkflowSubmission>[0]),
			'PrepareWorkflowSubmission'
		);
	}

	async createSession(command: WorkflowSessionCreateSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionSessionCommandReceiptFromWails(
			await CreateSession(createSessionCommandToWails(command) as Parameters<typeof CreateSession>[0]),
			'CreateSession'
		);
	}

	async submit(command: WorkflowSessionSubmitCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionSessionCommandReceiptFromWails(
			await Submit(submitCommandToWails(command) as Parameters<typeof Submit>[0]),
			'Submit'
		);
	}

	async selectWorkflow(
		meta: WorkflowSessionSessionCommandMeta,
		sessionID: WorkflowSessionID,
		selection: WorkflowSessionWorkflowSelectionRequest
	): Promise<WorkflowSessionCommandReceipt> {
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
		command: WorkflowSessionSetTriggerRegistrationStateCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await SetTriggerRegistrationState(triggerRegistrationStateCommandToWails(command)),
			'SetTriggerRegistrationState'
		);
	}

	async acceptTriggerEvent(command: WorkflowSessionAcceptTriggerEventCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await AcceptTriggerEvent(command as Parameters<typeof AcceptTriggerEvent>[0]),
			'AcceptTriggerEvent'
		);
	}

	async signalExecution(command: WorkflowSessionSignalExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await SignalExecution(command as Parameters<typeof SignalExecution>[0]),
			'SignalExecution'
		);
	}

	async executeWorkItems(command: WorkflowSessionExecuteWorkItemsCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await ExecuteWorkItems(command as Parameters<typeof ExecuteWorkItems>[0]),
			'ExecuteWorkItems'
		);
	}

	async retryWorkItem(command: WorkflowSessionRetryWorkItemCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await RetryWorkItem(command as Parameters<typeof RetryWorkItem>[0]),
			'RetryWorkItem'
		);
	}

	async pauseExecution(command: WorkflowSessionPauseExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await PauseExecution(command as Parameters<typeof PauseExecution>[0]),
			'PauseExecution'
		);
	}

	async resumeExecution(command: WorkflowSessionResumeExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await ResumeExecution(command as Parameters<typeof ResumeExecution>[0]),
			'ResumeExecution'
		);
	}

	async cancelExecution(command: WorkflowSessionCancelExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await CancelExecution(command as Parameters<typeof CancelExecution>[0]),
			'CancelExecution'
		);
	}

	async resolveWorkflowWait(
		command: WorkflowSessionResolveWorkflowWaitCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await ResolveWorkflowWait(resolveWorkflowWaitCommandToWails(command)),
			'ResolveWorkflowWait'
		);
	}

	async updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await UpdateSessionConfiguration(command as Parameters<typeof UpdateSessionConfiguration>[0])
		);
	}

	async renameSession(command: RenameSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await RenameSession(command as Parameters<typeof RenameSession>[0])
		);
	}

	async deleteSession(command: DeleteSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await DeleteSession(command as Parameters<typeof DeleteSession>[0])
		);
	}

	async updateContinuationInput(command: UpdateContinuationInputCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await UpdateContinuationInput(command as Parameters<typeof UpdateContinuationInput>[0])
		);
	}

	async continueTurn(command: ContinueTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await ContinueTurn(command as Parameters<typeof ContinueTurn>[0])
		);
	}

	async executeCalls(command: ExecuteCallsCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await ExecuteCalls(command as Parameters<typeof ExecuteCalls>[0])
		);
	}

	async retryCall(command: RetryCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await RetryCall(command as Parameters<typeof RetryCall>[0]));
	}

	async skipCall(command: SkipCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await SkipCall(command as Parameters<typeof SkipCall>[0]));
	}

	async completeCallAsError(command: CompleteCallAsErrorCommand): Promise<WorkflowSessionCommandReceipt> {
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
	}): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await ResolveTurnWait(resolveTurnWaitCommandToWails(command)));
	}

	async setAutomationHold(command: SetAutomationHoldCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await SetAutomationHold(automationHoldCommandToWails(command)));
	}

	async pauseTurn(command: PauseTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await PauseTurn(command as Parameters<typeof PauseTurn>[0]));
	}

	async resumeTurn(command: ResumeTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await ResumeTurn(command as Parameters<typeof ResumeTurn>[0]));
	}

	async cancelTurn(command: CancelTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await CancelTurn(command as Parameters<typeof CancelTurn>[0]));
	}

	async editAndResend(command: EditAndResendCommand): Promise<WorkflowSessionCommandReceipt> {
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

	async openAppView(command: MCPAppOpenViewCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(await OpenAppView(command as Parameters<typeof OpenAppView>[0]));
	}

	async executeAppTool(command: MCPAppExecuteToolCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await ExecuteAppTool(command as Parameters<typeof ExecuteAppTool>[0])
		);
	}

	async stageAppContext(command: MCPAppStageContextCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionBaseCommandReceiptFromWails(
			await StageAppContext(command as Parameters<typeof StageAppContext>[0])
		);
	}

	async readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return requiredObject<MCPAppResourceReadResult>(
			await ReadAppResource(request as Parameters<typeof ReadAppResource>[0]),
			'ReadAppResource'
		);
	}

	async executeDirectTool(
		command: WorkflowSessionExecuteDirectToolCommand
	): Promise<WorkflowSessionDirectToolResponse> {
		return workflowSessionDirectToolResponseFromWails(
			await ExecuteDirectTool(directToolCommandToWails(command)),
			'ExecuteDirectTool'
		);
	}

	async resolveDirectToolWait(
		command: WorkflowSessionResolveDirectToolWaitCommand
	): Promise<WorkflowSessionDirectToolResponse> {
		return workflowSessionDirectToolResponseFromWails(
			await ResolveDirectToolWait(resolveDirectToolWaitCommandToWails(command)),
			'ResolveDirectToolWait'
		);
	}

	async publishConversation(
		command: WorkflowSessionPublishConversationCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionWorkflowCommandReceiptFromWails(
			await PublishConversation(publishConversationCommandToWails(command)),
			'PublishConversation'
		);
	}

	async getConversation(sessionID: WorkflowSessionID): Promise<SessionStoreConversationProjection> {
		return workflowSessionConversationProjectionFromWails(
			await GetConversation(sessionID as Parameters<typeof GetConversation>[0]),
			'GetConversation'
		);
	}

	async getSessionSnapshot(sessionID: WorkflowSessionID): Promise<WorkflowSessionUnifiedSessionSnapshot> {
		return workflowSessionUnifiedSessionSnapshotFromWails(
			await GetSessionSnapshot(sessionID as Parameters<typeof GetSessionSnapshot>[0]),
			'GetSessionSnapshot'
		);
	}

	async getTurnSnapshot(turnID: TurnID): Promise<WorkflowSessionUnifiedTurnSnapshot> {
		return workflowSessionUnifiedTurnSnapshotFromWails(
			await GetTurnSnapshot(turnID as Parameters<typeof GetTurnSnapshot>[0]),
			'GetTurnSnapshot'
		);
	}

	async readWorkflow(sessionID: WorkflowSessionID): Promise<WorkflowSessionWorkflowProjection> {
		return workflowSessionWorkflowProjectionFromWails(
			await ReadWorkflow(sessionID as Parameters<typeof ReadWorkflow>[0]),
			'ReadWorkflow'
		);
	}

	async readWorkflowSession(sessionID: WorkflowSessionID): Promise<WorkflowSessionWorkflowSession> {
		return workflowSessionWorkflowSessionFromWails(
			await ReadWorkflowSession(sessionID as Parameters<typeof ReadWorkflowSession>[0]),
			'ReadWorkflowSession'
		);
	}

	async readWorkflowExecution(
		sessionID: WorkflowSessionID,
		executionID: WorkflowExecutionID
	): Promise<WorkflowSessionExecution> {
		return workflowSessionExecutionFromWails(
			await ReadWorkflowExecution(
				sessionID as Parameters<typeof ReadWorkflowExecution>[0],
				executionID as Parameters<typeof ReadWorkflowExecution>[1]
			),
			'ReadWorkflowExecution'
		);
	}

	async listWorkflowSessions(request: { pageSize?: number; pageToken?: string }): Promise<WorkflowSessionSessionPage> {
		return workflowSessionSessionPageFromWails(
			await ListWorkflowSessions(request as Parameters<typeof ListWorkflowSessions>[0]),
			'ListWorkflowSessions'
		);
	}

	async searchWorkflowSessions(request: {
		query: string;
		pageSize?: number;
		pageToken?: string;
	}): Promise<WorkflowSessionSessionPage> {
		return workflowSessionSessionPageFromWails(
			await SearchWorkflowSessions(request as Parameters<typeof SearchWorkflowSessions>[0]),
			'SearchWorkflowSessions'
		);
	}

	async listWorkflowExecutions(request: {
		sessionID: WorkflowSessionID;
		activeOnly?: boolean;
		limit?: number;
	}): Promise<WorkflowSessionExecutionListItem[]> {
		return workflowSessionExecutionListFromWails(
			await ListWorkflowExecutions(request as Parameters<typeof ListWorkflowExecutions>[0]),
			'ListWorkflowExecutions'
		);
	}

	async exportSemanticSession(sessionID: WorkflowSessionID): Promise<WorkflowSessionSemanticExport> {
		return workflowSessionSemanticSessionExportFromWails(
			await ExportSemanticSession(sessionID as Parameters<typeof ExportSemanticSession>[0]),
			'ExportSemanticSession'
		);
	}
}
