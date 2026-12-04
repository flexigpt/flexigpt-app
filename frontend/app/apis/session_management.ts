// oxlint-disable typescript/parameter-properties
import type {
	CancelTurnCommand,
	CompleteCallAsErrorCommand,
	ContinueTurnCommand,
	CreateSessionCommand,
	DeleteSessionCommand,
	EditAndResendCommand,
	ExecuteCallsCommand,
	PauseTurnCommand,
	RenameSessionCommand,
	ResolveWaitCommand,
	ResumeTurnCommand,
	RetryCallCommand,
	SessionInstructionSkillPreviewRequest,
	SessionInstructionSkillPreviewResult,
	SessionSnapshot,
	SessionSnapshotObservation,
	SessionSnapshotObserver,
	SessionTurnObservation,
	SessionTurnObserver,
	SessionTurnSnapshot,
	SessionUserMessageSkillTemplateCommand,
	SessionUserMessageSkillTemplateResult,
	SetAutomationHoldCommand,
	SkipCallCommand,
	StartTurnCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
} from '@/spec/session';
import type { SessionCommandReceipt, SessionID, SessionRuntimeEvent, TurnID } from '@/spec/session_base';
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
	SessionStoreListTurnsRequest,
	SessionStoreSearchSessionsRequest,
	SessionStoreSessionPage,
	SessionStoreTurnListItem,
} from '@/spec/sessionstore';
import { SessionSnapshotObservationKind, SessionTurnObservationKind } from '@/spec/session';
import { SessionRuntimeEventKind } from '@/spec/session_base';

import type { ISessionManagementAPI, ISessionRuntimeAPI, ISessionStoreAPI } from '@/apis/interface';

interface SessionObserverState {
	sessionID: SessionID;
	listeners: Set<SessionSnapshotObserver>;
	lastEventSequence: number;
	lastSnapshotSequence: number;
	pendingEvent?: SessionRuntimeEvent;
	refreshQueued: boolean;
	refreshRequested: boolean;
	refreshRunning: boolean;
}

/**
 * Application-facing BaseSession and Turn façade.
 *
 * This is intentionally the only frontend-facing entry point for BaseSession.
 * Wails transport implementations remain private to
 * `baseapi.ts`; chat migration can consume this façade without importing a
 * Wails binding or a domain-specific execution API.
 *
 * Runtime events are notifications only. `observeSession` and `observeTurn`
 * always re-read authoritative runtime snapshots and never interpret
 * RuntimeEvent.Data as state.
 */
export class SessionManagementAPI implements ISessionManagementAPI {
	private readonly sessionObservers = new Map<SessionID, SessionObserverState>();
	private runtimeEventUnsubscribe: (() => void) | undefined;

	constructor(
		private readonly runtime: ISessionRuntimeAPI,
		private readonly store: ISessionStoreAPI
	) {}

	previewInstructionSkill(
		command: SessionInstructionSkillPreviewRequest
	): Promise<SessionInstructionSkillPreviewResult> {
		return this.runtime.previewInstructionSkill(command);
	}

	subscribeRuntimeEvents(listener: (event: SessionRuntimeEvent) => void): () => void {
		return this.runtime.subscribeRuntimeEvents(listener);
	}

