import type { IAgentAppAPI } from '@/appsdk/agents/spec/agent_app_interface';

import type { IMCPAppAPI } from '@/appsdk/mcps/spec/mcp_app_interface';

import type { IModelAppAPI } from '@/appsdk/models/spec/model_app_interface';

import type { SessionArtifactSelection, SessionID } from '@/appsdk/sessions/spec/base_core';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/spec/session_app_interface';
import type { UIWorkflowSessionInvalidation } from '@/appsdk/sessions/spec/ui_workflow';
import type { RuntimeEventReplayResult, SessionRuntimeEvent } from '@/appsdk/sessions/spec/workflow';

import type { IToolAppAPI } from '@/appsdk/tools/spec/tool_app_interface';

import { apiDiagnostics } from '@/apis/api_diagnostics';
import { subscribeSessionRuntimeEvents } from '@/apis/sessions/session_runtime_events';
import * as responseRuntime from '@/apis/sessions/workflow_response_runtime';
import * as runtime from '@/apis/sessions/workflowsession_runtime';

interface RuntimeObserver {
	listener: (event: SessionRuntimeEvent) => void;
	onInvalidated?: (invalidation: UIWorkflowSessionInvalidation) => void;
}

/**
 * Application boundary for Workflow Session work.
 *
 * Normal runtime state is hydrated once and then reduced from public events.
 * This facade contains no event-to-snapshot refresh path.
 */
export class WorkflowSessionManagementAPI implements IWorkflowSessionAppAPI {
	private readonly sessionObservers = new Map<SessionID, Set<RuntimeObserver>>();
	private readonly globalObservers = new Set<RuntimeObserver>();
	private unsubscribeEvents: (() => void) | undefined;
	private candidateRead: Promise<SessionArtifactSelection[]> | undefined;

	constructor(
		private readonly agents: IAgentAppAPI,
		private readonly mcps: IMCPAppAPI,
		private readonly models: IModelAppAPI,
		private readonly tools: IToolAppAPI
	) {}

	public readonly createSession = runtime.createSession;
	public readonly getRuntimeSessionReadResult = runtime.getRuntimeSessionReadResult;
	public readonly getRuntimeEventsSince: (
		sessionID: SessionID,
		eventStreamID: string,
		afterEventSequence: number
	) => Promise<RuntimeEventReplayResult> = runtime.getRuntimeEventsSince;
	public readonly getSessionLifecycleReadResult = runtime.getSessionLifecycleReadResult;
	public readonly getSessionCommandOutcome = runtime.getSessionCommandOutcome;
	public readonly prepareMessageEditDraft = runtime.prepareMessageEditDraft;
	public readonly prepareExecutionReuseDraft = runtime.prepareExecutionReuseDraft;
	public readonly prepareUserMessageSkillTemplate = runtime.prepareUserMessageSkillTemplate;
	public readonly previewInstructionSkill = runtime.previewInstructionSkill;
	public readonly updateSessionConfiguration = runtime.updateSessionConfiguration;
	public readonly renameSession = runtime.renameSession;
	public readonly deleteSession = runtime.deleteSession;
	public readonly listSessions = runtime.listWorkflowSessions;
	public readonly searchSessions = runtime.searchWorkflowSessions;
	public readonly exportSemanticSession = runtime.exportSemanticSession;

