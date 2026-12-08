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
	SessionV3AcceptTriggerEventCommand,
	SessionV3CancelExecutionCommand,
	SessionV3CommandReceipt,
	SessionV3CreateSessionCommand,
	SessionV3DirectToolResponse,
	SessionV3ExecuteDirectToolCommand,
	SessionV3ExecuteWorkItemsCommand,
	SessionV3Execution,
	SessionV3ExecutionID,
	SessionV3ExecutionListItem,
	SessionV3PauseExecutionCommand,
	SessionV3PublishConversationCommand,
	SessionV3ResolveDirectToolWaitCommand,
	SessionV3ResolveWorkflowWaitCommand,
	SessionV3ResumeExecutionCommand,
	SessionV3RetryWorkItemCommand,
	SessionV3RuntimeEvent,
	SessionV3SemanticSessionExport,
	SessionV3SessionCommandMeta,
	SessionV3SessionID,
	SessionV3SessionPage,
	SessionV3SetTriggerRegistrationStateCommand,
	SessionV3SignalExecutionCommand,
	SessionV3SubmitCommand,
	SessionV3UnifiedSessionSnapshot,
	SessionV3UnifiedTurnSnapshot,
	SessionV3WorkflowCommandMeta,
	SessionV3WorkflowProjection,
	SessionV3WorkflowSelectionRequest,
	SessionV3WorkflowSession,
} from '@/spec/sessionv3';
import type {
	WorkflowSessionCatalogOption,
	WorkflowSessionEntryDescription,
	WorkflowSessionEntryDescriptionRequest,
	WorkflowSessionPreparationRequest,
	WorkflowSessionPreparationSummary,
} from '@/spec/workflowsession_catalog';
import { SessionAutomationHoldScope, SessionWaitResolution } from '@/spec/session_base';
import { SessionV3TriggerRegistrationState, SessionV3WaitResolution } from '@/spec/sessionv3';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';
import { enumToWails, requiredObject } from '@/apis/wailsapi/transport';
import {
	sessionV3BaseCommandReceiptFromWails,
	sessionV3ConversationProjectionFromWails,
	sessionV3DirectToolResponseFromWails,
	sessionV3ExecutionFromWails,
	sessionV3ExecutionListFromWails,
	sessionV3RuntimeEventFromWails,
	sessionV3SemanticSessionExportFromWails,
	sessionV3SessionCommandReceiptFromWails,
	sessionV3SessionPageFromWails,
	sessionV3UnifiedSessionSnapshotFromWails,
	sessionV3UnifiedTurnSnapshotFromWails,
	sessionV3WorkflowCommandReceiptFromWails,
	sessionV3WorkflowProjectionFromWails,
	sessionV3WorkflowSessionFromWails,
	workflowSessionCatalogOptionsFromWails,
	workflowSessionEntryDescriptionFromWails,
	workflowSessionPreparationSummaryFromWails,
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

type RuntimeEventListener = (event: SessionV3RuntimeEvent) => void;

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
	let event: SessionV3RuntimeEvent;

	try {
		event = sessionV3RuntimeEventFromWails(raw, WORKFLOW_SESSION_RUNTIME_EVENT_NAME);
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

function workflowMetaToWails(meta: SessionV3WorkflowCommandMeta) {
	return {
		id: meta.id,
		expectedSessionRevision: meta.expectedSessionRevision,
		expectedExecutionRevision: meta.expectedExecutionRevision,
		expectedBindingGeneration: meta.expectedBindingGeneration,
	};
}

function sessionMetaToWails(meta: SessionV3SessionCommandMeta) {
	return {
		id: meta.id,
		expectedBaseRevision: meta.expectedBaseRevision,
		expectedWorkflowRevision: meta.expectedWorkflowRevision,
		expectedTurnRevision: meta.expectedTurnRevision,
		expectedExecutionRevision: meta.expectedExecutionRevision,
		expectedBindingGeneration: meta.expectedBindingGeneration,
	};
}

function workflowSelectionToWails(selection: SessionV3WorkflowSelectionRequest) {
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

function createSessionCommandToWails(command: SessionV3CreateSessionCommand) {
	return {
		...command,
		meta: sessionMetaToWails(command.meta),
		workflow: command.workflow ? workflowSelectionToWails(command.workflow) : undefined,
	};
}

function submitCommandToWails(command: SessionV3SubmitCommand) {
	return {
		...command,
		meta: sessionMetaToWails(command.meta),
		workflowSelection: command.workflowSelection ? workflowSelectionToWails(command.workflowSelection) : undefined,
	};
}

function triggerRegistrationStateCommandToWails(
	command: SessionV3SetTriggerRegistrationStateCommand
): WailsSetTriggerRegistrationStateCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		state: enumToWails<SessionV3TriggerRegistrationState, WailsSetTriggerRegistrationStateCommand['state']>(
			command.state,
			SessionV3TriggerRegistrationState,
			'SetTriggerRegistrationStateCommand.state'
		),
	};
}

function resolveWorkflowWaitCommandToWails(
	command: SessionV3ResolveWorkflowWaitCommand
): WailsResolveWorkflowWaitCommand {
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
		resolution: enumToWails<SessionV3WaitResolution, WailsResolveWorkflowWaitCommand['resolution']>(
			command.resolution,
			SessionV3WaitResolution,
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

function directToolCommandToWails(command: SessionV3ExecuteDirectToolCommand): WailsExecuteDirectToolCommand {
	const { origin, target, ...rest } = command;

	return {
		...rest,
		...(origin === undefined
			? {}
			: {
					origin: enumToWails<
						NonNullable<SessionV3ExecuteDirectToolCommand['origin']>,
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
				SessionV3ExecuteDirectToolCommand['target']['kind'],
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
	command: SessionV3ResolveDirectToolWaitCommand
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
	command: SessionV3PublishConversationCommand
): WailsPublishConversationCommand {
	/*
	 * SessionV3PublishConversationCommand deliberately exposes frontend
	 * projection records. The generated wrapper requires its backend DTO.
	 * The command carries no frontend-only state, and the backend remains the
	 * authoritative validator of the publication message group.
	 */
	return {
		...command,
		meta: workflowMetaToWails(command.meta),
	} as unknown as WailsPublishConversationCommand;
}

/**
 * Private Wails adapter for WorkflowSessionWrapper and SessionStoreWrapper.
 *
 * Generated Go DTOs still use the historical SessionV3 type names. They are
 * contained at this transport boundary and are never exposed to application
 * components.
 */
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

	async createSession(command: SessionV3CreateSessionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3SessionCommandReceiptFromWails(
			await CreateSession(createSessionCommandToWails(command) as Parameters<typeof CreateSession>[0]),
			'CreateSession'
		);
	}

	async submit(command: SessionV3SubmitCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3SessionCommandReceiptFromWails(
			await Submit(submitCommandToWails(command) as Parameters<typeof Submit>[0]),
			'Submit'
		);
	}

	async selectWorkflow(
		meta: SessionV3SessionCommandMeta,
		sessionID: SessionV3SessionID,
		selection: SessionV3WorkflowSelectionRequest
	): Promise<SessionV3CommandReceipt> {
		return sessionV3SessionCommandReceiptFromWails(
			await SelectWorkflow(
				sessionMetaToWails(meta) as Parameters<typeof SelectWorkflow>[0],
				sessionID as Parameters<typeof SelectWorkflow>[1],
				workflowSelectionToWails(selection) as Parameters<typeof SelectWorkflow>[2]
			),
			'SelectWorkflow'
		);
	}

	async setTriggerRegistrationState(
		command: SessionV3SetTriggerRegistrationStateCommand
	): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await SetTriggerRegistrationState(triggerRegistrationStateCommandToWails(command)),
			'SetTriggerRegistrationState'
		);
	}

	async acceptTriggerEvent(command: SessionV3AcceptTriggerEventCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await AcceptTriggerEvent(command as Parameters<typeof AcceptTriggerEvent>[0]),
			'AcceptTriggerEvent'
		);
	}

	async signalExecution(command: SessionV3SignalExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await SignalExecution(command as Parameters<typeof SignalExecution>[0]),
			'SignalExecution'
		);
	}

	async executeWorkItems(command: SessionV3ExecuteWorkItemsCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await ExecuteWorkItems(command as Parameters<typeof ExecuteWorkItems>[0]),
			'ExecuteWorkItems'
		);
	}

	async retryWorkItem(command: SessionV3RetryWorkItemCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await RetryWorkItem(command as Parameters<typeof RetryWorkItem>[0]),
			'RetryWorkItem'
		);
	}

	async pauseExecution(command: SessionV3PauseExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await PauseExecution(command as Parameters<typeof PauseExecution>[0]),
			'PauseExecution'
		);
	}

	async resumeExecution(command: SessionV3ResumeExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await ResumeExecution(command as Parameters<typeof ResumeExecution>[0]),
			'ResumeExecution'
		);
	}

	async cancelExecution(command: SessionV3CancelExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await CancelExecution(command as Parameters<typeof CancelExecution>[0]),
			'CancelExecution'
		);
	}

	async resolveWorkflowWait(command: SessionV3ResolveWorkflowWaitCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await ResolveWorkflowWait(resolveWorkflowWaitCommandToWails(command)),
			'ResolveWorkflowWait'
		);
	}

	async updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(
			await UpdateSessionConfiguration(command as Parameters<typeof UpdateSessionConfiguration>[0])
		);
	}

	async renameSession(command: RenameSessionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await RenameSession(command as Parameters<typeof RenameSession>[0]));
	}

	async deleteSession(command: DeleteSessionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await DeleteSession(command as Parameters<typeof DeleteSession>[0]));
	}

	async updateContinuationInput(command: UpdateContinuationInputCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(
			await UpdateContinuationInput(command as Parameters<typeof UpdateContinuationInput>[0])
		);
	}

	async continueTurn(command: ContinueTurnCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await ContinueTurn(command as Parameters<typeof ContinueTurn>[0]));
	}

	async executeCalls(command: ExecuteCallsCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await ExecuteCalls(command as Parameters<typeof ExecuteCalls>[0]));
	}

	async retryCall(command: RetryCallCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await RetryCall(command as Parameters<typeof RetryCall>[0]));
	}

	async skipCall(command: SkipCallCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await SkipCall(command as Parameters<typeof SkipCall>[0]));
	}

	async completeCallAsError(command: CompleteCallAsErrorCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(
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
	}): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await ResolveTurnWait(resolveTurnWaitCommandToWails(command)));
	}

	async setAutomationHold(command: SetAutomationHoldCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await SetAutomationHold(automationHoldCommandToWails(command)));
	}

	async pauseTurn(command: PauseTurnCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await PauseTurn(command as Parameters<typeof PauseTurn>[0]));
	}

	async resumeTurn(command: ResumeTurnCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await ResumeTurn(command as Parameters<typeof ResumeTurn>[0]));
	}

	async cancelTurn(command: CancelTurnCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await CancelTurn(command as Parameters<typeof CancelTurn>[0]));
	}

	async editAndResend(command: EditAndResendCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await EditAndResend(command as Parameters<typeof EditAndResend>[0]));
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

	async openAppView(command: MCPAppOpenViewCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await OpenAppView(command as Parameters<typeof OpenAppView>[0]));
	}

	async executeAppTool(command: MCPAppExecuteToolCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(await ExecuteAppTool(command as Parameters<typeof ExecuteAppTool>[0]));
	}

	async stageAppContext(command: MCPAppStageContextCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3BaseCommandReceiptFromWails(
			await StageAppContext(command as Parameters<typeof StageAppContext>[0])
		);
	}

	async readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return requiredObject<MCPAppResourceReadResult>(
			await ReadAppResource(request as Parameters<typeof ReadAppResource>[0]),
			'ReadAppResource'
		);
	}

	async executeDirectTool(command: SessionV3ExecuteDirectToolCommand): Promise<SessionV3DirectToolResponse> {
		return sessionV3DirectToolResponseFromWails(
			await ExecuteDirectTool(directToolCommandToWails(command)),
			'ExecuteDirectTool'
		);
	}

	async resolveDirectToolWait(command: SessionV3ResolveDirectToolWaitCommand): Promise<SessionV3DirectToolResponse> {
		return sessionV3DirectToolResponseFromWails(
			await ResolveDirectToolWait(resolveDirectToolWaitCommandToWails(command)),
			'ResolveDirectToolWait'
		);
	}

	async publishConversation(command: SessionV3PublishConversationCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3WorkflowCommandReceiptFromWails(
			await PublishConversation(publishConversationCommandToWails(command)),
			'PublishConversation'
		);
	}

	async getConversation(sessionID: SessionV3SessionID): Promise<SessionStoreConversationProjection> {
		return sessionV3ConversationProjectionFromWails(
			await GetConversation(sessionID as Parameters<typeof GetConversation>[0]),
			'GetConversation'
		);
	}

	async getSessionSnapshot(sessionID: SessionV3SessionID): Promise<SessionV3UnifiedSessionSnapshot> {
		return sessionV3UnifiedSessionSnapshotFromWails(
			await GetSessionSnapshot(sessionID as Parameters<typeof GetSessionSnapshot>[0]),
			'GetSessionSnapshot'
		);
	}

	async getTurnSnapshot(turnID: TurnID): Promise<SessionV3UnifiedTurnSnapshot> {
		return sessionV3UnifiedTurnSnapshotFromWails(
			await GetTurnSnapshot(turnID as Parameters<typeof GetTurnSnapshot>[0]),
			'GetTurnSnapshot'
		);
	}

	async readWorkflow(sessionID: SessionV3SessionID): Promise<SessionV3WorkflowProjection> {
		return sessionV3WorkflowProjectionFromWails(
			await ReadWorkflow(sessionID as Parameters<typeof ReadWorkflow>[0]),
			'ReadWorkflow'
		);
	}

	async readWorkflowSession(sessionID: SessionV3SessionID): Promise<SessionV3WorkflowSession> {
		return sessionV3WorkflowSessionFromWails(
			await ReadWorkflowSession(sessionID as Parameters<typeof ReadWorkflowSession>[0]),
			'ReadWorkflowSession'
		);
	}

	async readWorkflowExecution(
		sessionID: SessionV3SessionID,
		executionID: SessionV3ExecutionID
	): Promise<SessionV3Execution> {
		return sessionV3ExecutionFromWails(
			await ReadWorkflowExecution(
				sessionID as Parameters<typeof ReadWorkflowExecution>[0],
				executionID as Parameters<typeof ReadWorkflowExecution>[1]
			),
			'ReadWorkflowExecution'
		);
	}

	async listWorkflowSessions(request: { pageSize?: number; pageToken?: string }): Promise<SessionV3SessionPage> {
		return sessionV3SessionPageFromWails(
			await ListWorkflowSessions(request as Parameters<typeof ListWorkflowSessions>[0]),
			'ListWorkflowSessions'
		);
	}

	async searchWorkflowSessions(request: {
		query: string;
		pageSize?: number;
		pageToken?: string;
	}): Promise<SessionV3SessionPage> {
		return sessionV3SessionPageFromWails(
			await SearchWorkflowSessions(request as Parameters<typeof SearchWorkflowSessions>[0]),
			'SearchWorkflowSessions'
		);
	}

	async listWorkflowExecutions(request: {
		sessionID: SessionV3SessionID;
		activeOnly?: boolean;
		limit?: number;
	}): Promise<SessionV3ExecutionListItem[]> {
		return sessionV3ExecutionListFromWails(
			await ListWorkflowExecutions(request as Parameters<typeof ListWorkflowExecutions>[0]),
			'ListWorkflowExecutions'
		);
	}

	async exportSemanticSession(sessionID: SessionV3SessionID): Promise<SessionV3SemanticSessionExport> {
		return sessionV3SemanticSessionExportFromWails(
			await ExportSemanticSession(sessionID as Parameters<typeof ExportSemanticSession>[0]),
			'ExportSemanticSession'
		);
	}
}
