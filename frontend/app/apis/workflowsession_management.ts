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
} from '@/spec/session';
import type { SessionID } from '@/spec/session_base';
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
	SessionStoreSessionPage,
} from '@/spec/session_store';
import type {
	WorkflowAcceptTriggerEventCommand,
	WorkflowCancelExecutionCommand,
	WorkflowCreateSessionCommand,
	WorkflowExecuteDirectToolCommand,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowExecutionObservation,
	WorkflowPauseExecutionCommand,
	WorkflowPublishConversationCommand,
	WorkflowResolveDirectToolWaitCommand,
	WorkflowResolveWorkflowWaitCommand,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSessionRuntimeEvent,
	WorkflowSessionSelectionRequest,
	WorkflowSessionSemanticExport,
	WorkflowSessionSnapshot,
	WorkflowSessionSnapshotObservation,
	WorkflowSessionSubmitCommand,
	WorkflowSessionTurnObservation,
	WorkflowSessionTurnSnapshot,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSignalExecutionCommand,
} from '@/spec/workflowsession';
import type {
	WorkflowSessionCatalogOption,
	WorkflowSessionEntryDescription,
	WorkflowSessionEntryDescriptionRequest,
	WorkflowSessionPreparationRequest,
	WorkflowSessionPreparationSummary,
} from '@/spec/workflowsession_catalog';
import {
	WorkflowExecutionObservationKind as WorkflowExecutionObservationKindValue,
	WorkflowSessionEventOwner,
	WorkflowSessionRuntimeEventKind,
	WorkflowSessionSnapshotObservationKind,
	WorkflowSessionTurnObservationKind,
} from '@/spec/workflowsession';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';

type WorkflowSessionSnapshotObserver = (observation: WorkflowSessionSnapshotObservation) => void;

type WorkflowExecutionObserver = (observation: WorkflowExecutionObservation) => void;

type WorkflowSessionTurnObserver = (observation: WorkflowSessionTurnObservation) => void;

interface WorkflowSessionObserverState {
	sessionID: SessionID;
	listeners: Set<WorkflowSessionSnapshotObserver>;

	lastBaseEventSequence: number;
	lastWorkflowEventSequence: number;
	lastBaseSnapshotSequence: number;
	lastWorkflowSnapshotSequence: number;
	lastSnapshot?: WorkflowSessionSnapshot;

	pendingEvent?: WorkflowSessionRuntimeEvent;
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

