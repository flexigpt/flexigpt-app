// oxlint-disable typescript/parameter-properties
import type {
	CancelTurnCommand,
	CompleteCallAsErrorCommand,
	ContinueTurnCommand,
	DeleteSessionCommand,
	ExecuteCallsCommand,
	PauseTurnCommand,
	RenameSessionCommand,
	ResolveWaitCommand,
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
import type { SessionID } from '@/spec/session_core';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/spec/session_mcp';
import type {
	SessionStoreConversationProjection,
	SessionStoreListSessionsRequest,
	SessionStoreSearchSessionsRequest,
} from '@/spec/session_store';
import type { ExecuteSessionDirectToolCommand, ResolveSessionDirectToolWaitCommand } from '@/spec/session_tool';
import type {
	SessionWorkflowCommandMeta,
	SessionWorkflowCommandReceipt,
	SessionWorkflowCreateCommand,
	SessionWorkflowEvent,
	SessionWorkflowPage,
	SessionWorkflowPreparationRequest,
	SessionWorkflowSemanticExport,
	SessionWorkflowSnapshot,
	SessionWorkflowSnapshotObservation,
	SessionWorkflowSubmitCommand,
	SessionWorkflowTurnObservation,
	SessionWorkflowTurnSnapshot,
	WorkflowAcceptTriggerEventCommand,
	WorkflowCancelExecutionCommand,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowExecutionObservation,
	WorkflowPauseExecutionCommand,
	WorkflowPublishConversationCommand,
	WorkflowResolveWaitCommand,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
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
import { SessionRuntimeEventKind } from '@/spec/session_base';
import {
	SessionWorkflowEventOwner,
	SessionWorkflowSnapshotObservationKind,
	SessionWorkflowTurnObservationKind,
	WorkflowExecutionObservationKind as WorkflowExecutionObservationKindValue,
} from '@/spec/session_workflow';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';

type WorkflowSessionSnapshotObserver = (observation: SessionWorkflowSnapshotObservation) => void;

type WorkflowExecutionObserver = (observation: WorkflowExecutionObservation) => void;

type WorkflowTurnObserver = (observation: SessionWorkflowTurnObservation) => void;

interface WorkflowSessionObserverState {
	sessionID: SessionID;
	listeners: Set<WorkflowSessionSnapshotObserver>;

	lastBaseEventSequence: number;
	lastWorkflowEventSequence: number;
	lastBaseSnapshotSequence: number;
	lastWorkflowSnapshotSequence: number;
	lastSnapshot?: SessionWorkflowSnapshot;

	pendingEvent?: SessionWorkflowEvent;
	refreshQueued: boolean;
	refreshRequested: boolean;
	refreshRunning: boolean;
}

/**
 * Application-facing WorkflowSession facade.
 *
 * This is the frontend boundary for durable Session work. It delegates all
 * Base-owned controls to the unified backend service and keeps graph controls
 * explicit.
 */
export class WorkflowSessionManagementAPI {
	private readonly sessionObservers = new Map<SessionID, WorkflowSessionObserverState>();
	private runtimeEventUnsubscribe: (() => void) | undefined;

	constructor(private readonly api: IWorkflowSessionTransportAPI) {}

	subscribeRuntimeEvents(listener: (event: SessionWorkflowEvent) => void): () => void {
		return this.api.subscribeRuntimeEvents(listener);
	}

	observeSession(sessionID: SessionID, listener: WorkflowSessionSnapshotObserver): () => void {
		if (!sessionID.trim()) {
			throw new Error('Session ID is required.');
		}

		let state = this.sessionObservers.get(sessionID);

		if (!state) {
			state = {
				sessionID,
				listeners: new Set<WorkflowSessionSnapshotObserver>(),
				lastBaseEventSequence: -1,
				lastWorkflowEventSequence: -1,
				lastBaseSnapshotSequence: -1,
				lastWorkflowSnapshotSequence: -1,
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

	/**
	 * Base Turn observation remains a Base-derived read model. It is exposed
	 * through WorkflowSession so Apps do not need a second Session transport.
	 */
	observeTurn(sessionID: SessionID, turnID: string, listener: WorkflowTurnObserver): () => void {
		return this.observeSession(sessionID, observation => {
			switch (observation.kind) {
				case SessionWorkflowSnapshotObservationKind.Snapshot: {
					if (!observation.snapshot) {
						listener({
							kind: SessionWorkflowTurnObservationKind.Unavailable,
							sessionID,
							turnID,
							event: observation.event,
						});
						return;
					}

					const turn = observation.snapshot.base.turns.find(candidate => candidate.id === turnID);
					if (!turn) {
						listener({
							kind: SessionWorkflowTurnObservationKind.Unavailable,
							sessionID,
							turnID,
							event: observation.event,
						});
						return;
					}

					const turnSnapshot: SessionWorkflowTurnSnapshot = {
						base: {
							sessionID,
							sessionRevision: observation.snapshot.base.session.revision,
							turn,
						},
					};

					listener({
						kind: SessionWorkflowTurnObservationKind.Snapshot,
						event: observation.event,
						snapshot: turnSnapshot,
					});
					return;
				}

				case SessionWorkflowSnapshotObservationKind.Deleted:
					listener({
						kind: SessionWorkflowTurnObservationKind.Deleted,
						sessionID,
						turnID,
						event: observation.event,
					});
					return;

				case SessionWorkflowSnapshotObservationKind.Unavailable:
					listener({
						kind: SessionWorkflowTurnObservationKind.Unavailable,
						sessionID,
						turnID,
						event: observation.event,
					});
					return;

				case SessionWorkflowSnapshotObservationKind.Error:
					listener({
						kind: SessionWorkflowTurnObservationKind.Error,
						sessionID,
						turnID,
						event: observation.event,
						error: observation.error,
					});
			}
		});
	}

	observeExecution(
		sessionID: SessionID,
		executionID: WorkflowExecutionID,
		listener: WorkflowExecutionObserver
	): () => void {
		return this.observeSession(sessionID, observation => {
			if (observation.kind === SessionWorkflowSnapshotObservationKind.Snapshot) {
				const execution = observation.snapshot?.workflow.executions.find(candidate => candidate.id === executionID);

				if (!execution) {
					listener({
						kind: WorkflowExecutionObservationKindValue.Unavailable,
						sessionID,
						executionID,
						event: observation.event,
					} satisfies WorkflowExecutionObservation);
					return;
				}

				listener({
					kind: WorkflowExecutionObservationKindValue.Snapshot,
					snapshot: execution,
					event: observation.event,
				} satisfies WorkflowExecutionObservation);
				return;
			}

			if (observation.kind === SessionWorkflowSnapshotObservationKind.Error) {
				listener({
					kind: WorkflowExecutionObservationKindValue.Error,
					sessionID,
					executionID,
					event: observation.event,
					error: observation.error,
				} satisfies WorkflowExecutionObservation);
				return;
			}

			listener({
				kind: WorkflowExecutionObservationKindValue.Unavailable,
				sessionID,
				executionID,
				event: observation.event,
			} satisfies WorkflowExecutionObservation);
		});
	}

	dispose(): void {
		const unsubscribe = this.runtimeEventUnsubscribe;
		this.runtimeEventUnsubscribe = undefined;
		this.sessionObservers.clear();
		unsubscribe?.();
	}

	createSession(command: SessionWorkflowCreateCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.createSession(command);
	}

	listWorkflowOptions(): Promise<WorkflowOption[]> {
		return this.api.listWorkflowOptions();
	}

	getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest = {}): Promise<WorkflowEntryDescription> {
		return this.api.getWorkflowEntryDescription(request);
	}

	prepareWorkflowSubmission(request: SessionWorkflowPreparationRequest): Promise<WorkflowPreparationSummary> {
		return this.api.prepareWorkflowSubmission(request);
	}

	submit(command: SessionWorkflowSubmitCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.submit(command);
	}

	selectWorkflow(
		meta: SessionWorkflowCommandMeta,
		sessionID: SessionID,
		selection: WorkflowSelection
	): Promise<SessionWorkflowCommandReceipt> {
		return this.api.selectWorkflow(meta, sessionID, selection);
	}

	updateContinuationInput(command: UpdateContinuationInputCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.updateContinuationInput(command);
	}

	continueTurn(command: ContinueTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.continueTurn(command);
	}

	executeCalls(command: ExecuteCallsCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.executeCalls(command);
	}

	retryCall(command: RetryCallCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.retryCall(command);
	}

	skipCall(command: SkipCallCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.skipCall(command);
	}

	completeCallAsError(command: CompleteCallAsErrorCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.completeCallAsError(command);
	}

	resolveTurnWait(command: ResolveWaitCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.resolveTurnWait(command);
	}

	setAutomationHold(command: SetAutomationHoldCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.setAutomationHold(command);
	}

	pauseTurn(command: PauseTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.pauseTurn(command);
	}

	resumeTurn(command: ResumeTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.resumeTurn(command);
	}

	cancelTurn(command: CancelTurnCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.cancelTurn(command);
	}

	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.updateSessionConfiguration(command);
	}

	renameSession(command: RenameSessionCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.renameSession(command);
	}

	deleteSession(command: DeleteSessionCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.deleteSession(command);
	}

	pauseExecution(command: WorkflowPauseExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.pauseExecution(command);
	}

	resumeExecution(command: WorkflowResumeExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.resumeExecution(command);
	}

	cancelExecution(command: WorkflowCancelExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.cancelExecution(command);
	}

	executeWorkItems(command: WorkflowExecuteWorkItemsCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.executeWorkItems(command);
	}

	retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.retryWorkItem(command);
	}

	resolveWorkflowWait(command: WorkflowResolveWaitCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.resolveWorkflowWait(command);
	}

	signalExecution(command: WorkflowSignalExecutionCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.signalExecution(command);
	}

	setTriggerRegistrationState(
		command: WorkflowSetTriggerRegistrationStateCommand
	): Promise<SessionWorkflowCommandReceipt> {
		return this.api.setTriggerRegistrationState(command);
	}

	acceptTriggerEvent(command: WorkflowAcceptTriggerEventCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.acceptTriggerEvent(command);
	}

	publishConversation(command: WorkflowPublishConversationCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.publishConversation(command);
	}

	executeDirectTool(command: ExecuteSessionDirectToolCommand) {
		return this.api.executeDirectTool(command);
	}

	resolveDirectToolWait(command: ResolveSessionDirectToolWaitCommand) {
		return this.api.resolveDirectToolWait(command);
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

	openAppView(command: MCPAppOpenViewCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.openAppView(command);
	}

	executeAppTool(command: MCPAppExecuteToolCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.executeAppTool(command);
	}

	stageAppContext(command: MCPAppStageContextCommand): Promise<SessionWorkflowCommandReceipt> {
		return this.api.stageAppContext(command);
	}

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return this.api.readAppResource(request);
	}

	getConversation(sessionID: SessionID): Promise<SessionStoreConversationProjection> {
		return this.api.getConversation(sessionID);
	}

	getSessionSnapshot(sessionID: SessionID): Promise<SessionWorkflowSnapshot> {
		return this.api.getSessionSnapshot(sessionID);
	}

	async getTurnSnapshot(turnID: string): Promise<SessionWorkflowTurnSnapshot> {
		return this.api.getTurnSnapshot(turnID);
	}

	readExecution(sessionID: SessionID, executionID: WorkflowExecutionID): Promise<WorkflowExecution> {
		return this.api.readWorkflowExecution(sessionID, executionID);
	}

	async listSessions(request: SessionStoreListSessionsRequest = {}): Promise<SessionWorkflowPage> {
		return this.api.listWorkflowSessions(request);
	}

	async searchSessions(request: SessionStoreSearchSessionsRequest): Promise<SessionWorkflowPage> {
		return this.api.searchWorkflowSessions(request);
	}

	exportSemanticSession(sessionID: SessionID): Promise<SessionWorkflowSemanticExport> {
		return this.api.exportSemanticSession(sessionID);
	}

	private ensureRuntimeEventSubscription(): void {
		if (this.runtimeEventUnsubscribe || this.sessionObservers.size === 0) {
			return;
		}

		this.runtimeEventUnsubscribe = this.api.subscribeRuntimeEvents(event => {
			this.handleRuntimeEvent(event as unknown as SessionWorkflowEvent);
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

	private handleRuntimeEvent(event: SessionWorkflowEvent): void {
		const state = this.sessionObservers.get(event.sessionID);

		if (!state) {
			return;
		}

		if (event.owner === SessionWorkflowEventOwner.Base && event.base?.kind === SessionRuntimeEventKind.SessionDeleted) {
			this.emit(state, {
				kind: SessionWorkflowSnapshotObservationKind.Deleted,
				event,
			});
			this.sessionObservers.delete(event.sessionID);
			this.stopRuntimeEventSubscriptionWhenUnused();
			return;
		}

		if (!this.eventAdvancesOwner(state, event)) {
			return;
		}

		this.requestSnapshot(state, event);
	}

	private eventAdvancesOwner(state: WorkflowSessionObserverState, event: SessionWorkflowEvent): boolean {
		switch (event.owner) {
			case SessionWorkflowEventOwner.Base: {
				const sequence = event.base?.sequence;
				if (sequence === undefined || sequence <= state.lastBaseEventSequence) {
					return false;
				}
				state.lastBaseEventSequence = sequence;
				return true;
			}

			case SessionWorkflowEventOwner.Workflow: {
				const sequence = event.workflow?.sequence;
				if (sequence === undefined || sequence <= state.lastWorkflowEventSequence) {
					return false;
				}
				state.lastWorkflowEventSequence = sequence;
				return true;
			}

			default: {
				const unreachableOwner = event.owner;
				// oxlint-disable-next-line typescript/restrict-template-expressions
				throw new Error(`Unsupported WorkflowSession event owner: ${unreachableOwner}`);
			}
		}
	}

	private requestSnapshot(state: WorkflowSessionObserverState, event?: SessionWorkflowEvent): void {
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

	private async flushSnapshot(state: WorkflowSessionObserverState): Promise<void> {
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
					const merged = this.mergeOwnerMonotonicSnapshot(state, snapshot);

					if (this.sessionObservers.get(state.sessionID) !== state || !merged) {
						continue;
					}

					state.lastSnapshot = merged;
					if (merged.baseEventSequence > state.lastBaseSnapshotSequence) {
						state.lastBaseSnapshotSequence = merged.baseEventSequence;
					}
					if (merged.workflowEventSequence > state.lastWorkflowSnapshotSequence) {
						state.lastWorkflowSnapshotSequence = merged.workflowEventSequence;
					}

					this.emit(state, {
						kind: SessionWorkflowSnapshotObservationKind.Snapshot,
						snapshot: merged,
						event,
					});
				} catch (error) {
					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					this.emit(state, {
						kind: SessionWorkflowSnapshotObservationKind.Error,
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

	private mergeOwnerMonotonicSnapshot(
		state: WorkflowSessionObserverState,
		snapshot: SessionWorkflowSnapshot
	): SessionWorkflowSnapshot | undefined {
		const previous = state.lastSnapshot;
		const baseFresh = snapshot.baseEventSequence >= (previous?.baseEventSequence ?? -1);
		const workflowFresh = snapshot.workflowEventSequence >= (previous?.workflowEventSequence ?? -1);

		if (previous && !baseFresh && !workflowFresh) {
			return undefined;
		}

		let merged = snapshot;

		if (previous && !baseFresh) {
			merged = {
				...merged,
				base: previous.base,
				baseEventSequence: previous.baseEventSequence,
			};
		}

		if (previous && !workflowFresh) {
			merged = {
				...merged,
				workflow: previous.workflow,
				selection: previous.selection,
				closing: previous.closing,
				ready: previous.ready,
				foregroundExecutionID: previous.foregroundExecutionID,
				workflowEventSequence: previous.workflowEventSequence,
			};
		}

		return merged;
	}

	private emit(state: WorkflowSessionObserverState, observation: SessionWorkflowSnapshotObservation): void {
		for (const listener of state.listeners) {
			try {
				listener(observation);
			} catch (error) {
				console.error('WorkflowSession snapshot observer failed:', error);
			}
		}
	}
}
