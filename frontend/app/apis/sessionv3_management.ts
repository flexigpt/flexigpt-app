// oxlint-disable typescript/parameter-properties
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
import type { SessionCommandMeta, SessionID, SessionWaitResolution, TurnID } from '@/spec/session_base';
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
	SessionV3ExecutionObserver,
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
	SessionV3SnapshotObservation,
	SessionV3SnapshotObserver,
	SessionV3SubmitCommand,
	SessionV3UnifiedSessionSnapshot,
	SessionV3UnifiedTurnSnapshot,
	SessionV3WorkflowProjection,
	SessionV3WorkflowSelectionRequest,
	SessionV3WorkflowSession,
} from '@/spec/sessionv3';
import type { WorkflowStartCommand, WorkflowTriggerRegistrationCommand } from '@/spec/workflow';
import { SessionV3ExecutionObservationKind, SessionV3SnapshotObservationKind } from '@/spec/sessionv3';

import type { ISessionV3API, ISessionV3ManagementAPI } from '@/apis/interface';

interface SessionObserverState {
	sessionID: SessionV3SessionID;
	listeners: Set<SessionV3SnapshotObserver>;
	lastEventSequence: number;
	lastSnapshotSequence: number;
	pendingEvent?: SessionV3RuntimeEvent;
	refreshQueued: boolean;
	refreshRequested: boolean;
	refreshRunning: boolean;
}

/**
 * Application-facing WorkflowSession façade.
 *
 * The Wails transport is private. Runtime events are notifications only.
 * Observers re-read the generated backend snapshot before they publish state.
 */
export class SessionV3ManagementAPI implements ISessionV3ManagementAPI {
	private readonly sessionObservers = new Map<SessionV3SessionID, SessionObserverState>();
	private runtimeEventUnsubscribe: (() => void) | undefined;

	constructor(private readonly api: ISessionV3API) {}

	subscribeRuntimeEvents(listener: (event: SessionV3RuntimeEvent) => void): () => void {
		return this.api.subscribeRuntimeEvents(listener);
	}

	observeSession(sessionID: SessionV3SessionID, listener: SessionV3SnapshotObserver): () => void {
		if (!sessionID.trim()) {
			throw new Error('Session ID is required.');
		}

		let state = this.sessionObservers.get(sessionID);

		if (!state) {
			state = {
				sessionID,
				listeners: new Set<SessionV3SnapshotObserver>(),
				lastEventSequence: -1,
				lastSnapshotSequence: -1,
				refreshQueued: false,
				refreshRequested: false,
				refreshRunning: false,
			};
			this.sessionObservers.set(sessionID, state);
		}

		state.listeners.add(listener);
		this.ensureRuntimeEventSubscription();
		this.requestSnapshot(state);

		let stopped = false;

		return () => {
			if (stopped) {
				return;
			}

			stopped = true;
			state?.listeners.delete(listener);

			if (state && state.listeners.size === 0 && this.sessionObservers.get(sessionID) === state) {
				this.sessionObservers.delete(sessionID);
				this.stopRuntimeEventSubscriptionWhenUnused();
			}
		};
	}

	observeExecution(
		sessionID: SessionV3SessionID,
		executionID: SessionV3ExecutionID,
		listener: SessionV3ExecutionObserver
	): () => void {
		if (!executionID.trim()) {
			throw new Error('Execution ID is required.');
		}

		return this.observeSession(sessionID, observation => {
			switch (observation.kind) {
				case SessionV3SnapshotObservationKind.Snapshot: {
					const execution = observation.snapshot?.workflow.executions.find(value => value.id === executionID);

					if (!execution) {
						listener({
							kind: SessionV3ExecutionObservationKind.Unavailable,
							sessionID,
							executionID,
							event: observation.event,
						});
						return;
					}

					listener({
						kind: SessionV3ExecutionObservationKind.Snapshot,
						snapshot: execution,
						event: observation.event,
					});
					return;
				}

				case SessionV3SnapshotObservationKind.Error:
					listener({
						kind: SessionV3ExecutionObservationKind.Error,
						sessionID,
						executionID,
						event: observation.event,
						error: observation.error,
					});
			}
		});
	}

	dispose(): void {
		const unsubscribe = this.runtimeEventUnsubscribe;
		this.runtimeEventUnsubscribe = undefined;
		this.sessionObservers.clear();
		unsubscribe?.();
	}

	createSession(command: SessionV3CreateSessionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.createSession(command);
	}

	submit(command: SessionV3SubmitCommand): Promise<SessionV3CommandReceipt> {
		return this.api.submit(command);
	}

	selectWorkflow(
		meta: SessionV3SessionCommandMeta,
		sessionID: SessionV3SessionID,
		selection: SessionV3WorkflowSelectionRequest
	): Promise<SessionV3CommandReceipt> {
		return this.api.selectWorkflow(meta, sessionID, selection);
	}

	startWorkflow(command: WorkflowStartCommand): Promise<SessionV3CommandReceipt> {
		return this.api.startWorkflow(command);
	}

