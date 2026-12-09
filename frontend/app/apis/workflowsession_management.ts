// oxlint-disable typescript/parameter-properties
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
	ResolveWaitCommand,
	ResumeTurnCommand,
	RetryCallCommand,
	SetAutomationHoldCommand,
	SkipCallCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/spec/session_base';
import type { SessionID, TurnID } from '@/spec/session_base_core';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/spec/session_base_mcp';
import type { ExecuteDirectToolCommand, ResolveDirectToolWaitCommand } from '@/spec/session_base_tool';
import type {
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowSessionPage,
} from '@/spec/session_store';
import type {
	UIWorkflowExecutionObservation,
	UIWorkflowSessionSnapshotObservation,
	UIWorkflowSessionTurnObservation,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowAcceptTriggerEventCommand,
	WorkflowCancelExecutionCommand,
	WorkflowCommandReceipt,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowPauseExecutionCommand,
	WorkflowPreparationRequest,
	WorkflowPublishConversationCommand,
	WorkflowResolveWaitCommand,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSessionDeleteCommand,
	WorkflowSessionEvent,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSignalExecutionCommand,
	WorkflowSubmissionCommand,
} from '@/spec/session_workflow';
import type {
	WorkflowCatalogOption,
	WorkflowEntryDescription,
	WorkflowEntryDescriptionRequest,
	WorkflowPreparationSummary,
	WorkflowSelectionRequest,
} from '@/spec/workflow';
import { SessionRuntimeEventKind } from '@/spec/session_base';
import {
	UIWorkflowExecutionObservationKind,
	UIWorkflowSessionSnapshotObservationKind,
	UIWorkflowSessionTurnObservationKind,
	WorkflowSessionEventOwner,
} from '@/spec/session_workflow';

import type { IWorkflowSessionTransportAPI } from '@/apis/interface';

type WorkflowSessionSnapshotObserver = (observation: UIWorkflowSessionSnapshotObservation) => void;

type WorkflowExecutionObserver = (observation: UIWorkflowExecutionObservation) => void;

type WorkflowTurnObserver = (observation: UIWorkflowSessionTurnObservation) => void;

interface WorkflowSessionObserverState {
	sessionID: SessionID;
	listeners: Set<WorkflowSessionSnapshotObserver>;

	lastBaseEventSequence: number;
	lastWorkflowEventSequence: number;
	lastBaseSnapshotSequence: number;
	lastWorkflowSnapshotSequence: number;
	lastSnapshot?: UnifiedSessionSnapshot;

	pendingEvent?: WorkflowSessionEvent;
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