	observeSession(sessionID: SessionID, listener: SessionSnapshotObserver): () => void {
		if (!sessionID.trim()) {
			throw new Error('Session ID is required.');
		}

		let state = this.sessionObservers.get(sessionID);

		if (!state) {
			state = {
				sessionID,
				listeners: new Set<SessionSnapshotObserver>(),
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

	observeTurn(sessionID: SessionID, turnID: TurnID, listener: SessionTurnObserver): () => void {
		if (!turnID.trim()) {
			throw new Error('Turn ID is required.');
		}

		return this.observeSession(sessionID, observation => {
			switch (observation.kind) {
				case SessionSnapshotObservationKind.Snapshot: {
					if (!observation.snapshot) {
						return;
					}

					const turn = observation.snapshot.turns.find(candidate => candidate.id === turnID);

					if (!turn) {
						const unavailable: SessionTurnObservation = {
							kind: SessionTurnObservationKind.Unavailable,
							sessionID,
							turnID,
							event: observation.event,
						};
						listener(unavailable);
						return;
					}

					const snapshot: SessionTurnObservation = {
						kind: SessionTurnObservationKind.Snapshot,
						event: observation.event,
						snapshot: {
							sessionID,
							sessionRevision: observation.snapshot.session.revision,
							turn,
						},
					};
					listener(snapshot);
					return;
				}

				case SessionSnapshotObservationKind.Deleted: {
					const deleted: SessionTurnObservation = {
						kind: SessionTurnObservationKind.Deleted,
						sessionID,
						turnID,
						event: observation.event,
					};
					listener(deleted);
					return;
				}

				case SessionSnapshotObservationKind.Error: {
					const failure: SessionTurnObservation = {
						kind: SessionTurnObservationKind.Error,
						sessionID,
						turnID,
						event: observation.event,
						error: observation.error,
					};
					listener(failure);
				}
			}
		});
	}

	dispose(): void {
		const unsubscribe = this.runtimeEventUnsubscribe;
		this.runtimeEventUnsubscribe = undefined;
		this.sessionObservers.clear();

		unsubscribe?.();
	}

	prepareUserMessageSkillTemplate(
		command: SessionUserMessageSkillTemplateCommand
	): Promise<SessionUserMessageSkillTemplateResult> {
		return this.runtime.prepareUserMessageSkillTemplate(command);
	}

	openAppView(command: MCPAppOpenViewCommand): Promise<SessionCommandReceipt> {
		return this.runtime.openAppView(command);
	}

	executeAppTool(command: MCPAppExecuteToolCommand): Promise<SessionCommandReceipt> {
		return this.runtime.executeAppTool(command);
	}

	stageAppContext(command: MCPAppStageContextCommand): Promise<SessionCommandReceipt> {
		return this.runtime.stageAppContext(command);
	}

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return this.runtime.readAppResource(request);
	}

	createSession(command: CreateSessionCommand): Promise<SessionCommandReceipt> {
		return this.runtime.createSession(command);
	}

	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<SessionCommandReceipt> {
		return this.runtime.updateSessionConfiguration(command);
	}

	renameSession(command: RenameSessionCommand): Promise<SessionCommandReceipt> {
		return this.runtime.renameSession(command);
	}

	deleteSession(command: DeleteSessionCommand): Promise<SessionCommandReceipt> {
		return this.runtime.deleteSession(command);
	}

	startTurn(command: StartTurnCommand): Promise<SessionCommandReceipt> {
		return this.runtime.startTurn(command);
	}

	updateContinuationInput(command: UpdateContinuationInputCommand): Promise<SessionCommandReceipt> {
		return this.runtime.updateContinuationInput(command);
	}

	continueTurn(command: ContinueTurnCommand): Promise<SessionCommandReceipt> {
		return this.runtime.continueTurn(command);
	}

	executeCalls(command: ExecuteCallsCommand): Promise<SessionCommandReceipt> {
		return this.runtime.executeCalls(command);
	}

	retryCall(command: RetryCallCommand): Promise<SessionCommandReceipt> {
		return this.runtime.retryCall(command);
	}

	skipCall(command: SkipCallCommand): Promise<SessionCommandReceipt> {
		return this.runtime.skipCall(command);
	}

	completeCallAsError(command: CompleteCallAsErrorCommand): Promise<SessionCommandReceipt> {
		return this.runtime.completeCallAsError(command);
	}

	resolveWait(command: ResolveWaitCommand): Promise<SessionCommandReceipt> {
		return this.runtime.resolveWait(command);
	}

	setAutomationHold(command: SetAutomationHoldCommand): Promise<SessionCommandReceipt> {
		return this.runtime.setAutomationHold(command);
	}

	pauseTurn(command: PauseTurnCommand): Promise<SessionCommandReceipt> {
		return this.runtime.pauseTurn(command);
	}

	resumeTurn(command: ResumeTurnCommand): Promise<SessionCommandReceipt> {
		return this.runtime.resumeTurn(command);
	}

	cancelTurn(command: CancelTurnCommand): Promise<SessionCommandReceipt> {
		return this.runtime.cancelTurn(command);
	}

	editAndResend(command: EditAndResendCommand): Promise<SessionCommandReceipt> {
		return this.runtime.editAndResend(command);
	}

	getSessionSnapshot(sessionID: SessionID): Promise<SessionSnapshot> {
		return this.runtime.getSessionSnapshot(sessionID);
	}

	getTurnSnapshot(turnID: TurnID): Promise<SessionTurnSnapshot> {
		return this.runtime.getTurnSnapshot(turnID);
	}

	listLiveSessions() {
		return this.runtime.listLiveSessions();
	}

	readSession(sessionID: SessionID) {
		return this.store.readSession(sessionID);
	}

	readConversation(sessionID: SessionID): Promise<SessionStoreConversationProjection> {
		return this.store.readConversation(sessionID);
	}

	readTurn(sessionID: SessionID, turnID: TurnID): Promise<SessionTurnSnapshot> {
		return this.store.readTurn(sessionID, turnID);
	}

	listSessions(request: SessionStoreListSessionsRequest = {}): Promise<SessionStoreSessionPage> {
		return this.store.listSessions(request);
	}

	searchSessions(request: SessionStoreSearchSessionsRequest): Promise<SessionStoreSessionPage> {
		return this.store.searchSessions(request);
	}

	listTurns(request: SessionStoreListTurnsRequest): Promise<SessionStoreTurnListItem[]> {
		return this.store.listTurns(request);
	}

	exportSession(sessionID: SessionID) {
		return this.store.exportSession(sessionID);
	}

	private ensureRuntimeEventSubscription(): void {
		if (this.runtimeEventUnsubscribe || this.sessionObservers.size === 0) {
			return;
		}

		this.runtimeEventUnsubscribe = this.runtime.subscribeRuntimeEvents(event => {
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

	private handleRuntimeEvent(event: SessionRuntimeEvent): void {
		const state = this.sessionObservers.get(event.sessionID);

		if (!state) {
			return;
		}

		if (event.kind === SessionRuntimeEventKind.SessionDeleted) {
			state.lastEventSequence = Math.max(state.lastEventSequence, event.sequence);
			this.emitSessionObservation(state, {
				kind: SessionSnapshotObservationKind.Deleted,
				event,
			});
			this.sessionObservers.delete(event.sessionID);
			this.stopRuntimeEventSubscriptionWhenUnused();
			return;
		}

		if (event.sequence <= state.lastEventSequence) {
			return;
		}

		state.lastEventSequence = event.sequence;
		this.requestSnapshot(state, event);
	}

	private requestSnapshot(state: SessionObserverState, event?: SessionRuntimeEvent): void {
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

		void Promise.resolve().then(() => {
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
					const snapshot = await this.runtime.getSessionSnapshot(state.sessionID);

					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					if (snapshot.sequence < state.lastSnapshotSequence) {
						continue;
					}

					state.lastEventSequence = Math.max(state.lastEventSequence, snapshot.sequence);
					state.lastSnapshotSequence = snapshot.sequence;
					this.emitSessionObservation(state, {
						kind: SessionSnapshotObservationKind.Snapshot,
						snapshot,
						event,
					});
				} catch (error) {
					if (this.sessionObservers.get(state.sessionID) !== state) {
						return;
					}

					this.emitSessionObservation(state, {
						kind: SessionSnapshotObservationKind.Error,
						error,
						event,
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

	private emitSessionObservation(state: SessionObserverState, observation: SessionSnapshotObservation): void {
		for (const listener of state.listeners) {
			try {
				listener(observation);
			} catch (error) {
				console.error('Session snapshot observer failed:', error);
			}
		}
	}
}