	registerWorkflowTriggers(command: WorkflowTriggerRegistrationCommand): Promise<SessionV3CommandReceipt> {
		return this.api.registerWorkflowTriggers(command);
	}

	setTriggerRegistrationState(command: SessionV3SetTriggerRegistrationStateCommand): Promise<SessionV3CommandReceipt> {
		return this.api.setTriggerRegistrationState(command);
	}

	acceptTriggerEvent(command: SessionV3AcceptTriggerEventCommand): Promise<SessionV3CommandReceipt> {
		return this.api.acceptTriggerEvent(command);
	}

	signalExecution(command: SessionV3SignalExecutionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.signalExecution(command);
	}

	executeWorkItems(command: SessionV3ExecuteWorkItemsCommand): Promise<SessionV3CommandReceipt> {
		return this.api.executeWorkItems(command);
	}

	retryWorkItem(command: SessionV3RetryWorkItemCommand): Promise<SessionV3CommandReceipt> {
		return this.api.retryWorkItem(command);
	}

	pauseExecution(command: SessionV3PauseExecutionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.pauseExecution(command);
	}

	resumeExecution(command: SessionV3ResumeExecutionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.resumeExecution(command);
	}

	cancelExecution(command: SessionV3CancelExecutionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.cancelExecution(command);
	}

	resolveWorkflowWait(command: SessionV3ResolveWorkflowWaitCommand): Promise<SessionV3CommandReceipt> {
		return this.api.resolveWorkflowWait(command);
	}

	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<SessionV3CommandReceipt> {
		return this.api.updateSessionConfiguration(command);
	}

	renameSession(command: RenameSessionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.renameSession(command);
	}

	deleteSession(command: DeleteSessionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.deleteSession(command);
	}

	updateContinuationInput(command: UpdateContinuationInputCommand): Promise<SessionV3CommandReceipt> {
		return this.api.updateContinuationInput(command);
	}

	continueTurn(command: ContinueTurnCommand): Promise<SessionV3CommandReceipt> {
		return this.api.continueTurn(command);
	}

	executeCalls(command: ExecuteCallsCommand): Promise<SessionV3CommandReceipt> {
		return this.api.executeCalls(command);
	}

	retryCall(command: RetryCallCommand): Promise<SessionV3CommandReceipt> {
		return this.api.retryCall(command);
	}

	skipCall(command: SkipCallCommand): Promise<SessionV3CommandReceipt> {
		return this.api.skipCall(command);
	}

	completeCallAsError(command: CompleteCallAsErrorCommand): Promise<SessionV3CommandReceipt> {
		return this.api.completeCallAsError(command);
	}

	resolveTurnWait(command: {
		meta: SessionCommandMeta;
		sessionID: SessionID;
		turnID: TurnID;
		waitID: string;
		resolution: SessionWaitResolution;
		input?: unknown;
	}): Promise<SessionV3CommandReceipt> {
		return this.api.resolveTurnWait(command);
	}

	setAutomationHold(command: SetAutomationHoldCommand): Promise<SessionV3CommandReceipt> {
		return this.api.setAutomationHold(command);
	}

	pauseTurn(command: PauseTurnCommand): Promise<SessionV3CommandReceipt> {
		return this.api.pauseTurn(command);
	}

	resumeTurn(command: ResumeTurnCommand): Promise<SessionV3CommandReceipt> {
		return this.api.resumeTurn(command);
	}

	cancelTurn(command: CancelTurnCommand): Promise<SessionV3CommandReceipt> {
		return this.api.cancelTurn(command);
	}

	editAndResend(command: EditAndResendCommand): Promise<SessionV3CommandReceipt> {
		return this.api.editAndResend(command);
	}

	prepareUserMessageSkillTemplate(
		command: SessionUserMessageSkillTemplateCommand
	): Promise<SessionUserMessageSkillTemplateResult> {
		return this.api.prepareUserMessageSkillTemplate(command);
	}

	previewInstructionSkill(
		command: SessionInstructionSkillPreviewRequest
	): Promise<SessionInstructionSkillPreviewResult> {
		return this.api.previewInstructionSkill(command);
	}

	openAppView(command: MCPAppOpenViewCommand): Promise<SessionV3CommandReceipt> {
		return this.api.openAppView(command);
	}

	executeAppTool(command: MCPAppExecuteToolCommand): Promise<SessionV3CommandReceipt> {
		return this.api.executeAppTool(command);
	}

