import { Events } from '@wailsio/runtime';

import type {
	SessionV3AcceptTriggerEventCommand,
	SessionV3ActivityProjection,
	SessionV3AppInstance,
	SessionV3AppResourceReadRequest,
	SessionV3AppResourceReadResult,
	SessionV3CancelExecutionCommand,
	SessionV3CommandReceipt,
	SessionV3CompleteConversationHandoffCommand,
	SessionV3CompleteToolCallAsErrorCommand,
	SessionV3ContinueExecutionCommand,
	SessionV3ConversationProjection,
	SessionV3CreateSessionCommand,
	SessionV3DeleteSessionCommand,
	SessionV3EditAndResendCommand,
	SessionV3ExecuteAppToolCommand,
	SessionV3ExecuteToolCallsCommand,
	SessionV3ExecuteWorkItemsCommand,
	SessionV3Execution,
	SessionV3ExecutionID,
	SessionV3ExecutionListItem,
	SessionV3ExecutionUsageProjection,
	SessionV3InstructionSkillPreviewRequest,
	SessionV3InstructionSkillPreviewResult,
	SessionV3ListExecutionsRequest,
	SessionV3ListSessionsRequest,
	SessionV3ModelOperationProjection,
	SessionV3OpenAppViewCommand,
	SessionV3PauseExecutionCommand,
	SessionV3RenameSessionCommand,
	SessionV3ResolveWaitCommand,
	SessionV3ResumeExecutionCommand,
	SessionV3RetryToolCallCommand,
	SessionV3RuntimeEvent,
	SessionV3SearchSessionsRequest,
	SessionV3SemanticSessionExport,
	SessionV3Session,
	SessionV3SessionID,
	SessionV3SessionPage,
	SessionV3SessionRuntimeProjection,
	SessionV3SessionSnapshotProjection,
	SessionV3SetAutomationHoldCommand,
	SessionV3SetTriggerRegistrationStateCommand,
	SessionV3SignalExecutionCommand,
	SessionV3SkipToolCallCommand,
	SessionV3StageAppContextCommand,
	SessionV3SubmitMessageCommand,
	SessionV3ToolAttemptProjection,
	SessionV3ToolCallProjection,
	SessionV3UpdateContinuationInputCommand,
	SessionV3UpdateSessionDefaultsCommand,
	SessionV3UserMessageSkillTemplatePreparationRequest,
	SessionV3UserMessageSkillTemplateResult,
	SessionV3WaitProjection,
	SessionV3WorkflowProjection,
} from '@/spec/sessionv3';
import type { WorkflowStartCommand, WorkflowTriggerRegistrationCommand } from '@/spec/workflow';
import {
	SessionV3AutomationHoldScope,
	SessionV3TriggerRegistrationState,
	SessionV3WaitResolution,
} from '@/spec/sessionv3';

