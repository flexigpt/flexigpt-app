import { countChatDebugEvent, setChatDebugGauge } from '@/lib/chat_debug_trace';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import * as workflowResponseRuntime from '@/apis/sessions/workflow_response_runtime';
import * as workflowSessionRuntime from '@/apis/sessions/workflowsession_runtime';

import type { IAgentAppAPI } from '@/appsdk/agents/agent_app_interface';
import type { MCPReadResourceResponseBody } from '@/appsdk/mcps/mcp';
import type { IMCPAppAPI } from '@/appsdk/mcps/mcp_app_interface';
import type { IModelAppAPI } from '@/appsdk/models/model_app_interface';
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
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type {
	SessionAttachmentContentReadRequest,
	SessionAttachmentContentReadResult,
} from '@/appsdk/sessions/session_attachment';
import type {
	SessionMessageEditDraft,
	SessionRuntimeEvent,
	SessionRuntimeReadResult,
	SessionRuntimeSnapshot,
} from '@/appsdk/sessions/session_runtime';
import type {
	ListWorkflowExecutionsRequest,
	ListWorkflowSessionsRequest,
	SearchWorkflowSessionsRequest,
	SemanticSessionExport,
	WorkflowExecutionListItem,
	WorkflowSessionPage,
} from '@/appsdk/sessions/store';
import type {
	UIWorkflowExecutionObservation,
	UIWorkflowSessionSnapshotObservation,
	UIWorkflowSessionTurnObservation,
} from '@/appsdk/sessions/ui_workflow';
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
import type {
	ExecuteWorkflowResponseAppToolCommand,
	OpenWorkflowResponseAppViewCommand,
	ReadWorkflowResponseAppResourceRequest,
	ReadWorkflowResponseAppToolResultRequest,
	StageWorkflowResponseAppContextCommand,
	WorkflowResponseAppToolResult,
	WorkflowResponseControlCommand,
} from '@/appsdk/sessions/workflow_response';
import type { IToolAppAPI } from '@/appsdk/tools/tool_app_interface';
import { SessionRuntimeEventKind } from '@/appsdk/sessions/base';
import {
	UIWorkflowExecutionObservationKind,
	UIWorkflowSessionSnapshotObservationKind,
	UIWorkflowSessionTurnObservationKind,
} from '@/appsdk/sessions/ui_workflow';
import { UnifiedSessionReadState, WorkflowSessionEventOwner } from '@/appsdk/sessions/workflow';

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

interface RuntimeSessionObserverState {
	sessionID: SessionID;
	listeners: Set<(event: SessionRuntimeEvent) => void>;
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
		event !== undefined &&
		event.owner === WorkflowSessionEventOwner.Base &&
		event.base !== undefined &&
		event.base.kind === SessionRuntimeEventKind.ResponseChanged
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
export class WorkflowSessionManagementAPI implements IWorkflowSessionAppAPI {
	private readonly sessionObservers = new Map<SessionID, WorkflowSessionObserverState>();
	private readonly runtimeSessionObservers = new Map<SessionID, RuntimeSessionObserverState>();
	private readonly runtimeEventListeners = new Set<(event: WorkflowSessionEvent) => void>();
	private readonly observedTurnReads = new Map<string, Promise<UnifiedTurnSnapshot>>();
	private readonly sessionReads = new Map<SessionID, Promise<UnifiedSessionReadResult>>();
	private readonly runtimeSessionReads = new Map<SessionID, Promise<SessionRuntimeReadResult>>();
	private readonly agents: IAgentAppAPI;
	private readonly mcps: IMCPAppAPI;
	private readonly models: IModelAppAPI;
	private readonly tools: IToolAppAPI;
	private runtimeEventUnsubscribe: (() => void) | undefined;

