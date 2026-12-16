import { mapWithConcurrency } from '@/lib/async_utils';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import type { IAgentManagementAPI } from '@/appsdk/agents/agent_management_interface';
import type { IMCPManagementAPI } from '@/appsdk/mcps/mcp_management_interface';
import type { IModelManagementAPI } from '@/appsdk/models/model_management_interface';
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
} from '@/appsdk/sessions/base';
import type { SessionArtifactSelection, SessionID, TurnID } from '@/appsdk/sessions/base_core';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
} from '@/appsdk/sessions/base_mcp';
import type { ExecuteDirectToolCommand, ResolveDirectToolWaitCommand } from '@/appsdk/sessions/base_tool';
import type { IWorkflowSessionTransportAPI } from '@/appsdk/sessions/old_session_app_interface';
import type {
	ListWorkflowExecutionsRequest,
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowExecutionListItem,
	WorkflowSessionPage,
} from '@/appsdk/sessions/store';
import type {
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowAcceptTriggerEventCommand,
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowCancelExecutionCommand,
	WorkflowEntryDescription,
	WorkflowEntryDescriptionRequest,
	WorkflowExecuteWorkItemsCommand,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowPauseExecutionCommand,
	WorkflowPreparationRequest,
	WorkflowPreparationSummary,
	WorkflowProjection,
	WorkflowPublishExecutionResultCommand,
	WorkflowRemoveTriggerRegistrationCommand,
	WorkflowResolveWaitCommand,
	WorkflowResumeExecutionCommand,
	WorkflowRetryWorkItemCommand,
	WorkflowSession,
	WorkflowSessionCommandMeta,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSessionDeleteCommand,
	WorkflowSessionEvent,
	WorkflowSetTriggerRegistrationStateCommand,
	WorkflowSetWorkflowDestinationPreferencesCommand,
	WorkflowSignalExecutionCommand,
	WorkflowSubmissionCommand,
	WorkflowTriggerID,
	WorkflowTriggerRegistrationCommand,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/workflow';
import type {
	WorkflowBindingOption,
	WorkflowBindingOptionRequest,
	WorkflowCatalogOption,
	WorkflowDestinationOptionRequest,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationTargetChoice,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/workflow_base';
import type { IToolManagementAPI } from '@/appsdk/tools/tool_management_interface';
import type {
	UIWorkflowExecutionObservation,
	UIWorkflowSessionSnapshotObservation,
	UIWorkflowSessionTurnObservation,
} from '@/appsdk/uispec/ui_workflow';
import { SessionRuntimeEventKind } from '@/appsdk/sessions/base';
import { UnifiedSessionReadState, WorkflowSessionEventOwner } from '@/appsdk/sessions/workflow';
import {
	UIWorkflowExecutionObservationKind,
	UIWorkflowSessionSnapshotObservationKind,
	UIWorkflowSessionTurnObservationKind,
} from '@/appsdk/uispec/ui_workflow';

type WorkflowSessionSnapshotObserver = (observation: UIWorkflowSessionSnapshotObservation) => void;

type WorkflowExecutionObserver = (observation: UIWorkflowExecutionObservation) => void;

type WorkflowTurnObserver = (observation: UIWorkflowSessionTurnObservation) => void;

const STREAMING_SNAPSHOT_MIN_INTERVAL_MS = 50;

interface WorkflowSessionObserverState {
	sessionID: SessionID;
	listeners: Set<WorkflowSessionSnapshotObserver>;

	pendingEvent?: WorkflowSessionEvent;
	refreshQueued: boolean;
	refreshRequested: boolean;
	refreshRunning: boolean;
	refreshAnimationFrame?: number;
	refreshTimer?: number;
	refreshDeferredForStreaming: boolean;
	lastSnapshot?: UnifiedSessionSnapshot;
}

function versionVectorRegresses(candidate: number[], current: number[]): boolean {
	return candidate.some((value, index) => value < current[index]);
}

function sessionSnapshotRegresses(candidate: UnifiedSessionSnapshot, current: UnifiedSessionSnapshot): boolean {
	return versionVectorRegresses(
		[
			candidate.base.session.revision,
			candidate.workflow.workflowRevision,
			candidate.baseEventSequence,
			candidate.workflowEventSequence,
		],
		[
			current.base.session.revision,
			current.workflow.workflowRevision,
			current.baseEventSequence,
			current.workflowEventSequence,
		]
	);
}

function turnSnapshotRegresses(candidate: UnifiedTurnSnapshot, current: UnifiedTurnSnapshot): boolean {
	return versionVectorRegresses(
		[candidate.base.sessionRevision, candidate.base.turn.revision],
		[current.base.sessionRevision, current.base.turn.revision]
	);
}

function unreadableSessionMessage(result: UnifiedSessionReadResult): string {
	if (result.message?.trim()) {
		return result.message;
	}

	switch (result.state) {
		case UnifiedSessionReadState.Initializing:
			return 'This conversation is still being initialized.';
		case UnifiedSessionReadState.Closing:
			return 'This conversation is closing.';
		case UnifiedSessionReadState.Deleted:
			return 'This conversation was deleted.';
		default:
			return 'This conversation is unavailable.';
	}
}

function isStreamingSnapshotEvent(event: WorkflowSessionEvent | undefined): boolean {
	return (
		event?.owner === WorkflowSessionEventOwner.Base && event.base?.kind === SessionRuntimeEventKind.ModelOutputAppended
	);
}

function hasReadableSessionSnapshot(snapshot: UnifiedSessionSnapshot | undefined): boolean {
	return Boolean(
		snapshot?.base?.session?.conversation &&
		Array.isArray(snapshot.base.session.conversation.messages) &&
		Array.isArray(snapshot.base.turns) &&
		Array.isArray(snapshot.workflow?.executions)
	);
}

function initializingReadResult(result: UnifiedSessionReadResult): UnifiedSessionReadResult {
	return {
		state: UnifiedSessionReadState.Initializing,
		message: result.message || 'Conversation is being initialized.',
	};
}

let activeCandidateRead: Promise<SessionArtifactSelection[]> | undefined;

/**
 * Application-facing WorkflowSession facade.
 *
 * This is the frontend boundary for durable Session work. It delegates all
 * Base-owned controls to the unified backend service and keeps graph controls
 * explicit.
 */
export class WorkflowSessionManagementAPI {
	private readonly sessionObservers = new Map<SessionID, WorkflowSessionObserverState>();
	private readonly runtimeEventListeners = new Set<(event: WorkflowSessionEvent) => void>();
	private readonly observedTurnReads = new Map<string, Promise<UnifiedTurnSnapshot>>();
	private readonly sessionReads = new Map<SessionID, Promise<UnifiedSessionReadResult>>();
	private readonly agents: IAgentManagementAPI;
	private readonly mcps: IMCPManagementAPI;
	private readonly models: IModelManagementAPI;
	private readonly tools: IToolManagementAPI;
	private runtimeEventUnsubscribe: (() => void) | undefined;
	private readonly api: IWorkflowSessionTransportAPI;

	constructor(
		api: IWorkflowSessionTransportAPI,
		agents: IAgentManagementAPI,
		mcps: IMCPManagementAPI,
		models: IModelManagementAPI,
		tools: IToolManagementAPI
	) {
		this.api = api;
		this.agents = agents;
		this.mcps = mcps;
		this.models = models;
		this.tools = tools;
	}

	/**
	 * Supplies catalog identities to WorkflowSession option endpoints.
	 *
	 * The frontend presents catalog entries only. WorkflowSession remains the
	 * authority for target family, compatibility, authorization, and availability.
	 */
	async listWorkflowTargetCandidates(): Promise<SessionArtifactSelection[]> {
		if (activeCandidateRead) {
			return activeCandidateRead;
		}

		const read = (async (): Promise<SessionArtifactSelection[]> => {
			const [agents, models, mcpServers, toolPlugins, workflows] = await Promise.all([
				this.agents.listAgentsForManagement(),
				this.models.listModels(),
				this.mcps.listMCPServersForManagement(),
				this.tools.listToolPlugins(),
				this.listWorkflowOptions(),
			]);

			const tools = await mapWithConcurrency(toolPlugins, 4, plugin => this.tools.listPluginTools(plugin.ref));
			const candidates = [
				...agents.map(agent => agent.ref),
				...models.map(model => model.ref),
				...mcpServers.map(server => server.ref),
				...tools.flat().map(tool => tool.ref),
				...workflows.map(workflow => workflow.workflow),
			];
			const unique = new Map<string, SessionArtifactSelection>();

			for (const candidate of candidates) {
				unique.set(JSON.stringify([candidate.rootID, candidate.artifactID]), {
					rootID: candidate.rootID,
					artifactID: candidate.artifactID,
				});
			}

			return [...unique.values()];
		})().finally(() => {
			if (activeCandidateRead === read) {
				activeCandidateRead = undefined;
			}
		});

		activeCandidateRead = read;
		return read;
	}

	subscribeRuntimeEvents(listener: (event: WorkflowSessionEvent) => void): () => void {
		this.runtimeEventListeners.add(listener);
		this.ensureRuntimeEventSubscription();

		let stopped = false;

		return () => {
			if (stopped) {
				return;
			}

			stopped = true;
			this.runtimeEventListeners.delete(listener);
			this.stopRuntimeEventSubscriptionWhenUnused();
		};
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
				refreshQueued: false,
				refreshRequested: false,
				refreshRunning: false,
				refreshDeferredForStreaming: false,
			};
			this.sessionObservers.set(sessionID, state);
		}

		state.listeners.add(listener);
		this.ensureRuntimeEventSubscription();
		this.requestSnapshot(state);
		chatTrace('management.observe-session.started', {
			sessionID,
			listenerCount: state.listeners.size,
		});

		let stopped = false;

		return () => {
			if (stopped) {
				return;
			}

			stopped = true;
			state?.listeners.delete(listener);

			if (state && state.listeners.size === 0 && this.sessionObservers.get(sessionID) === state) {
				this.cancelScheduledSnapshot(state);
				this.sessionObservers.delete(sessionID);
				this.stopRuntimeEventSubscriptionWhenUnused();
			}
		};
	}

	observeTurn(sessionID: SessionID, turnID: TurnID, listener: WorkflowTurnObserver): () => void {
		if (!sessionID.trim() || !turnID.trim()) {
			throw new Error('Conversation and response identities are required.');
		}

		let stopped = false;
		let queued = false;
		let running = false;
		let requested = false;
		let pendingEvent: WorkflowSessionEvent | undefined;
		let lastSnapshot: UnifiedTurnSnapshot | undefined;
		let unsubscribe: (() => void) | undefined;
		let animationFrame: number | undefined;

		const cancelQueuedFlush = () => {
			if (animationFrame !== undefined && typeof window !== 'undefined') {
				window.cancelAnimationFrame(animationFrame);
			}

			animationFrame = undefined;
			queued = false;
		};

		const stopSubscription = () => {
			const release = unsubscribe;
			unsubscribe = undefined;
			cancelQueuedFlush();
			release?.();
		};

		const emit = (observation: UIWorkflowSessionTurnObservation) => {
			if (stopped) {
				return;
			}
			try {
				listener(observation);
			} catch (error) {
				console.error('WorkflowSession Turn observer failed:', error);
			}
		};

		const flush = async (): Promise<void> => {
			queued = false;
			if (stopped || running) {
				return;
			}

			running = true;
			requested = false;
			const event = pendingEvent;
			pendingEvent = undefined;

			try {
				const snapshot = await this.getObservedTurnSnapshot(sessionID, turnID);
				if (stopped) {
					return;
				}
				if (lastSnapshot && turnSnapshotRegresses(snapshot, lastSnapshot)) {
					return;
				}

				lastSnapshot = snapshot;
				emit({
					kind: UIWorkflowSessionTurnObservationKind.Snapshot,
					sessionID,
					turnID,
					snapshot,
					event,
				});
			} catch (error) {
				emit({
					kind: UIWorkflowSessionTurnObservationKind.Error,
					sessionID,
					turnID,
					event,
					error,
				});
			} finally {
				running = false;
				if (!stopped && requested) {
					queueFlush();
				}
			}
		};

		const queueFlush = () => {
			if (stopped || queued || running) {
				return;
			}

			queued = true;
			const run = () => {
				animationFrame = undefined;
				if (!queued) {
					return;
				}

				void flush();
			};

			// Turn observation is runtime work. It must also run when the
			// webview is not producing animation frames.
			queueMicrotask(run);
		};

		const request = (event?: WorkflowSessionEvent) => {
			if (stopped) {
				return;
			}
			requested = true;
			if (event) {
				pendingEvent = event;
			}
			queueFlush();
		};

		unsubscribe = this.subscribeRuntimeEvents(event => {
			if (event.sessionID !== sessionID) {
				return;
			}

			if (
				event.owner === WorkflowSessionEventOwner.Base &&
				event.base?.kind === SessionRuntimeEventKind.SessionDeleted
			) {
				emit({
					kind: UIWorkflowSessionTurnObservationKind.Deleted,
					sessionID,
					turnID,
					event,
				});
				stopped = true;
				stopSubscription();
				return;
			}

			if (event.owner === WorkflowSessionEventOwner.Workflow) {
				const executionID = event.workflow?.executionID;

				// MCP App views inspect one Base Turn. Workflow events for
				// other concurrent Executions cannot change that Turn and must
				// not cause redundant Turn reads.
				if (executionID && lastSnapshot?.workflow?.some(provenance => provenance.executionID === executionID)) {
					request(event);
				}
				return;
			}

			const baseEvent = event.base;
			if (event.owner !== WorkflowSessionEventOwner.Base || baseEvent?.turnID !== turnID) {
				return;
			}

			// MCP App views need Turn state transitions and Tool results. They
			// do not render model text chunks, so avoid a full Turn read per token.
			if (baseEvent.kind === SessionRuntimeEventKind.ModelOutputAppended) {
				return;
			}
			request(event);
		});

		request();
		return () => {
			stopped = true;
			requested = false;
			stopSubscription();
		};
	}

	observeExecution(
		sessionID: SessionID,
		executionID: WorkflowExecutionID,
		listener: WorkflowExecutionObserver
	): () => void {
		return this.observeSession(sessionID, observation => {
			if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Snapshot) {
				const execution = observation.snapshot?.presentation.executions.find(
					candidate => candidate.executionID === executionID
				);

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
		for (const state of this.sessionObservers.values()) {
			this.cancelScheduledSnapshot(state);
		}

		const unsubscribe = this.runtimeEventUnsubscribe;
		this.runtimeEventUnsubscribe = undefined;
		this.sessionObservers.clear();
		this.runtimeEventListeners.clear();
		this.observedTurnReads.clear();
		this.sessionReads.clear();
		unsubscribe?.();
	}

	async refreshSession(sessionID: SessionID): Promise<UnifiedSessionSnapshot> {
		chatTrace('management.refresh.requested', { sessionID });
		const result = await this.getSessionReadResult(sessionID);
		const snapshot = result.snapshot;

		if (!snapshot) {
			throw new Error(unreadableSessionMessage(result));
		}

		const state = this.sessionObservers.get(sessionID);
		if (state && this.acceptSnapshot(state, snapshot)) {
			this.emit(state, {
				kind: UIWorkflowSessionSnapshotObservationKind.Snapshot,
				snapshot,
			});
		}

		chatTrace('management.refresh.received', {
			sessionID,
			baseRevision: snapshot.base.session.revision,
			workflowRevision: snapshot.workflow.workflowRevision,
			messageCount: snapshot.base.session.conversation.messages.length,
		});
		return state?.lastSnapshot ?? snapshot;
	}

	createSession(command: WorkflowSessionCreateCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.createSession(command);
	}

	listWorkflowOptions(): Promise<WorkflowCatalogOption[]> {
		return this.api.listWorkflowOptions();
	}

	listWorkflowBindingOptions(request: WorkflowBindingOptionRequest): Promise<WorkflowBindingOption[]> {
		return this.api.listWorkflowBindingOptions(request);
	}

	listWorkflowDestinationOptions(
		request: WorkflowDestinationOptionRequest
	): Promise<WorkflowDestinationTargetChoice[]> {
		return this.api.listWorkflowDestinationOptions(request);
	}

	getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest = {}): Promise<WorkflowEntryDescription> {
		return this.api.getWorkflowEntryDescription(request);
	}

	getSessionReadResult(sessionID: SessionID): Promise<UnifiedSessionReadResult> {
		const existing = this.sessionReads.get(sessionID);
		if (existing) {
			return existing;
		}

		const read = this.api
			.getSessionReadResult(sessionID)
			.then(result => {
				if (result.snapshot && !hasReadableSessionSnapshot(result.snapshot)) {
					return initializingReadResult(result);
				}

				const state = this.sessionObservers.get(sessionID);
				const current = state?.lastSnapshot;
				if (result.snapshot && current && sessionSnapshotRegresses(result.snapshot, current)) {
					return {
						...result,
						state: current.closing
							? UnifiedSessionReadState.Closing
							: current.ready
								? UnifiedSessionReadState.Available
								: UnifiedSessionReadState.Initializing,
						snapshot: current,
					};
				}
				if (state && result.snapshot) {
					this.acceptSnapshot(state, result.snapshot);
				}
				return result;
			})
			.finally(() => {
				if (this.sessionReads.get(sessionID) === read) {
					this.sessionReads.delete(sessionID);
				}
			});
		this.sessionReads.set(sessionID, read);
		return read;
	}

	getTriggerRegistration(
		sessionID: SessionID,
		triggerID: WorkflowTriggerID
	): Promise<WorkflowTriggerRegistrationPresentation> {
		return this.api.getTriggerRegistration(sessionID, triggerID);
	}

	getWorkflowDestinationPreferences(
		sessionID: SessionID,
		selection?: WorkflowSelectionRequest
	): Promise<[WorkflowDestinationPreferenceSet, boolean]> {
		return this.api.getWorkflowDestinationPreferences(sessionID, selection);
	}

	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection> {
		return this.api.resolveApplicationDefaultModel();
	}

	listTriggerRegistrations(sessionID: SessionID): Promise<WorkflowTriggerRegistrationPresentation[]> {
		return this.api.listTriggerRegistrations(sessionID);
	}

	prepareWorkflowSubmission(request: WorkflowPreparationRequest): Promise<WorkflowPreparationSummary> {
		return this.api.prepareWorkflowSubmission(request);
	}

	submit(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.submit(command);
	}

	applySessionPreferencesAndSubmit(
		command: WorkflowApplySessionPreferencesAndSubmitCommand
	): Promise<WorkflowSessionCommandReceipt> {
		chatTrace('management.submit.requested', {
			commandID: command.meta.id,
			sessionID: command.sessionID,
			hasSessionDefaults: command.sessionDefaults !== undefined,
			hasDestinationPreferences: Boolean(command.destinationPreferences?.length),
			hasSharedMessage: command.submission.input.message !== undefined,
			hasWorkflowData: command.submission.input.data !== undefined,
			hasWorkflowSelection: command.submission.workflowSelection !== undefined,
		});

		return this.api
			.applySessionPreferencesAndSubmit(command)
			.then(receipt => {
				chatTrace('management.submit.receipt', {
					commandID: command.meta.id,
					sessionID: receipt.sessionID || command.sessionID,
					accepted: receipt.accepted,
					committed: receipt.committed,
					pending: receipt.pending,
					turnID: receipt.turnID,
					executionID: receipt.executionID,
					message: receipt.message,
				});
				return receipt;
			})
			.catch((error: unknown) => {
				chatReportError('management.submit.failed', error, {
					commandID: command.meta.id,
					sessionID: command.sessionID,
				});
				throw error;
			});
	}

	selectWorkflow(
		meta: WorkflowSessionCommandMeta,
		sessionID: SessionID,
		selection: WorkflowSelectionRequest
	): Promise<WorkflowSessionCommandReceipt> {
		return this.api.selectWorkflow(meta, sessionID, selection);
	}

	setWorkflowDestinationPreferences(
		command: WorkflowSetWorkflowDestinationPreferencesCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return this.api.setWorkflowDestinationPreferences(command);
	}

	registerWorkflowTriggers(command: WorkflowTriggerRegistrationCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.registerWorkflowTriggers(command);
	}

	removeTriggerRegistration(command: WorkflowRemoveTriggerRegistrationCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.removeTriggerRegistration(command);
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

	publishExecutionResult(command: WorkflowPublishExecutionResultCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.publishExecutionResult(command);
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

	editAndResend(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
		return this.api.editAndResend(command);
	}

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return this.api.readAppResource(request);
	}

	getConversation(sessionID: SessionID): Promise<ConversationProjection> {
		return this.api.getConversation(sessionID);
	}

	async getSessionSnapshot(sessionID: SessionID): Promise<UnifiedSessionSnapshot> {
		const result = await this.getSessionReadResult(sessionID);
		const snapshot = result.snapshot;

		if (!snapshot) {
			throw new Error(unreadableSessionMessage(result));
		}

		return snapshot;
	}

	async getTurnSnapshot(turnID: TurnID): Promise<UnifiedTurnSnapshot> {
		return this.api.getTurnSnapshot(turnID);
	}

	private getObservedTurnSnapshot(sessionID: SessionID, turnID: TurnID): Promise<UnifiedTurnSnapshot> {
		const key = `${sessionID}\u0000${turnID}`;
		const existing = this.observedTurnReads.get(key);

		if (existing) {
			return existing;
		}

		const read = this.getTurnSnapshot(turnID)
			.then(snapshot => {
				if (snapshot.base.sessionID !== sessionID || snapshot.base.turn.id !== turnID) {
					throw new Error('The response snapshot does not belong to the requested conversation.');
				}

				return snapshot;
			})
			.finally(() => {
				if (this.observedTurnReads.get(key) === read) {
					this.observedTurnReads.delete(key);
				}
			});

		this.observedTurnReads.set(key, read);
		return read;
	}

	readExecution(sessionID: SessionID, executionID: WorkflowExecutionID): Promise<WorkflowExecution> {
		return this.api.readWorkflowExecution(sessionID, executionID);
	}

	readWorkflow(sessionID: SessionID): Promise<WorkflowProjection> {
		return this.api.readWorkflow(sessionID);
	}

	readWorkflowSession(sessionID: SessionID): Promise<WorkflowSession> {
		return this.api.readWorkflowSession(sessionID);
	}

	listWorkflowExecutions(request: ListWorkflowExecutionsRequest): Promise<WorkflowExecutionListItem[]> {
		return this.api.listWorkflowExecutions(request);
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
		if (this.runtimeEventUnsubscribe || (this.sessionObservers.size === 0 && this.runtimeEventListeners.size === 0)) {
			return;
		}

		this.runtimeEventUnsubscribe = this.api.subscribeRuntimeEvents(event => {
			this.handleRuntimeEvent(event);

			for (const listener of this.runtimeEventListeners) {
				try {
					listener(event);
				} catch (error) {
					console.error('WorkflowSession runtime event listener failed:', error);
				}
			}
		});
	}

	private stopRuntimeEventSubscriptionWhenUnused(): void {
		if (this.sessionObservers.size > 0 || this.runtimeEventListeners.size > 0) {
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
			this.cancelScheduledSnapshot(state);
			this.sessionObservers.delete(event.sessionID);
			this.stopRuntimeEventSubscriptionWhenUnused();
			return;
		}

		this.requestSnapshot(state, event);
	}

	private requestSnapshot(state: WorkflowSessionObserverState, event?: WorkflowSessionEvent): void {
		if (this.sessionObservers.get(state.sessionID) !== state) {
			return;
		}

		if (event) {
			state.pendingEvent = event;
		}
		state.refreshRequested = true;

		this.scheduleSnapshotFlush(state, isStreamingSnapshotEvent(event));
	}

	private cancelScheduledSnapshot(state: WorkflowSessionObserverState): void {
		if (state.refreshAnimationFrame !== undefined && typeof window !== 'undefined') {
			window.cancelAnimationFrame(state.refreshAnimationFrame);
		}

		state.refreshAnimationFrame = undefined;
		if (state.refreshTimer !== undefined && typeof window !== 'undefined') {
			window.clearTimeout(state.refreshTimer);
		}

		state.refreshTimer = undefined;
		state.refreshQueued = false;
		state.refreshDeferredForStreaming = false;
	}

	private acceptSnapshot(state: WorkflowSessionObserverState, snapshot: UnifiedSessionSnapshot): boolean {
		if (state.lastSnapshot && sessionSnapshotRegresses(snapshot, state.lastSnapshot)) {
			return false;
		}

		state.lastSnapshot = snapshot;
		return true;
	}

	private scheduleSnapshotFlush(
		state: WorkflowSessionObserverState,
		deferForStreaming = isStreamingSnapshotEvent(state.pendingEvent)
	): void {
		if (state.refreshQueued || state.refreshRunning || this.sessionObservers.get(state.sessionID) !== state) {
			if (state.refreshQueued && !state.refreshRunning && !deferForStreaming && state.refreshDeferredForStreaming) {
				this.cancelScheduledSnapshot(state);
			} else {
				return;
			}
		}

		if (state.refreshRunning || this.sessionObservers.get(state.sessionID) !== state) {
			return;
		}

		state.refreshQueued = true;
		state.refreshDeferredForStreaming = deferForStreaming;
		const run = () => {
			state.refreshAnimationFrame = undefined;
			state.refreshTimer = undefined;
			if (!state.refreshQueued) {
				return;
			}

			state.refreshDeferredForStreaming = false;
			void this.flushSnapshot(state);
		};

		if (deferForStreaming && typeof window !== 'undefined') {
			state.refreshTimer = window.setTimeout(run, STREAMING_SNAPSHOT_MIN_INTERVAL_MS);
			return;
		}

		queueMicrotask(run);
	}

	private async flushSnapshot(state: WorkflowSessionObserverState): Promise<void> {
		state.refreshQueued = false;
		state.refreshDeferredForStreaming = false;

		if (state.refreshRunning || this.sessionObservers.get(state.sessionID) !== state) {
			return;
		}

		state.refreshRunning = true;
		state.refreshRequested = false;
		const event = state.pendingEvent;
		state.pendingEvent = undefined;

		try {
			const read = await this.getSessionReadResult(state.sessionID);
			if (this.sessionObservers.get(state.sessionID) !== state) {
				return;
			}

			if (!read.snapshot) {
				const kind =
					read.state === UnifiedSessionReadState.Deleted
						? UIWorkflowSessionSnapshotObservationKind.Deleted
						: read.state === UnifiedSessionReadState.Initializing
							? UIWorkflowSessionSnapshotObservationKind.Initializing
							: read.state === UnifiedSessionReadState.Closing
								? UIWorkflowSessionSnapshotObservationKind.Closing
								: UIWorkflowSessionSnapshotObservationKind.Unavailable;

				this.emit(state, {
					kind,
					event,
					readState: read.state,
					message: read.message,
				});
				return;
			}

			if (this.acceptSnapshot(state, read.snapshot)) {
				if (!isStreamingSnapshotEvent(event)) {
					chatTrace('management.snapshot.received', {
						sessionID: state.sessionID,
						baseRevision: read.snapshot.base.session.revision,
						workflowRevision: read.snapshot.workflow.workflowRevision,
						messageCount: read.snapshot.base.session.conversation.messages.length,
					});
				}
				this.emit(state, {
					kind: UIWorkflowSessionSnapshotObservationKind.Snapshot,
					snapshot: read.snapshot,
					event,
				});
			}
		} catch (error) {
			if (this.sessionObservers.get(state.sessionID) === state) {
				chatReportError('management.snapshot.failed', error, {
					sessionID: state.sessionID,
					eventOwner: event?.owner,
				});
				this.emit(state, {
					kind: UIWorkflowSessionSnapshotObservationKind.Error,
					event,
					error,
				});
			}
		} finally {
			state.refreshRunning = false;
			if (state.refreshRequested && this.sessionObservers.get(state.sessionID) === state) {
				this.scheduleSnapshotFlush(state, isStreamingSnapshotEvent(state.pendingEvent));
			}
		}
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