	subscribeRuntimeEvents(listener: (event: WorkflowSessionEvent) => void): () => void {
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
	observeTurn(sessionID: SessionID, turnID: TurnID, listener: WorkflowTurnObserver): () => void {
		return this.observeSession(sessionID, observation => {
			switch (observation.kind) {
				case UIWorkflowSessionSnapshotObservationKind.Snapshot: {
					if (!observation.snapshot) {
						listener({
							kind: UIWorkflowSessionTurnObservationKind.Unavailable,
							sessionID,
							turnID,
							event: observation.event,
						});
						return;
					}

					const turn = observation.snapshot.base.turns.find(candidate => candidate.id === turnID);
					if (!turn) {
						listener({
							kind: UIWorkflowSessionTurnObservationKind.Unavailable,
							sessionID,
							turnID,
							event: observation.event,
						});
						return;
					}

					const turnSnapshot: UnifiedTurnSnapshot = {
						base: {
							sessionID,
							sessionRevision: observation.snapshot.base.session.revision,
							turn,
						},
					};

					listener({
						kind: UIWorkflowSessionTurnObservationKind.Snapshot,
						event: observation.event,
						snapshot: turnSnapshot,
					});
					return;
				}

				case UIWorkflowSessionSnapshotObservationKind.Deleted:
					listener({
						kind: UIWorkflowSessionTurnObservationKind.Deleted,
						sessionID,
						turnID,
						event: observation.event,
					});
					return;

				case UIWorkflowSessionSnapshotObservationKind.Unavailable:
					listener({
						kind: UIWorkflowSessionTurnObservationKind.Unavailable,
						sessionID,
						turnID,
						event: observation.event,
					});
					return;

				case UIWorkflowSessionSnapshotObservationKind.Error:
					listener({
						kind: UIWorkflowSessionTurnObservationKind.Error,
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
			if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Snapshot) {
				const execution = observation.snapshot?.workflow.executions.find(candidate => candidate.id === executionID);

				if (!execution) {
					listener({
						kind: UIWorkflowExecutionObservationKind.Unavailable,
						sessionID,
						executionID,
						event: observation.event,
					} satisfies UIWorkflowExecutionObservation);
					return;
				}

				listener({
					kind: UIWorkflowExecutionObservationKind.Snapshot,
					snapshot: execution,
					event: observation.event,
				} satisfies UIWorkflowExecutionObservation);
				return;
			}

			if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Error) {
				listener({
					kind: UIWorkflowExecutionObservationKind.Error,
					sessionID,
					executionID,
					event: observation.event,
					error: observation.error,
				} satisfies UIWorkflowExecutionObservation);
				return;
			}

			listener({
				kind: UIWorkflowExecutionObservationKind.Unavailable,
				sessionID,
				executionID,
				event: observation.event,
			} satisfies UIWorkflowExecutionObservation);
		});
	}

	dispose(): void {
		const unsubscribe = this.runtimeEventUnsubscribe;
		this.runtimeEventUnsubscribe = undefined;
		this.sessionObservers.clear();
		unsubscribe?.();
	}

	createSession(command: WorkflowSessionCreateCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.createSession(command);
	}

	listWorkflowOptions(): Promise<WorkflowCatalogOption[]> {
		return this.api.listWorkflowOptions();
	}

	getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest = {}): Promise<WorkflowEntryDescription> {
		return this.api.getWorkflowEntryDescription(request);
	}

	prepareWorkflowSubmission(request: WorkflowPreparationRequest): Promise<WorkflowPreparationSummary> {
		return this.api.prepareWorkflowSubmission(request);
	}

	submit(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.submit(command);
	}

	selectWorkflow(
		meta: WorkflowSessionCommandMeta,
		sessionID: SessionID,
		selection: WorkflowSelectionRequest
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

	deleteSession(command: WorkflowSessionDeleteCommand): Promise<WorkflowSessionCommandReceipt> {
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

	resolveWorkflowWait(command: WorkflowResolveWaitCommand): Promise<WorkflowSessionCommandReceipt> {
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

	publishConversation(command: WorkflowPublishConversationCommand): Promise<WorkflowCommandReceipt> {
		return this.api.publishConversation(command);
	}

	executeDirectTool(command: ExecuteDirectToolCommand) {
		return this.api.executeDirectTool(command);
	}

	resolveDirectToolWait(command: ResolveDirectToolWaitCommand) {
		return this.api.resolveDirectToolWait(command);
	}

	prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult> {
		return this.api.prepareUserMessageSkillTemplate(command);
	}

	previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult> {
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

	getConversation(sessionID: SessionID): Promise<ConversationProjection> {
		return this.api.getConversation(sessionID);
	}

	getSessionSnapshot(sessionID: SessionID): Promise<UnifiedSessionSnapshot> {
		return this.api.getSessionSnapshot(sessionID);
	}

	async getTurnSnapshot(turnID: TurnID): Promise<UnifiedTurnSnapshot> {
		return this.api.getTurnSnapshot(turnID);
	}

	readExecution(sessionID: SessionID, executionID: WorkflowExecutionID): Promise<WorkflowExecution> {
		return this.api.readWorkflowExecution(sessionID, executionID);
	}

	async listSessions(request: ListWorkflowSessionsRequest = {}): Promise<WorkflowSessionPage> {
		return this.api.listWorkflowSessions(request);
	}

	async searchSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage> {
		return this.api.searchWorkflowSessions(request);
	}

	exportSemanticSession(sessionID: SessionID): Promise<SemanticSessionExport> {
		return this.api.exportSemanticSession(sessionID);
	}

	private ensureRuntimeEventSubscription(): void {
		if (this.runtimeEventUnsubscribe || this.sessionObservers.size === 0) {
			return;
		}

		this.runtimeEventUnsubscribe = this.api.subscribeRuntimeEvents(event => {
			this.handleRuntimeEvent(event as unknown as WorkflowSessionEvent);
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

	private handleRuntimeEvent(event: WorkflowSessionEvent): void {
		const state = this.sessionObservers.get(event.sessionID);

		if (!state) {
			return;
		}

		if (event.owner === WorkflowSessionEventOwner.Base && event.base?.kind === SessionRuntimeEventKind.SessionDeleted) {
			this.emit(state, {
				kind: UIWorkflowSessionSnapshotObservationKind.Deleted,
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

	private eventAdvancesOwner(state: WorkflowSessionObserverState, event: WorkflowSessionEvent): boolean {
		switch (event.owner) {
			case WorkflowSessionEventOwner.Base: {
				const sequence = event.base?.sequence;
				if (sequence === undefined || sequence <= state.lastBaseEventSequence) {
					return false;
				}
				state.lastBaseEventSequence = sequence;
				return true;
			}

			case WorkflowSessionEventOwner.Workflow: {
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

	private requestSnapshot(state: WorkflowSessionObserverState, event?: WorkflowSessionEvent): void {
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
						kind: UIWorkflowSessionSnapshotObservationKind.Snapshot,
						snapshot: merged,
						event,
					});
				} catch (error) {
					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					this.emit(state, {
						kind: UIWorkflowSessionSnapshotObservationKind.Error,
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
		snapshot: UnifiedSessionSnapshot
	): UnifiedSessionSnapshot | undefined {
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

	private emit(state: WorkflowSessionObserverState, observation: UIWorkflowSessionSnapshotObservation): void {
		for (const listener of state.listeners) {
			try {
				listener(observation);
			} catch (error) {
				console.error('WorkflowSession snapshot observer failed:', error);
			}
		}
	}
}