	constructor(agents: IAgentAppAPI, mcps: IMCPAppAPI, models: IModelAppAPI, tools: IToolAppAPI) {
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
			const [agents, models, mcpDeclarations, tools, workflows] = await Promise.all([
				this.agents.listAgentCatalogOptions(),
				this.models.getCatalog().catch(() => ({ options: [] })),
				this.mcps.listComposerMCPDeclarations(),
				this.tools.listComposerSelectableTools(),
				this.listWorkflowOptions(),
			]);

			const candidates: SessionArtifactSelection[] = [
				...agents.map(option => option.ref),
				...models.options.flatMap(option => (option.model ? [option.model] : [])),
				...mcpDeclarations.flatMap(declaration => declaration.servers.map(server => server.ref)),
				...tools.map(entry => ({
					rootID: entry.toolDefinition.artifact.rootID,
					artifactID: entry.toolDefinition.artifact.id,
				})),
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

	observeRuntimeSession(sessionID: SessionID, listener: (event: SessionRuntimeEvent) => void): () => void {
		if (!sessionID.trim()) {
			throw new Error('Session ID is required.');
		}

		let state = this.runtimeSessionObservers.get(sessionID);
		if (!state) {
			state = {
				sessionID,
				listeners: new Set(),
			};
			this.runtimeSessionObservers.set(sessionID, state);
		}

		state.listeners.add(listener);
		setChatDebugGauge('runtimeSessionObservers', this.runtimeSessionObservers.size);
		this.ensureRuntimeEventSubscription();

		let stopped = false;
		return () => {
			if (stopped) {
				return;
			}

			stopped = true;
			state?.listeners.delete(listener);
			if (state && state.listeners.size === 0 && this.runtimeSessionObservers.get(sessionID) === state) {
				this.runtimeSessionObservers.delete(sessionID);
				setChatDebugGauge('runtimeSessionObservers', this.runtimeSessionObservers.size);
				this.stopRuntimeEventSubscriptionWhenUnused();
			}
		};
	}

	async getRuntimeSessionReadResult(sessionID: SessionID): Promise<SessionRuntimeReadResult> {
		const existing = this.runtimeSessionReads.get(sessionID);
		if (existing) {
			countChatDebugEvent('runtimeSessionHydrationReadCoalesced');
			return existing;
		}

		const read = workflowSessionRuntime.getRuntimeSessionReadResult(sessionID).finally(() => {
			if (this.runtimeSessionReads.get(sessionID) === read) {
				this.runtimeSessionReads.delete(sessionID);
			}
		});
		this.runtimeSessionReads.set(sessionID, read);
		return read;
	}

	async getRuntimeSessionSnapshot(sessionID: SessionID): Promise<SessionRuntimeSnapshot> {
		return workflowSessionRuntime.getRuntimeSessionSnapshot(sessionID);
	}

	prepareMessageEditDraft(sessionID: SessionID, messageID: string): Promise<SessionMessageEditDraft> {
		return workflowSessionRuntime.prepareMessageEditDraft(sessionID, messageID);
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
			if (baseEvent.kind === SessionRuntimeEventKind.ResponseChanged) {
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
		this.runtimeSessionObservers.clear();
		setChatDebugGauge('runtimeSessionObservers', 0);
		this.runtimeEventListeners.clear();
		this.observedTurnReads.clear();
		this.sessionReads.clear();
		this.runtimeSessionReads.clear();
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
		return workflowSessionRuntime.createSession(command);
	}

	listWorkflowOptions(): Promise<WorkflowCatalogOption[]> {
		return workflowSessionRuntime.listWorkflowOptions();
	}

	listWorkflowBindingOptions(request: WorkflowBindingOptionRequest): Promise<WorkflowBindingOption[]> {
		return workflowSessionRuntime.listWorkflowBindingOptions(request);
	}

	listWorkflowDestinationOptions(
		request: WorkflowDestinationOptionRequest
	): Promise<WorkflowDestinationTargetChoice[]> {
		return workflowSessionRuntime.listWorkflowDestinationOptions(request);
	}

	getWorkflowEntryDescription(request: WorkflowEntryDescriptionRequest = {}): Promise<WorkflowEntryDescription> {
		return workflowSessionRuntime.getWorkflowEntryDescription(request);
	}

	getSessionReadResult(sessionID: SessionID): Promise<UnifiedSessionReadResult> {
		const existing = this.sessionReads.get(sessionID);
		if (existing) {
			return existing;
		}

		const read = workflowSessionRuntime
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
		return workflowSessionRuntime.getTriggerRegistration(sessionID, triggerID);
	}

	getWorkflowDestinationPreferences(
		sessionID: SessionID,
		selection?: WorkflowSelectionRequest
	): Promise<[WorkflowDestinationPreferenceSet, boolean]> {
		return workflowSessionRuntime.getWorkflowDestinationPreferences(sessionID, selection);
	}

	resolveApplicationDefaultModel(): Promise<SessionArtifactSelection> {
		return workflowSessionRuntime.resolveApplicationDefaultModel();
	}

	listTriggerRegistrations(sessionID: SessionID): Promise<WorkflowTriggerRegistrationPresentation[]> {
		return workflowSessionRuntime.listTriggerRegistrations(sessionID);
	}

	prepareWorkflowSubmission(request: WorkflowPreparationRequest): Promise<WorkflowPreparationSummary> {
		return workflowSessionRuntime.prepareWorkflowSubmission(request);
	}

	submit(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.submit(command);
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

		return workflowSessionRuntime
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
		return workflowSessionRuntime.selectWorkflow(meta, sessionID, selection);
	}

	setWorkflowDestinationPreferences(
		command: WorkflowSetWorkflowDestinationPreferencesCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.setWorkflowDestinationPreferences(command);
	}

	registerWorkflowTriggers(command: WorkflowTriggerRegistrationCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.registerWorkflowTriggers(command);
	}

	removeTriggerRegistration(command: WorkflowRemoveTriggerRegistrationCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.removeTriggerRegistration(command);
	}

	updateContinuationInput(command: UpdateContinuationInputCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.updateContinuationInput(command);
	}

	continueTurn(command: ContinueTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.continueTurn(command);
	}

	executeCalls(command: ExecuteCallsCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.executeCalls(command);
	}

	retryCall(command: RetryCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.retryCall(command);
	}

	skipCall(command: SkipCallCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.skipCall(command);
	}

	completeCallAsError(command: CompleteCallAsErrorCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.completeCallAsError(command);
	}

	resolveTurnWait(command: ResolveWaitCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.resolveTurnWait(command);
	}

	setAutomationHold(command: SetAutomationHoldCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.setAutomationHold(command);
	}

	pauseTurn(command: PauseTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.pauseTurn(command);
	}

	resumeTurn(command: ResumeTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.resumeTurn(command);
	}

	cancelTurn(command: CancelTurnCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.cancelTurn(command);
	}

	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.updateSessionConfiguration(command);
	}

	renameSession(command: RenameSessionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.renameSession(command);
	}

	deleteSession(command: WorkflowSessionDeleteCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.deleteSession(command);
	}

	pauseExecution(command: WorkflowPauseExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.pauseExecution(command);
	}

	resumeExecution(command: WorkflowResumeExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.resumeExecution(command);
	}

	cancelExecution(command: WorkflowCancelExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.cancelExecution(command);
	}

	executeWorkItems(command: WorkflowExecuteWorkItemsCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.executeWorkItems(command);
	}

	retryWorkItem(command: WorkflowRetryWorkItemCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.retryWorkItem(command);
	}

	resolveWorkflowWait(command: WorkflowResolveWaitCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.resolveWorkflowWait(command);
	}

	signalExecution(command: WorkflowSignalExecutionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.signalExecution(command);
	}

	setTriggerRegistrationState(
		command: WorkflowSetTriggerRegistrationStateCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.setTriggerRegistrationState(command);
	}

	acceptTriggerEvent(command: WorkflowAcceptTriggerEventCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.acceptTriggerEvent(command);
	}

	publishExecutionResult(command: WorkflowPublishExecutionResultCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.publishExecutionResult(command);
	}

	executeDirectTool(command: ExecuteDirectToolCommand) {
		return workflowSessionRuntime.executeDirectTool(command);
	}

	resolveDirectToolWait(command: ResolveDirectToolWaitCommand) {
		return workflowSessionRuntime.resolveDirectToolWait(command);
	}

	prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult> {
		return workflowSessionRuntime.prepareUserMessageSkillTemplate(command);
	}

	previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult> {
		return workflowSessionRuntime.previewInstructionSkill(command);
	}

	controlResponse(command: WorkflowResponseControlCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowResponseRuntime.controlResponse(command);
	}

	readAttachmentContent(request: SessionAttachmentContentReadRequest): Promise<SessionAttachmentContentReadResult> {
		return workflowResponseRuntime.readAttachmentContent(request);
	}

	openWorkflowResponseAppView(command: OpenWorkflowResponseAppViewCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowResponseRuntime.openWorkflowResponseAppView(command);
	}

	executeWorkflowResponseAppTool(
		command: ExecuteWorkflowResponseAppToolCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowResponseRuntime.executeWorkflowResponseAppTool(command);
	}

	stageWorkflowResponseAppContext(
		command: StageWorkflowResponseAppContextCommand
	): Promise<WorkflowSessionCommandReceipt> {
		return workflowResponseRuntime.stageWorkflowResponseAppContext(command);
	}

	readWorkflowResponseAppResource(
		request: ReadWorkflowResponseAppResourceRequest
	): Promise<MCPReadResourceResponseBody> {
		return workflowResponseRuntime.readWorkflowResponseAppResource(request);
	}

	readWorkflowResponseAppToolResult(
		request: ReadWorkflowResponseAppToolResultRequest
	): Promise<WorkflowResponseAppToolResult> {
		return workflowResponseRuntime.readWorkflowResponseAppToolResult(request);
	}

	openAppView(command: MCPAppOpenViewCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.openAppView(command);
	}

	executeAppTool(command: MCPAppExecuteToolCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.executeAppTool(command);
	}

	stageAppContext(command: MCPAppStageContextCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.stageAppContext(command);
	}

	editAndResend(command: WorkflowSubmissionCommand): Promise<WorkflowSessionCommandReceipt> {
		return workflowSessionRuntime.editAndResend(command);
	}

	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult> {
		return workflowSessionRuntime.readAppResource(request);
	}

	getConversation(sessionID: SessionID): Promise<ConversationProjection> {
		return workflowSessionRuntime.getConversation(sessionID);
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
		return workflowSessionRuntime.getTurnSnapshot(turnID);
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
		return workflowSessionRuntime.readWorkflowExecution(sessionID, executionID);
	}

	readWorkflow(sessionID: SessionID): Promise<WorkflowProjection> {
		return workflowSessionRuntime.readWorkflow(sessionID);
	}

	readWorkflowSession(sessionID: SessionID): Promise<WorkflowSession> {
		return workflowSessionRuntime.readWorkflowSession(sessionID);
	}

	listWorkflowExecutions(request: ListWorkflowExecutionsRequest): Promise<WorkflowExecutionListItem[]> {
		return workflowSessionRuntime.listWorkflowExecutions(request);
	}

	async listSessions(request: ListWorkflowSessionsRequest = {}): Promise<WorkflowSessionPage> {
		return workflowSessionRuntime.listWorkflowSessions(request);
	}

	async searchSessions(request: SearchWorkflowSessionsRequest): Promise<WorkflowSessionPage> {
		return workflowSessionRuntime.searchWorkflowSessions(request);
	}

	exportSemanticSession(sessionID: SessionID): Promise<SemanticSessionExport> {
		return workflowSessionRuntime.exportSemanticSession(sessionID);
	}

	private ensureRuntimeEventSubscription(): void {
		if (
			this.runtimeEventUnsubscribe ||
			(this.sessionObservers.size === 0 &&
				this.runtimeSessionObservers.size === 0 &&
				this.runtimeEventListeners.size === 0)
		) {
			return;
		}

		this.runtimeEventUnsubscribe = workflowSessionRuntime.subscribeRuntimeEvents((event: SessionRuntimeEvent) => {
			this.handleRuntimeSessionEvent(event);

			// Legacy observers remain only for paths not yet migrated to the
			// public RuntimeEvent contract.
			this.handleRuntimeEvent(event as unknown as WorkflowSessionEvent);

			for (const listener of this.runtimeEventListeners) {
				try {
					listener(event as unknown as WorkflowSessionEvent);
				} catch (error) {
					console.error('WorkflowSession runtime event listener failed:', error);
				}
			}
		});
	}

	private stopRuntimeEventSubscriptionWhenUnused(): void {
		if (
			this.sessionObservers.size > 0 ||
			this.runtimeSessionObservers.size > 0 ||
			this.runtimeEventListeners.size > 0
		) {
			return;
		}

		const unsubscribe = this.runtimeEventUnsubscribe;
		this.runtimeEventUnsubscribe = undefined;
		unsubscribe?.();
	}

	private handleRuntimeSessionEvent(event: SessionRuntimeEvent): void {
		const state = this.runtimeSessionObservers.get(event.sessionID);
		if (!state) {
			return;
		}

		countChatDebugEvent('runtimeSessionEventsForwarded');

		for (const listener of state.listeners) {
			try {
				listener(event);
			} catch (error) {
				console.error('WorkflowSession runtime Session observer failed:', error);
			}
		}

		if (event.kind === SessionRuntimeEventKind.SessionDeleted) {
			this.runtimeSessionObservers.delete(event.sessionID);
			setChatDebugGauge('runtimeSessionObservers', this.runtimeSessionObservers.size);
			this.stopRuntimeEventSubscriptionWhenUnused();
		}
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
