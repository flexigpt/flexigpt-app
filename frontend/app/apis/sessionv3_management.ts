// oxlint-disable typescript/parameter-properties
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
	SessionV3ExecutionObserver,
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
	SessionV3SnapshotObservation,
	SessionV3SnapshotObserver,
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
 * Frontend-owned Session V3 and Workflow façade.
 *
 * Wails bindings remain private to WailsSessionV3API. Runtime events are
 * notifications only. Observers always re-read the durable snapshot before
 * they publish frontend state.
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
			throw new Error('Session V3 session ID is required.');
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
			throw new Error('Session V3 execution ID is required.');
		}

		return this.observeSession(sessionID, observation => {
			switch (observation.kind) {
				case SessionV3SnapshotObservationKind.Snapshot: {
					const execution = observation.snapshot?.session.executions?.find(value => value.id === executionID);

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

	submitMessage(command: SessionV3SubmitMessageCommand): Promise<SessionV3CommandReceipt> {
		return this.api.submitMessage(command);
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

	continueExecution(command: SessionV3ContinueExecutionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.continueExecution(command);
	}

	completeConversationHandoff(command: SessionV3CompleteConversationHandoffCommand): Promise<SessionV3CommandReceipt> {
		return this.api.completeConversationHandoff(command);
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

	resolveWait(command: SessionV3ResolveWaitCommand): Promise<SessionV3CommandReceipt> {
		return this.api.resolveWait(command);
	}

	renameSession(command: SessionV3RenameSessionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.renameSession(command);
	}

	updateSessionDefaults(command: SessionV3UpdateSessionDefaultsCommand): Promise<SessionV3CommandReceipt> {
		return this.api.updateSessionDefaults(command);
	}

	prepareUserMessageSkillTemplate(
		request: SessionV3UserMessageSkillTemplatePreparationRequest
	): Promise<SessionV3UserMessageSkillTemplateResult> {
		return this.api.prepareUserMessageSkillTemplate(request);
	}

	previewInstructionSkill(
		request: SessionV3InstructionSkillPreviewRequest
	): Promise<SessionV3InstructionSkillPreviewResult> {
		return this.api.previewInstructionSkill(request);
	}

	updateContinuationInput(command: SessionV3UpdateContinuationInputCommand): Promise<SessionV3CommandReceipt> {
		return this.api.updateContinuationInput(command);
	}

	executeToolCalls(command: SessionV3ExecuteToolCallsCommand): Promise<SessionV3CommandReceipt> {
		return this.api.executeToolCalls(command);
	}

	retryToolCall(command: SessionV3RetryToolCallCommand): Promise<SessionV3CommandReceipt> {
		return this.api.retryToolCall(command);
	}

	skipToolCall(command: SessionV3SkipToolCallCommand): Promise<SessionV3CommandReceipt> {
		return this.api.skipToolCall(command);
	}

	completeToolCallAsError(command: SessionV3CompleteToolCallAsErrorCommand): Promise<SessionV3CommandReceipt> {
		return this.api.completeToolCallAsError(command);
	}

	setAutomationHold(command: SessionV3SetAutomationHoldCommand): Promise<SessionV3CommandReceipt> {
		return this.api.setAutomationHold(command);
	}

	openAppView(command: SessionV3OpenAppViewCommand): Promise<SessionV3CommandReceipt> {
		return this.api.openAppView(command);
	}

	executeAppTool(command: SessionV3ExecuteAppToolCommand): Promise<SessionV3CommandReceipt> {
		return this.api.executeAppTool(command);
	}

	stageAppContext(command: SessionV3StageAppContextCommand): Promise<SessionV3CommandReceipt> {
		return this.api.stageAppContext(command);
	}

	readAppResource(request: SessionV3AppResourceReadRequest): Promise<SessionV3AppResourceReadResult> {
		return this.api.readAppResource(request);
	}

	editAndResend(command: SessionV3EditAndResendCommand): Promise<SessionV3CommandReceipt> {
		return this.api.editAndResend(command);
	}

	deleteSession(command: SessionV3DeleteSessionCommand): Promise<SessionV3CommandReceipt> {
		return this.api.deleteSession(command);
	}

	conversation(id: SessionV3SessionID): Promise<SessionV3ConversationProjection> {
		return this.api.conversation(id);
	}

	activities(id: SessionV3SessionID): Promise<SessionV3ActivityProjection> {
		return this.api.activities(id);
	}

	sessionRuntimeProjection(id: SessionV3SessionID): Promise<SessionV3SessionRuntimeProjection> {
		return this.api.sessionRuntimeProjection(id);
	}

	snapshot(id: SessionV3SessionID): Promise<SessionV3SessionSnapshotProjection> {
		return this.api.snapshot(id);
	}

	modelOperations(id: SessionV3SessionID): Promise<SessionV3ModelOperationProjection[]> {
		return this.api.modelOperations(id);
	}

	toolCalls(id: SessionV3SessionID): Promise<SessionV3ToolCallProjection[]> {
		return this.api.toolCalls(id);
	}

	toolAttempts(id: SessionV3SessionID): Promise<SessionV3ToolAttemptProjection[]> {
		return this.api.toolAttempts(id);
	}

	waits(id: SessionV3SessionID): Promise<SessionV3WaitProjection[]> {
		return this.api.waits(id);
	}

	apps(id: SessionV3SessionID): Promise<SessionV3AppInstance[]> {
		return this.api.apps(id);
	}

	usage(id: SessionV3SessionID): Promise<SessionV3ExecutionUsageProjection[]> {
		return this.api.usage(id);
	}

	workflow(id: SessionV3SessionID): Promise<SessionV3WorkflowProjection> {
		return this.api.workflow(id);
	}

	execution(sessionID: SessionV3SessionID, executionID: SessionV3ExecutionID): Promise<SessionV3Execution> {
		return this.api.execution(sessionID, executionID);
	}

	listSessions(request: SessionV3ListSessionsRequest): Promise<SessionV3SessionPage> {
		return this.api.listSessions(request);
	}

	searchSessions(request: SessionV3SearchSessionsRequest): Promise<SessionV3SessionPage> {
		return this.api.searchSessions(request);
	}

	listExecutions(request: SessionV3ListExecutionsRequest): Promise<SessionV3ExecutionListItem[]> {
		return this.api.listExecutions(request);
	}

	session(id: SessionV3SessionID): Promise<SessionV3Session> {
		return this.api.session(id);
	}

	exportSession(id: SessionV3SessionID): Promise<SessionV3SemanticSessionExport> {
		return this.api.exportSession(id);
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
					const snapshot = await this.api.snapshot(state.sessionID);

					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					if (snapshot.session.eventSequence < state.lastSnapshotSequence) {
						continue;
					}

					state.lastEventSequence = Math.max(state.lastEventSequence, snapshot.session.eventSequence);
					state.lastSnapshotSequence = snapshot.session.eventSequence;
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