import type { ISessionV3API } from '@/apis/interface';
import {
	sessionV3CommandReceiptFromWails,
	sessionV3ExecutionListFromWails,
	sessionV3ProjectionArrayFromWails,
	sessionV3ProjectionFromWails,
	sessionV3RuntimeEventFromWails,
	sessionV3SemanticSessionExportFromWails,
	sessionV3SessionPageFromWails,
} from '@/apis/wailsapi/sessionv3_projection';
import { enumToWails } from '@/apis/wailsapi/transport';
import {
	AcceptTriggerEvent,
	Activities,
	Apps,
	CancelExecution,
	CompleteConversationHandoff,
	CompleteToolCallAsError,
	ContinueExecution,
	Conversation,
	CreateSession,
	DeleteSession,
	EditAndResend,
	ExecuteAppTool,
	ExecuteToolCalls,
	ExecuteWorkItems,
	ExportSession,
	ListExecutions,
	ListSessions,
	ModelOperations,
	OpenAppView,
	PauseExecution,
	PrepareUserMessageSkillTemplate,
	PreviewInstructionSkill,
	ReadAppResource,
	Execution as ReadExecution,
	Session as ReadSession,
	Workflow as ReadWorkflow,
	RegisterWorkflowTriggers,
	RenameSession,
	ResolveWait,
	ResumeExecution,
	RetryToolCall,
	SearchSessions,
	SessionRuntimeProjection,
	SetAutomationHold,
	SetTriggerRegistrationState,
	SignalExecution,
	SkipToolCall,
	Snapshot,
	StageAppContext,
	StartWorkflow,
	SubmitMessage,
	ToolAttempts,
	ToolCalls,
	UpdateContinuationInput,
	UpdateSessionDefaults,
	Usage,
	Waits,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/sessionv3wrapper';

const SESSION_V3_RUNTIME_EVENT_NAME = 'session-v3-runtime:event';

type RuntimeEventListener = (event: SessionV3RuntimeEvent) => void;

const runtimeEventListeners = new Set<RuntimeEventListener>();
let runtimeEventBridgeAttached = false;
let runtimeEventBridgeUnsubscribe: (() => void) | undefined;

function dispatchRuntimeEvent(raw: unknown): void {
	let event: SessionV3RuntimeEvent;

	try {
		event = sessionV3RuntimeEventFromWails(raw, SESSION_V3_RUNTIME_EVENT_NAME);
	} catch (error) {
		console.error('Invalid Session V3 runtime event payload:', error, raw);
		return;
	}

	for (const listener of runtimeEventListeners) {
		try {
			listener(event);
		} catch (error) {
			console.error('Session V3 runtime event listener failed:', error);
		}
	}
}

function attachRuntimeEventBridge(): void {
	if (runtimeEventBridgeAttached) {
		return;
	}

	runtimeEventBridgeUnsubscribe = Events.On(SESSION_V3_RUNTIME_EVENT_NAME, payload => {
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

function triggerRegistrationStateCommandToWails(
	command: SessionV3SetTriggerRegistrationStateCommand
): Parameters<typeof SetTriggerRegistrationState>[0] {
	return {
		...command,
		state: enumToWails<
			SessionV3TriggerRegistrationState,
			NonNullable<Parameters<typeof SetTriggerRegistrationState>[0]['state']>
		>(command.state, SessionV3TriggerRegistrationState, 'SetTriggerRegistrationStateCommand.state'),
	};
}

function resolveWaitCommandToWails(command: SessionV3ResolveWaitCommand): Parameters<typeof ResolveWait>[0] {
	return {
		...command,
		resolution: enumToWails<SessionV3WaitResolution, NonNullable<Parameters<typeof ResolveWait>[0]['resolution']>>(
			command.resolution,
			SessionV3WaitResolution,
			'ResolveWaitCommand.resolution'
		),
	};
}

function automationHoldCommandToWails(
	command: SessionV3SetAutomationHoldCommand
): Parameters<typeof SetAutomationHold>[0] {
	const { scope, ...commandWithoutScope } = command;

	return {
		...commandWithoutScope,
		...(scope === undefined
			? {}
			: {
					scope: enumToWails<
						SessionV3AutomationHoldScope,
						NonNullable<Parameters<typeof SetAutomationHold>[0]['scope']>
					>(scope, SessionV3AutomationHoldScope, 'SetAutomationHoldCommand.scope'),
				}),
	};
}

/**
 * Wails transport adapter for the backend-owned SessionV3Wrapper.
 *
 * It contains the only frontend imports of generated Session V3 bindings.
 * The public application surface is SessionV3ManagementAPI.
 */
export class WailsSessionV3API implements ISessionV3API {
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

	async createSession(command: SessionV3CreateSessionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await CreateSession(command as Parameters<typeof CreateSession>[0]),
			'CreateSession'
		);
	}

	async submitMessage(command: SessionV3SubmitMessageCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await SubmitMessage(command as Parameters<typeof SubmitMessage>[0]),
			'SubmitMessage'
		);
	}

	async startWorkflow(command: WorkflowStartCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await StartWorkflow(command as Parameters<typeof StartWorkflow>[0]),
			'StartWorkflow'
		);
	}

	async registerWorkflowTriggers(command: WorkflowTriggerRegistrationCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await RegisterWorkflowTriggers(command as Parameters<typeof RegisterWorkflowTriggers>[0]),
			'RegisterWorkflowTriggers'
		);
	}

	async setTriggerRegistrationState(
		command: SessionV3SetTriggerRegistrationStateCommand
	): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await SetTriggerRegistrationState(triggerRegistrationStateCommandToWails(command)),
			'SetTriggerRegistrationState'
		);
	}

	async acceptTriggerEvent(command: SessionV3AcceptTriggerEventCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await AcceptTriggerEvent(command as Parameters<typeof AcceptTriggerEvent>[0]),
			'AcceptTriggerEvent'
		);
	}

	async signalExecution(command: SessionV3SignalExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await SignalExecution(command as Parameters<typeof SignalExecution>[0]),
			'SignalExecution'
		);
	}

	async executeWorkItems(command: SessionV3ExecuteWorkItemsCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await ExecuteWorkItems(command as Parameters<typeof ExecuteWorkItems>[0]),
			'ExecuteWorkItems'
		);
	}

	async continueExecution(command: SessionV3ContinueExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await ContinueExecution(command as Parameters<typeof ContinueExecution>[0]),
			'ContinueExecution'
		);
	}

	async completeConversationHandoff(
		command: SessionV3CompleteConversationHandoffCommand
	): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await CompleteConversationHandoff(command as Parameters<typeof CompleteConversationHandoff>[0]),
			'CompleteConversationHandoff'
		);
	}

	async pauseExecution(command: SessionV3PauseExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await PauseExecution(command as Parameters<typeof PauseExecution>[0]),
			'PauseExecution'
		);
	}

	async resumeExecution(command: SessionV3ResumeExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await ResumeExecution(command as Parameters<typeof ResumeExecution>[0]),
			'ResumeExecution'
		);
	}

	async cancelExecution(command: SessionV3CancelExecutionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await CancelExecution(command as Parameters<typeof CancelExecution>[0]),
			'CancelExecution'
		);
	}

	async resolveWait(command: SessionV3ResolveWaitCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(await ResolveWait(resolveWaitCommandToWails(command)), 'ResolveWait');
	}

	async renameSession(command: SessionV3RenameSessionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await RenameSession(command as Parameters<typeof RenameSession>[0]),
			'RenameSession'
		);
	}

	async updateSessionDefaults(command: SessionV3UpdateSessionDefaultsCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await UpdateSessionDefaults(command as Parameters<typeof UpdateSessionDefaults>[0]),
			'UpdateSessionDefaults'
		);
	}

	async prepareUserMessageSkillTemplate(
		request: SessionV3UserMessageSkillTemplatePreparationRequest
	): Promise<SessionV3UserMessageSkillTemplateResult> {
		return sessionV3ProjectionFromWails<SessionV3UserMessageSkillTemplateResult>(
			await PrepareUserMessageSkillTemplate(request as Parameters<typeof PrepareUserMessageSkillTemplate>[0]),
			'PrepareUserMessageSkillTemplate'
		);
	}

	async previewInstructionSkill(
		request: SessionV3InstructionSkillPreviewRequest
	): Promise<SessionV3InstructionSkillPreviewResult> {
		return sessionV3ProjectionFromWails<SessionV3InstructionSkillPreviewResult>(
			await PreviewInstructionSkill(request as Parameters<typeof PreviewInstructionSkill>[0]),
			'PreviewInstructionSkill'
		);
	}

	async updateContinuationInput(command: SessionV3UpdateContinuationInputCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await UpdateContinuationInput(command as Parameters<typeof UpdateContinuationInput>[0]),
			'UpdateContinuationInput'
		);
	}

	async executeToolCalls(command: SessionV3ExecuteToolCallsCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await ExecuteToolCalls(command as Parameters<typeof ExecuteToolCalls>[0]),
			'ExecuteToolCalls'
		);
	}

	async retryToolCall(command: SessionV3RetryToolCallCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await RetryToolCall(command as Parameters<typeof RetryToolCall>[0]),
			'RetryToolCall'
		);
	}

	async skipToolCall(command: SessionV3SkipToolCallCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await SkipToolCall(command as Parameters<typeof SkipToolCall>[0]),
			'SkipToolCall'
		);
	}

	async completeToolCallAsError(command: SessionV3CompleteToolCallAsErrorCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			// oxlint-disable-next-line unicorn/throw-new-error
			await CompleteToolCallAsError(command as Parameters<typeof CompleteToolCallAsError>[0]),
			'CompleteToolCallAsError'
		);
	}

	async setAutomationHold(command: SessionV3SetAutomationHoldCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await SetAutomationHold(automationHoldCommandToWails(command)),
			'SetAutomationHold'
		);
	}

	async openAppView(command: SessionV3OpenAppViewCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await OpenAppView(command as Parameters<typeof OpenAppView>[0]),
			'OpenAppView'
		);
	}

	async executeAppTool(command: SessionV3ExecuteAppToolCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await ExecuteAppTool(command as Parameters<typeof ExecuteAppTool>[0]),
			'ExecuteAppTool'
		);
	}

	async stageAppContext(command: SessionV3StageAppContextCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await StageAppContext(command as Parameters<typeof StageAppContext>[0]),
			'StageAppContext'
		);
	}

	async readAppResource(request: SessionV3AppResourceReadRequest): Promise<SessionV3AppResourceReadResult> {
		return sessionV3ProjectionFromWails<SessionV3AppResourceReadResult>(
			await ReadAppResource(request as Parameters<typeof ReadAppResource>[0]),
			'ReadAppResource'
		);
	}

	async editAndResend(command: SessionV3EditAndResendCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await EditAndResend(command as Parameters<typeof EditAndResend>[0]),
			'EditAndResend'
		);
	}

	async deleteSession(command: SessionV3DeleteSessionCommand): Promise<SessionV3CommandReceipt> {
		return sessionV3CommandReceiptFromWails(
			await DeleteSession(command as Parameters<typeof DeleteSession>[0]),
			'DeleteSession'
		);
	}

	async conversation(id: SessionV3SessionID): Promise<SessionV3ConversationProjection> {
		return sessionV3ProjectionFromWails<SessionV3ConversationProjection>(
			await Conversation(id as Parameters<typeof Conversation>[0]),
			'Conversation'
		);
	}

	async activities(id: SessionV3SessionID): Promise<SessionV3ActivityProjection> {
		return sessionV3ProjectionFromWails<SessionV3ActivityProjection>(
			await Activities(id as Parameters<typeof Activities>[0]),
			'Activities'
		);
	}

	async sessionRuntimeProjection(id: SessionV3SessionID): Promise<SessionV3SessionRuntimeProjection> {
		return sessionV3ProjectionFromWails<SessionV3SessionRuntimeProjection>(
			await SessionRuntimeProjection(id as Parameters<typeof SessionRuntimeProjection>[0]),
			'SessionRuntimeProjection'
		);
	}

	async snapshot(id: SessionV3SessionID): Promise<SessionV3SessionSnapshotProjection> {
		return sessionV3ProjectionFromWails<SessionV3SessionSnapshotProjection>(
			await Snapshot(id as Parameters<typeof Snapshot>[0]),
			'Snapshot'
		);
	}

	async modelOperations(id: SessionV3SessionID): Promise<SessionV3ModelOperationProjection[]> {
		return sessionV3ProjectionArrayFromWails<SessionV3ModelOperationProjection>(
			await ModelOperations(id as Parameters<typeof ModelOperations>[0]),
			'ModelOperations'
		);
	}

	async toolCalls(id: SessionV3SessionID): Promise<SessionV3ToolCallProjection[]> {
		return sessionV3ProjectionArrayFromWails<SessionV3ToolCallProjection>(
			await ToolCalls(id as Parameters<typeof ToolCalls>[0]),
			'ToolCalls'
		);
	}

	async toolAttempts(id: SessionV3SessionID): Promise<SessionV3ToolAttemptProjection[]> {
		return sessionV3ProjectionArrayFromWails<SessionV3ToolAttemptProjection>(
			await ToolAttempts(id as Parameters<typeof ToolAttempts>[0]),
			'ToolAttempts'
		);
	}

	async waits(id: SessionV3SessionID): Promise<SessionV3WaitProjection[]> {
		return sessionV3ProjectionArrayFromWails<SessionV3WaitProjection>(
			await Waits(id as Parameters<typeof Waits>[0]),
			'Waits'
		);
	}

	async apps(id: SessionV3SessionID): Promise<SessionV3AppInstance[]> {
		return sessionV3ProjectionArrayFromWails<SessionV3AppInstance>(
			await Apps(id as Parameters<typeof Apps>[0]),
			'Apps'
		);
	}

	async usage(id: SessionV3SessionID): Promise<SessionV3ExecutionUsageProjection[]> {
		return sessionV3ProjectionArrayFromWails<SessionV3ExecutionUsageProjection>(
			await Usage(id as Parameters<typeof Usage>[0]),
			'Usage'
		);
	}

	async workflow(id: SessionV3SessionID): Promise<SessionV3WorkflowProjection> {
		return sessionV3ProjectionFromWails<SessionV3WorkflowProjection>(
			await ReadWorkflow(id as Parameters<typeof ReadWorkflow>[0]),
			'Workflow'
		);
	}

	async execution(sessionID: SessionV3SessionID, executionID: SessionV3ExecutionID): Promise<SessionV3Execution> {
		return sessionV3ProjectionFromWails<SessionV3Execution>(
			await ReadExecution(
				sessionID as Parameters<typeof ReadExecution>[0],
				executionID as Parameters<typeof ReadExecution>[1]
			),
			'Execution'
		);
	}

	async listSessions(request: SessionV3ListSessionsRequest): Promise<SessionV3SessionPage> {
		return sessionV3SessionPageFromWails(
			await ListSessions(request as Parameters<typeof ListSessions>[0]),
			'ListSessions'
		);
	}

	async searchSessions(request: SessionV3SearchSessionsRequest): Promise<SessionV3SessionPage> {
		return sessionV3SessionPageFromWails(
			await SearchSessions(request as Parameters<typeof SearchSessions>[0]),
			'SearchSessions'
		);
	}

	async listExecutions(request: SessionV3ListExecutionsRequest): Promise<SessionV3ExecutionListItem[]> {
		return sessionV3ExecutionListFromWails(
			await ListExecutions(request as Parameters<typeof ListExecutions>[0]),
			'ListExecutions'
		);
	}

	async session(id: SessionV3SessionID): Promise<SessionV3Session> {
		return sessionV3ProjectionFromWails<SessionV3Session>(
			await ReadSession(id as Parameters<typeof ReadSession>[0]),
			'Session'
		);
	}

	async exportSession(id: SessionV3SessionID): Promise<SessionV3SemanticSessionExport> {
		return sessionV3SemanticSessionExportFromWails(
			await ExportSession(id as Parameters<typeof ExportSession>[0]),
			'ExportSession'
		);
	}
}