	public readonly listWorkflowOptions = runtime.listWorkflowOptions;
	public readonly listWorkflowBindingOptions = runtime.listWorkflowBindingOptions;
	public readonly listWorkflowDestinationOptions = runtime.listWorkflowDestinationOptions;
	public readonly getWorkflowEntryDescription = runtime.getWorkflowEntryDescription;
	public readonly getWorkflowResponseOperationFacts = runtime.getWorkflowResponseOperationFacts;
	public readonly prepareWorkflowSubmission = runtime.prepareWorkflowSubmission;
	public readonly submit = runtime.submit;
	public readonly applySessionPreferencesAndSubmit = runtime.applySessionPreferencesAndSubmit;
	public readonly saveNextTurnInput = runtime.saveNextTurnInput;
	public readonly editAndResend = runtime.editAndResend;
	public readonly selectWorkflow = runtime.selectWorkflow;
	public readonly getWorkflowDestinationPreferences = runtime.getWorkflowDestinationPreferences;
	public readonly setWorkflowDestinationPreferences = runtime.setWorkflowDestinationPreferences;
	public readonly getTriggerRegistration = runtime.getTriggerRegistration;
	public readonly listTriggerRegistrations = runtime.listTriggerRegistrations;
	public readonly registerWorkflowTriggers = runtime.registerWorkflowTriggers;
	public readonly removeTriggerRegistration = runtime.removeTriggerRegistration;
	public readonly setTriggerRegistrationState = runtime.setTriggerRegistrationState;
	public readonly acceptTriggerEvent = runtime.acceptTriggerEvent;
	public readonly signalExecution = runtime.signalExecution;
	public readonly executeWorkItems = runtime.executeWorkItems;
	public readonly retryWorkItem = runtime.retryWorkItem;
	public readonly pauseExecution = runtime.pauseExecution;
	public readonly resumeExecution = runtime.resumeExecution;
	public readonly cancelExecution = runtime.cancelExecution;
	public readonly resolveWorkflowWait = runtime.resolveWorkflowWait;
	public readonly publishExecutionResult = runtime.publishExecutionResult;
	public readonly listWorkflowExecutions = runtime.listWorkflowExecutions;
	public readonly resolveApplicationDefaultModel = runtime.resolveApplicationDefaultModel;

	public readonly executeDirectTool = runtime.executeDirectTool;
	public readonly resolveDirectToolWait = runtime.resolveDirectToolWait;

	public readonly controlResponse = responseRuntime.controlResponse;
	public readonly readAttachmentContent = responseRuntime.readAttachmentContent;
	public readonly openWorkflowResponseAppView = responseRuntime.openWorkflowResponseAppView;
	public readonly executeWorkflowResponseAppTool = responseRuntime.executeWorkflowResponseAppTool;
	public readonly stageWorkflowResponseAppContext = responseRuntime.stageWorkflowResponseAppContext;
	public readonly readWorkflowResponseAppResource = responseRuntime.readWorkflowResponseAppResource;
	public readonly readWorkflowResponseAppToolResult = responseRuntime.readWorkflowResponseAppToolResult;