	subscribeRuntimeEvents(listener: (event: WorkflowSessionRuntimeEvent) => void): () => void {
		return this.api.subscribeRuntimeEvents(event => {
			listener(event as unknown as WorkflowSessionRuntimeEvent);
		});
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
	observeTurn(sessionID: SessionID, turnID: string, listener: WorkflowSessionTurnObserver): () => void {
		return this.observeSession(sessionID, observation => {
			switch (observation.kind) {
				case WorkflowSessionSnapshotObservationKind.Snapshot: {
					if (!observation.snapshot) {
						listener({
							kind: WorkflowSessionTurnObservationKind.Unavailable,
							sessionID,
							turnID,
							event: observation.event,
						});
						return;
					}

					const turn = observation.snapshot.base.turns.find(candidate => candidate.id === turnID);
					if (!turn) {
						listener({
							kind: WorkflowSessionTurnObservationKind.Unavailable,
							sessionID,
							turnID,
							event: observation.event,
						});
						return;
					}

					const turnSnapshot: WorkflowSessionTurnSnapshot = {
						sessionID,
						baseRevision: observation.snapshot.base.session.revision,
						workflowRevision: observation.snapshot.workflow.sessionRevision,
						turn,
					};

					listener({
						kind: WorkflowSessionTurnObservationKind.Snapshot,
						event: observation.event,
						snapshot: turnSnapshot,
					});
					return;
				}

				case WorkflowSessionSnapshotObservationKind.Deleted:
					listener({
						kind: WorkflowSessionTurnObservationKind.Deleted,
						sessionID,
						turnID,
						event: observation.event,
					});
					return;

				case WorkflowSessionSnapshotObservationKind.Unavailable:
					listener({
						kind: WorkflowSessionTurnObservationKind.Unavailable,
						sessionID,
						turnID,
						event: observation.event,
					});
					return;

				case WorkflowSessionSnapshotObservationKind.Error:
					listener({
						kind: WorkflowSessionTurnObservationKind.Error,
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
			if (observation.kind === WorkflowSessionSnapshotObservationKind.Snapshot) {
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

			if (observation.kind === WorkflowSessionSnapshotObservationKind.Error) {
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

	createSession(command: WorkflowCreateSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.createSession(command);
	}

	listWorkflowOptions(): Promise<WorkflowSessionCatalogOption[]> {
		return this.api.listWorkflowOptions();
	}

	getWorkflowEntryDescription(
		request: WorkflowSessionEntryDescriptionRequest = {}
	): Promise<WorkflowSessionEntryDescription> {
		return this.api.getWorkflowEntryDescription(request);
	}

	prepareWorkflowSubmission(request: WorkflowSessionPreparationRequest): Promise<WorkflowSessionPreparationSummary> {
		return this.api.prepareWorkflowSubmission(request);
	}

	submit(command: WorkflowSessionSubmitCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.submit(command);
	}

	selectWorkflow(
		meta: WorkflowSessionCommandMeta,
		sessionID: SessionID,
		selection: WorkflowSessionSelectionRequest
	): Promise<WorkflowSessionCommandReceipt> {
		return this.api.selectWorkflow(meta, sessionID, selection);
	}

	updateContinuationInput(command: UpdateContinuationInputCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.updateContinuationInput(command);
	}

	continueTurn(command: ContinueTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.continueTurn(command);
	}

	executeCalls(command: ExecuteCallsCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.executeCalls(command);
	}

	retryCall(command: RetryCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.retryCall(command);
	}

	skipCall(command: SkipCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.skipCall(command);
	}

	completeCallAsError(command: CompleteCallAsErrorCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.completeCallAsError(command);
	}

	resolveTurnWait(command: ResolveWaitCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.resolveTurnWait(command);
	}

	setAutomationHold(command: SetAutomationHoldCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.setAutomationHold(command);
	}

	pauseTurn(command: PauseTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.pauseTurn(command);
	}

	resumeTurn(command: ResumeTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.resumeTurn(command);
	}

	cancelTurn(command: CancelTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.cancelTurn(command);
	}

	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.updateSessionConfiguration(command);
	}

	renameSession(command: RenameSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.renameSession(command);
	}

	deleteSession(command: DeleteSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.deleteSession(command);
	}

	pauseExecution(command: WorkflowPauseExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.pauseExecution(command);
	}

	resumeExecution(command: WorkflowResumeExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.resumeExecution(command);
	}

	cancelExecution(command: WorkflowCancelExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.cancelExecution(command);
	}

	executeWorkItems(command: WorkflowExecuteWorkItemsCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.executeWorkItems(command);
	}

	retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.retryWorkItem(command);
	}

	resolveWorkflowWait(command: WorkflowResolveWorkflowWaitCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.resolveWorkflowWait(command);
	}

	signalExecution(command: WorkflowSignalExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.signalExecution(command);
	}

	setTriggerRegistrationState(
		command: WorkflowSetTriggerRegistrationStateCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return this.api.setTriggerRegistrationState(command);
	}

	acceptTriggerEvent(command: WorkflowAcceptTriggerEventCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.acceptTriggerEvent(command);
	}

	publishConversation(command: WorkflowPublishConversationCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.publishConversation(command);
	}

	executeDirectTool(command: WorkflowExecuteDirectToolCommand) {
		return this.api.executeDirectTool(command);
	}

	resolveDirectToolWait(command: WorkflowResolveDirectToolWaitCommand) {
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

	openAppView(command: MCPAppOpenViewCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.openAppView(command);
	}

	executeAppTool(command: MCPAppExecuteToolCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.executeAppTool(command);
	}

	stageAppContext(command: MCPAppStageContextCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.stageAppContext(command);
	}

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return this.api.readAppResource(request);
	}

	getConversation(sessionID: SessionID): Promise<SessionStoreConversationProjection> {
		return this.api.getConversation(sessionID);
	}

	getSessionSnapshot(sessionID: SessionID): Promise<WorkflowSessionSnapshot> {
		return this.api.getSessionSnapshot(sessionID);
	}

	async getTurnSnapshot(turnID: string): Promise<WorkflowSessionTurnSnapshot> {
		const snapshot = await this.api.getTurnSnapshot(turnID);

		return {
			sessionID: snapshot.base.sessionID,
			baseRevision: snapshot.base.sessionRevision,
			turn: snapshot.base.turn,
			provenance: snapshot.workflow,
		};
	}

	readExecution(sessionID: SessionID, executionID: WorkflowExecutionID): Promise<WorkflowExecution> {
		return this.api.readWorkflowExecution(sessionID, executionID);
	}

	async listSessions(request: SessionStoreListSessionsRequest = {}): Promise<SessionStoreSessionPage> {
		const page = await this.api.listWorkflowSessions(request);

		return {
			items: page.items.map(item => ({
				id: item.id,
				revision: item.revision,
				title: item.title,
				createdAt: item.createdAt,
				updatedAt: item.updatedAt,
				turnCount: item.turnCount ?? 0,
				activeTurns: item.activeTurnIDs,
				workflowRevision: item.workflowRevision,
				// workflowDisplayName: item.workflowDisplayName,
				executionCount: item.executionCount,
				activeExecutionIDs: item.activeExecutionIDs,
				// pendingActionCount: item.pendingActionCount,
			})),
			nextPageToken: page.nextPageToken,
		};
	}

	async searchSessions(request: SessionStoreSearchSessionsRequest): Promise<SessionStoreSessionPage> {
		const page = await this.api.searchWorkflowSessions(request);

		return {
			items: page.items.map(item => ({
				id: item.id,
				revision: item.revision,
				title: item.title,
				createdAt: item.createdAt,
				updatedAt: item.updatedAt,
				turnCount: item.turnCount ?? 0,
				activeTurns: item.activeTurnIDs,
				workflowRevision: item.workflowRevision,
				// workflowDisplayName: item.workflowDisplayName,
				executionCount: item.executionCount,
				activeExecutionIDs: item.activeExecutionIDs,
				// pendingActionCount: item.pendingActionCount,
			})),
			nextPageToken: page.nextPageToken,
		};
	}

	exportSemanticSession(sessionID: SessionID): Promise<WorkflowSessionSemanticExport> {
		return this.api.exportSemanticSession(sessionID);
	}

	private ensureRuntimeEventSubscription(): void {
		if (this.runtimeEventUnsubscribe || this.sessionObservers.size === 0) {
			return;
		}

		this.runtimeEventUnsubscribe = this.api.subscribeRuntimeEvents(event => {
			this.handleRuntimeEvent(event as unknown as WorkflowSessionRuntimeEvent);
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

	private handleRuntimeEvent(event: WorkflowSessionRuntimeEvent): void {
		const state = this.sessionObservers.get(event.sessionID);

		if (!state) {
			return;
		}

		if (event.kind === WorkflowSessionRuntimeEventKind.SessionDeleted) {
			this.emit(state, {
				kind: WorkflowSessionSnapshotObservationKind.Deleted,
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

	private eventAdvancesOwner(state: WorkflowSessionObserverState, event: WorkflowSessionRuntimeEvent): boolean {
		switch (event.owner) {
			case WorkflowSessionEventOwner.Base:
				if (event.sequence <= state.lastBaseEventSequence) {
					return false;
				}
				state.lastBaseEventSequence = event.sequence;
				return true;

			case WorkflowSessionEventOwner.Workflow:
				if (event.sequence <= state.lastWorkflowEventSequence) {
					return false;
				}
				state.lastWorkflowEventSequence = event.sequence;
				return true;

			default: {
				const unreachableOwner = event.owner;
				// oxlint-disable-next-line typescript/restrict-template-expressions
				throw new Error(`Unsupported WorkflowSession event owner: ${unreachableOwner}`);
			}
		}
	}

	private requestSnapshot(state: WorkflowSessionObserverState, event?: WorkflowSessionRuntimeEvent): void {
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
						kind: WorkflowSessionSnapshotObservationKind.Snapshot,
						snapshot: merged,
						event,
					});
				} catch (error) {
					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					this.emit(state, {
						kind: WorkflowSessionSnapshotObservationKind.Error,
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
		snapshot: WorkflowSessionSnapshot
	): WorkflowSessionSnapshot | undefined {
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

	private emit(state: WorkflowSessionObserverState, observation: WorkflowSessionSnapshotObservation): void {
		for (const listener of state.listeners) {
			try {
				listener(observation);
			} catch (error) {
				console.error('WorkflowSession snapshot observer failed:', error);
			}
		}
	}
}