	stageAppContext(command: MCPAppStageContextCommand): Promise<SessionV3CommandReceipt> {
		return this.api.stageAppContext(command);
	}

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return this.api.readAppResource(request);
	}

	executeDirectTool(command: SessionV3ExecuteDirectToolCommand): Promise<SessionV3DirectToolResponse> {
		return this.api.executeDirectTool(command);
	}

	resolveDirectToolWait(command: SessionV3ResolveDirectToolWaitCommand): Promise<SessionV3DirectToolResponse> {
		return this.api.resolveDirectToolWait(command);
	}

	publishConversation(command: SessionV3PublishConversationCommand): Promise<SessionV3CommandReceipt> {
		return this.api.publishConversation(command);
	}

	publishRuntimeEvent(event: SessionV3RuntimeEvent): Promise<void> {
		return this.api.publishRuntimeEvent(event);
	}

	getConversation(sessionID: SessionV3SessionID): Promise<SessionStoreConversationProjection> {
		return this.api.getConversation(sessionID);
	}

	getSessionSnapshot(sessionID: SessionV3SessionID): Promise<SessionV3UnifiedSessionSnapshot> {
		return this.api.getSessionSnapshot(sessionID);
	}

	getTurnSnapshot(turnID: TurnID): Promise<SessionV3UnifiedTurnSnapshot> {
		return this.api.getTurnSnapshot(turnID);
	}

	readWorkflow(sessionID: SessionV3SessionID): Promise<SessionV3WorkflowProjection> {
		return this.api.readWorkflow(sessionID);
	}

	readWorkflowSession(sessionID: SessionV3SessionID): Promise<SessionV3WorkflowSession> {
		return this.api.readWorkflowSession(sessionID);
	}

	readWorkflowExecution(sessionID: SessionV3SessionID, executionID: SessionV3ExecutionID): Promise<SessionV3Execution> {
		return this.api.readWorkflowExecution(sessionID, executionID);
	}

	listWorkflowSessions(request: { pageSize?: number; pageToken?: string }): Promise<SessionV3SessionPage> {
		return this.api.listWorkflowSessions(request);
	}

	searchWorkflowSessions(request: {
		query: string;
		pageSize?: number;
		pageToken?: string;
	}): Promise<SessionV3SessionPage> {
		return this.api.searchWorkflowSessions(request);
	}

	listWorkflowExecutions(request: {
		sessionID: SessionV3SessionID;
		activeOnly?: boolean;
		limit?: number;
	}): Promise<SessionV3ExecutionListItem[]> {
		return this.api.listWorkflowExecutions(request);
	}

	exportSemanticSession(sessionID: SessionV3SessionID): Promise<SessionV3SemanticSessionExport> {
		return this.api.exportSemanticSession(sessionID);
	}

	private ensureRuntimeEventSubscription(): void {
		if (this.runtimeEventUnsubscribe || this.sessionObservers.size === 0) {
			return;
		}

		this.runtimeEventUnsubscribe = this.api.subscribeRuntimeEvents(event => {
			this.handleRuntimeEvent(event);
		});
	}

	private stopRuntimeEventSubscriptionWhenUnused(): void {
		if (this.sessionObservers.size > 0) {
			return;
		}

		const unsubscribe = this.runtimeEventUnsubscribe;
		this.runtimeEventUnsubscribe = undefined;
		unsubscribe?.();
	}

	private handleRuntimeEvent(event: SessionV3RuntimeEvent): void {
		const state = this.sessionObservers.get(event.sessionID);

		if (!state || event.sequence <= state.lastEventSequence) {
			return;
		}

		state.lastEventSequence = event.sequence;
		this.requestSnapshot(state, event);
	}

	private requestSnapshot(state: SessionObserverState, event?: SessionV3RuntimeEvent): void {
		if (this.sessionObservers.get(state.sessionID) !== state) {
			return;
		}

		if (event) {
			state.pendingEvent = event;
		}

		state.refreshRequested = true;

		if (state.refreshQueued || state.refreshRunning) {
			return;
		}

		state.refreshQueued = true;

		queueMicrotask(() => {
			void this.flushSnapshot(state);
		});
	}

	private async flushSnapshot(state: SessionObserverState): Promise<void> {
		state.refreshQueued = false;

		if (state.refreshRunning || this.sessionObservers.get(state.sessionID) !== state) {
			return;
		}

		state.refreshRunning = true;

		try {
			while (state.refreshRequested && this.sessionObservers.get(state.sessionID) === state) {
				state.refreshRequested = false;

				const event = state.pendingEvent;
				state.pendingEvent = undefined;

				try {
					const snapshot = await this.api.getSessionSnapshot(state.sessionID);
					const sequence = Math.max(snapshot.baseEventSequence, snapshot.workflowEventSequence);

					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					if (sequence < state.lastSnapshotSequence) {
						continue;
					}

					state.lastEventSequence = Math.max(state.lastEventSequence, sequence);
					state.lastSnapshotSequence = sequence;
					this.emitSessionObservation(state, {
						kind: SessionV3SnapshotObservationKind.Snapshot,
						snapshot,
						event,
					});
				} catch (error) {
					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					this.emitSessionObservation(state, {
						kind: SessionV3SnapshotObservationKind.Error,
						event,
						error,
					});
				}
			}
		} finally {
			state.refreshRunning = false;

			if (state.refreshRequested && this.sessionObservers.get(state.sessionID) === state) {
				this.requestSnapshot(state);
			}
		}
	}

	private emitSessionObservation(state: SessionObserverState, observation: SessionV3SnapshotObservation): void {
		for (const listener of state.listeners) {
			try {
				listener(observation);
			} catch (error) {
				console.error('Session V3 snapshot observer failed:', error);
			}
		}
	}
}