	public async listWorkflowTargetCandidates(): Promise<SessionArtifactSelection[]> {
		if (this.candidateRead) {
			return this.candidateRead;
		}

		const request = (async () => {
			const [agents, models, declarations, tools, workflows] = await Promise.all([
				this.agents.listAgentCatalogOptions(),
				this.models.getCatalog().catch(() => ({ options: [] })),
				this.mcps.listComposerMCPDeclarations(),
				this.tools.listComposerSelectableTools(),
				this.listWorkflowOptions(),
			]);

			const candidates: SessionArtifactSelection[] = [
				...agents.map(option => option.ref),
				...models.options.flatMap(option => (option.model ? [option.model] : [])),
				...declarations.flatMap(declaration => declaration.servers.map(server => server.ref)),
				...tools.map(entry => ({
					rootID: entry.toolDefinition.artifact.rootID,
					artifactID: entry.toolDefinition.artifact.id,
				})),
				...workflows.map(option => option.workflow),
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
			if (this.candidateRead === request) {
				this.candidateRead = undefined;
			}
		});

		this.candidateRead = request;
		return request;
	}

	public subscribeRuntimeEvents(
		listener: (event: SessionRuntimeEvent) => void,
		onInvalidated?: (invalidation: UIWorkflowSessionInvalidation) => void
	): () => void {
		return this.addObserver(this.globalObservers, { listener, onInvalidated });
	}

	public observeRuntimeSession(
		sessionID: SessionID,
		listener: (event: SessionRuntimeEvent) => void,
		onInvalidated?: (invalidation: UIWorkflowSessionInvalidation) => void
	): () => void {
		if (!sessionID.trim()) {
			throw new Error('Session ID is required.');
		}

		let observers = this.sessionObservers.get(sessionID);
		if (!observers) {
			observers = new Set();
			this.sessionObservers.set(sessionID, observers);
		}

		const release = this.addObserver(observers, { listener, onInvalidated });
		let stopped = false;

		return () => {
			if (stopped) {
				return;
			}
			stopped = true;
			release();

			if (observers.size === 0 && this.sessionObservers.get(sessionID) === observers) {
				this.sessionObservers.delete(sessionID);
			}
			this.stopWhenUnused();
		};
	}

	public dispose(): void {
		const unsubscribe = this.unsubscribeEvents;
		this.unsubscribeEvents = undefined;
		this.sessionObservers.clear();
		this.globalObservers.clear();
		this.candidateRead = undefined;
		apiDiagnostics.setGauge('runtimeSessionObservers', 0);
		unsubscribe?.();
	}

	private addObserver(observers: Set<RuntimeObserver>, observer: RuntimeObserver): () => void {
		observers.add(observer);
		try {
			this.ensureSubscription();
		} catch (error) {
			observers.delete(observer);
			this.updateObserverGauge();
			throw error;
		}
		this.updateObserverGauge();

		let stopped = false;
		return () => {
			if (stopped) {
				return;
			}
			stopped = true;
			observers.delete(observer);
			this.updateObserverGauge();
			this.stopWhenUnused();
		};
	}

	private ensureSubscription(): void {
		if (this.unsubscribeEvents) {
			return;
		}

		this.unsubscribeEvents = subscribeSessionRuntimeEvents(
			event => {
				const observers = [...this.globalObservers, ...(this.sessionObservers.get(event.sessionID) ?? [])];

				for (const observer of observers) {
					try {
						observer.listener(event);
						apiDiagnostics.count('runtimeSessionEventsForwarded');
					} catch (error) {
						apiDiagnostics.count('runtimeSessionListenerFailures');
						apiDiagnostics.reportError('runtime.management.observer.failed', error, {
							sessionID: event.sessionID,
							kind: event.kind,
							eventSequence: event.eventSequence,
						});
						this.notifyInvalidation(observer, {
							sessionID: event.sessionID,
							reason: 'listener-failure',
						});
					}
				}
			},
			invalidation => {
				for (const observer of this.globalObservers) {
					this.notifyInvalidation(observer, invalidation);
				}

				const groups = invalidation.sessionID
					? [this.sessionObservers.get(invalidation.sessionID)]
					: [...this.sessionObservers.values()];

				for (const group of groups) {
					if (group) {
						for (const observer of group) {
							this.notifyInvalidation(observer, invalidation);
						}
					}
				}
			}
		);
	}

	private notifyInvalidation(observer: RuntimeObserver, invalidation: UIWorkflowSessionInvalidation): void {
		try {
			observer.onInvalidated?.(invalidation);
		} catch (error) {
			apiDiagnostics.count('runtimeSessionListenerFailures');
			apiDiagnostics.reportError('runtime.management.invalidation-observer.failed', error, {
				sessionID: invalidation.sessionID,
				reason: invalidation.reason,
			});
		}
	}

	private updateObserverGauge(): void {
		let count = this.globalObservers.size;
		for (const observers of this.sessionObservers.values()) {
			count += observers.size;
		}
		apiDiagnostics.setGauge('runtimeSessionObservers', count);
	}

	private stopWhenUnused(): void {
		if (this.globalObservers.size > 0 || [...this.sessionObservers.values()].some(group => group.size > 0)) {
			return;
		}

		const unsubscribe = this.unsubscribeEvents;
		this.unsubscribeEvents = undefined;
		unsubscribe?.();
	}
}
