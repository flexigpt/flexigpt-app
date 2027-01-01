import { useSyncExternalStore } from 'react';

import type { InferenceUsage, ReasoningContent } from '@/appsdk/models/spec/inference';
import { RoleEnum, Status, ToolType } from '@/appsdk/models/spec/inference';

import type {
	ConversationBoundary,
	ConversationMessage,
	OperationError,
	PendingUserInput,
	SessionConfiguration,
} from '@/appsdk/sessions/spec/base';
import type { CommandID, SessionID, SessionOwner } from '@/appsdk/sessions/spec/base_core';
import type { SessionResponseStreamSource } from '@/appsdk/sessions/spec/response_stream';
import type { UIConversation, UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import type {
	RuntimeEventReplayResult,
	SessionClosing,
	SessionRuntimeEvent,
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	UnifiedTimelineItem,
	WorkflowActionDescriptor,
	WorkflowExecutionPresentation,
	WorkflowMessageOrigin,
	WorkflowResponseAppPresentation,
	WorkflowResponseAppToolResult,
	WorkflowResponseOperationFacts,
	WorkflowResponseOperationFactsRequest,
	WorkflowResponsePresentation,
	WorkflowSelection,
	WorkflowStepOutcomeProjection,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/spec/workflow';
import type { WorkflowDestinationPreferenceSet } from '@/appsdk/sessions/spec/workflow_base';
import {
	SessionMessageRole,
	SessionRuntimeEventKind,
	SessionTurnState,
	UnifiedSessionReadState,
} from '@/appsdk/sessions/spec/base';
import { uiSessionResponseKey } from '@/appsdk/sessions/spec/ui_workflow';
import { WorkflowExecutionState, workflowResponseOperationFactsKey } from '@/appsdk/sessions/spec/workflow';
import { ResponseStreamSource } from '@/appsdk/sessions/lib/response_stream_source';
import { captureSnapshotActions } from '@/appsdk/sessions/lib/runtime_action_scope';
import { noteSessionRuntimeRead } from '@/appsdk/sessions/lib/runtime_inspection';
import {
	projectRuntimeToolCall,
	projectRuntimeToolResult,
	runtimeResponseIsActive,
	runtimeResponseIsGenerating,
} from '@/appsdk/sessions/lib/runtime_presentation';
import { sessionRuntimeDiagnostics } from '@/appsdk/sessions/lib/session_runtime_diagnostics';

import type { UIToolOutput } from '@/appsdk/tools/spec/ui_tool';
import { toolStoreChoiceTypeFromInference } from '@/appsdk/tools/spec/tool';

const MAX_BUFFERED_EVENTS = 4096;
const MAX_APP_RESULTS = 128;
const MAX_OPERATION_FACTS = 1024;

export type SessionRuntimeResyncReason =
	| 'event-stream-changed'
	| 'event-sequence-gap'
	| 'backend-resync-required'
	| 'invalid-event'
	| 'invalid-response-delta'
	| 'event-buffer-overflow'
	| 'conversation-replaced'
	| 'listener-failure'
	| 'listener-detached'
	| 'listener-reattached'
	| 'explicit';

export interface SessionRuntimeReadFence {
	receivedEvents: number;
	invalidations: number;
}

export interface SessionRuntimeResponseTiming {
	startedAt?: string;
	finishedAt?: string;
}

interface VisibleMessageUsage {
	operationID: string;
	usage?: InferenceUsage;
}

export interface SessionRuntimeCommandState {
	sessionRevision: number;
	workflowRevision: number;
	conversationRevision?: number;
	conversationEpoch?: number;
	conversationBoundary?: ConversationBoundary;
	selection?: WorkflowSelection;
	closing?: SessionClosing;
}

export interface SessionRuntimeView {
	sessionID: SessionID;
	hydrated: boolean;
	readState: UnifiedSessionReadState;
	title: string;
	owner?: SessionOwner;
	pendingInput?: PendingUserInput;
	hasPendingInput: boolean;
	pendingInputCommandID?: CommandID;
	pendingInputUpdatedAt?: string;
	conversation: UIConversation;
	composerConfiguration: SessionConfiguration;
	composerConfigurationVersion: number;
	sessionRevision: number;
	workflowRevision: number;
	conversationRevision?: number;
	conversationEpoch?: number;
	conversationBoundary?: ConversationBoundary;
	sessionEventSequence: number;
	workflowEventSequence: number;
	eventStreamID: string;
	eventSequence: number;
	selection?: WorkflowSelection;
	foregroundExecutionID?: string;
	closing?: SessionClosing;
	responses: readonly WorkflowResponsePresentation[];
	executions: readonly WorkflowExecutionPresentation[];
	completedCallHints?: readonly { executionID: string; workItemID: string; ids: string[] }[];
	/** Model output is final for the currently represented response, not merely for an earlier message. */
	finishedModelResponses?: ReadonlySet<string>;
	apps: readonly WorkflowResponseAppPresentation[];
	actions: WorkflowActionDescriptor[];
	waitRelations?: UnifiedSessionSnapshot['presentation']['waitRelations'];
	timeline: UnifiedTimelineItem[];
	triggers: WorkflowTriggerRegistrationPresentation[];
	destinationPreferences: WorkflowDestinationPreferenceSet[];
	streamingMessageIDs: ReadonlySet<string>;
	responseTimingByMessageID: ReadonlyMap<string, SessionRuntimeResponseTiming>;
	hasLiveWork: boolean;
	needsResync?: SessionRuntimeResyncReason;
}

interface BufferedEvent {
	event: SessionRuntimeEvent;
	receivedAt: number;
}

interface ResponseOperation {
	key: string;
	targetKey: string;
	executionID: string;
	workItemID: string;
	responseID?: string;
	messageID?: string;
	source: ResponseStreamSource;
	startedAt: string;
	finishedAt?: string;
	completed: boolean;
	finalized: boolean;
	provisional: boolean;
	suppressed: boolean;
	status?: Status;
	error?: OperationError;
}

function emptyView(sessionID = ''): SessionRuntimeView {
	return {
		sessionID,
		hydrated: false,
		readState: UnifiedSessionReadState.Initializing,
		title: '',
		hasPendingInput: false,
		conversation: {
			schemaVersion: 'session-runtime-v1',
			id: sessionID,
			title: '',
			createdAt: '',
			updatedAt: '',
			messages: [],
		},
		composerConfiguration: {},
		composerConfigurationVersion: 0,
		sessionRevision: 0,
		workflowRevision: 0,
		sessionEventSequence: 0,
		workflowEventSequence: 0,
		eventStreamID: '',
		eventSequence: 0,
		responses: [],
		executions: [],
		apps: [],
		actions: [],
		timeline: [],
		triggers: [],
		destinationPreferences: [],
		streamingMessageIDs: new Set(),
		responseTimingByMessageID: new Map(),
		hasLiveWork: false,
	};
}

const EMPTY_VIEW = emptyView();
const emptySubscribe = (_listener: () => void) => () => {};
const emptySnapshot = () => EMPTY_VIEW;

function sameValue(left: unknown, right: unknown): boolean {
	return left === right || JSON.stringify(left) === JSON.stringify(right);
}

function messageRole(role: SessionMessageRole): RoleEnum {
	switch (role) {
		case SessionMessageRole.System:
			return RoleEnum.System;
		case SessionMessageRole.Developer:
			return RoleEnum.Developer;
		case SessionMessageRole.Assistant:
			return RoleEnum.Assistant;
		case SessionMessageRole.Tool:
			return RoleEnum.Tool;
		default:
			return RoleEnum.User;
	}
}

function messageStatus(value: string | undefined): Status {
	switch (value) {
		case Status.InProgress:
		case Status.Queued:
			return Status.InProgress;
		case Status.Failed:
			return Status.Failed;
		case Status.Cancelled:
			return Status.Cancelled;
		case Status.Incomplete:
		case 'interrupted':
			return Status.Incomplete;
		default:
			return Status.Completed;
	}
}

function terminalMessage(value: string | undefined): boolean {
	return (
		value === Status.Completed ||
		value === Status.Failed ||
		value === Status.Cancelled ||
		value === Status.Incomplete ||
		value === 'interrupted'
	);
}

function responseMessageStatus(response: WorkflowResponsePresentation): Status {
	if (response.state === SessionTurnState.Failed) {
		return Status.Failed;
	}
	if (response.state === SessionTurnState.Cancelled) {
		return Status.Cancelled;
	}
	if (response.status !== undefined) {
		return messageStatus(response.status);
	}
	return response.error ? Status.Failed : Status.Completed;
}

function thinkingContents(text: string | undefined, id: string): ReasoningContent[] | undefined {
	return text?.trim() ? [{ id: `runtime-thinking:${id}`, role: RoleEnum.Assistant, thinking: [text] }] : undefined;
}

function timelineKey(item: UnifiedTimelineItem): string {
	return item.message
		? `message:${item.message.id}`
		: item.activity
			? `activity:${item.activity.id}`
			: `${item.kind}:${item.tieBreaker}`;
}

function mergeStepOutcomes(
	execution: WorkflowExecutionPresentation,
	outcomes: readonly WorkflowStepOutcomeProjection[]
): WorkflowExecutionPresentation {
	const byFrame = new Map<string, WorkflowStepOutcomeProjection>();

	for (const projection of outcomes) {
		if (projection.executionID === execution.executionID) {
			byFrame.set(projection.frameID, projection);
		}
	}
	for (const projection of execution.stepOutcomes ?? []) {
		byFrame.set(projection.frameID, projection);
	}

	return byFrame.size > 0 ? { ...execution, stepOutcomes: [...byFrame.values()] } : execution;
}

export class SessionRuntimeStore {
	private readonly listeners = new Set<() => void>();
	private readonly bufferedEvents: BufferedEvent[] = [];
	private readonly responses = new Map<string, WorkflowResponsePresentation>();
	private readonly executions = new Map<string, WorkflowExecutionPresentation>();
	private readonly announced = new Map<string, { executionID: string; workItemID: string; ids: string[] }>();
	private readonly apps = new Map<string, WorkflowResponseAppPresentation>();
	private readonly appResults = new Map<string, WorkflowResponseAppToolResult>();
	private readonly responseOperationFacts = new Map<string, WorkflowResponseOperationFacts>();
	private readonly messageUsages = new Map<string, VisibleMessageUsage>();
	private readonly timeline = new Map<string, UnifiedTimelineItem>();
	private readonly rawMessages = new Map<string, ConversationMessage>();
	private readonly uiMessages = new Map<string, UIConversationMessage>();
	private readonly messageIndexes = new Map<string, number>();
	private readonly messageOrigins = new Map<string, WorkflowMessageOrigin>();
	private readonly executionByMessage = new Map<string, string>();
	private readonly responseKeyByOperationID = new Map<string, string>();
	private readonly operations = new Set<ResponseOperation>();
	private readonly operationByIdentity = new Map<string, ResponseOperation>();
	private readonly currentOperation = new Map<string, ResponseOperation>();
	private readonly operationByMessage = new Map<string, ResponseOperation>();
	private readonly responseTiming = new Map<string, SessionRuntimeResponseTiming>();
	private readonly suppressedMessageIDs = new Set<string>();

	private hydrated = false;
	private destroyed = false;
	private reading = false;
	private publishDepth = 0;
	private receivedEvents = 0;
	private invalidations = 0;
	private lastOverflowAt = 0;
	private operationSerial = 0;
	private readState = UnifiedSessionReadState.Initializing;
	private eventStreamID = '';
	private eventSequence = 0;
	private sessionCursor = 0;
	private workflowCursor = 0;
	private sessionRevision = 0;
	private workflowRevision = 0;
	private conversationRevision: number | undefined;
	private conversationEpoch: number | undefined;
	private conversationBoundary: ConversationBoundary | undefined;
	private owner: SessionOwner | undefined;
	private pendingInput: PendingUserInput | undefined;
	private hasPendingInput = false;
	private pendingInputCommandID: CommandID | undefined;
	private pendingInputUpdatedAt: string | undefined;
	private title = '';
	private conversation: UIConversation;
	private composerConfiguration: SessionConfiguration = {};
	private composerConfigurationKey = '{}';
	private composerConfigurationVersion = 0;
	private selection: WorkflowSelection | undefined;
	private foregroundExecutionID: string | undefined;
	private closing: SessionClosing | undefined;
	private actions: WorkflowActionDescriptor[] = [];
	private waitRelations: UnifiedSessionSnapshot['presentation']['waitRelations'] = [];
	private triggers: WorkflowTriggerRegistrationPresentation[] = [];
	private destinationPreferences: WorkflowDestinationPreferenceSet[] = [];
	private needsResync: SessionRuntimeResyncReason | undefined;
	private snapshot: SessionRuntimeView;

	constructor(public readonly sessionID: SessionID) {
		this.conversation = emptyView(sessionID).conversation;
		this.snapshot = emptyView(sessionID);
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionStores', 1);
	}

	public readonly subscribe = (listener: () => void): (() => void) => {
		if (this.destroyed) {
			return () => {};
		}
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	public readonly getSnapshot = (): SessionRuntimeView => this.snapshot;

	public beginRead(): SessionRuntimeReadFence {
		if (this.destroyed) {
			throw new Error('The conversation runtime was disposed.');
		}
		this.reading = true;
		return {
			receivedEvents: this.receivedEvents,
			invalidations: this.invalidations,
		};
	}

	public failRead(): void {
		if (this.destroyed) {
			return;
		}
		this.reading = false;
		this.requestResync('invalid-event');
	}

	public getCommandState(): SessionRuntimeCommandState {
		return {
			sessionRevision: this.sessionRevision,
			workflowRevision: this.workflowRevision,
			conversationRevision: this.conversationRevision,
			conversationEpoch: this.conversationEpoch,
			...(this.conversationBoundary ? { conversationBoundary: structuredClone(this.conversationBoundary) } : {}),
			selection: this.selection,
			closing: this.closing,
		};
	}

	public getRawConversationMessage(messageID: string): ConversationMessage | undefined {
		const message = this.rawMessages.get(messageID);
		return message ? structuredClone(message) : undefined;
	}

	/**
	 * Read durable message text without cloning provider protocol arrays,
	 * tool results, attachment handles or runtime metadata.
	 */
	public getDurableMessageText(
		messageID: string
	): Pick<ConversationMessage, 'id' | 'role' | 'status' | 'text' | 'createdAt' | 'error'> | undefined {
		const message = this.rawMessages.get(messageID);

		return message
			? {
					id: message.id,
					role: message.role,
					status: message.status,
					text: message.text,
					createdAt: message.createdAt,
					error: message.error ? { ...message.error } : undefined,
				}
			: undefined;
	}

	public getExecution(executionID: string): WorkflowExecutionPresentation | undefined {
		return this.executions.get(executionID);
	}

	public getResponse(executionID: string, workItemID: string): WorkflowResponsePresentation | undefined {
		return this.responses.get(this.responseKey(executionID, workItemID));
	}

	public getResponseForMessage(messageID: string): WorkflowResponsePresentation | undefined {
		const operation = this.operationByMessage.get(messageID);
		if (operation) {
			return this.responses.get(operation.targetKey);
		}

		const origin = this.messageOrigins.get(messageID);
		if (origin?.workItemID) {
			return this.getResponse(origin.executionID, origin.workItemID);
		}
		if (origin?.responseID) {
			const originKey = this.responseKeyByOperationID.get(origin.responseID);
			if (originKey) {
				return this.responses.get(originKey);
			}
		}

		const raw = this.rawMessages.get(messageID);
		const key = raw?.modelOperationID ? this.responseKeyByOperationID.get(raw.modelOperationID) : undefined;
		return key
			? this.responses.get(key)
			: [...this.responses.values()].find(response => response.messageID === messageID);
	}

	public getExecutionIDForMessage(messageID: string): string | undefined {
		return (
			this.executionByMessage.get(messageID) ??
			this.messageOrigins.get(messageID)?.executionID ??
			this.operationByMessage.get(messageID)?.executionID ??
			this.getResponseForMessage(messageID)?.executionID ??
			this.uiMessages.get(messageID)?.uiToolOutputs?.find(output => output.sessionApp)?.sessionApp?.executionID
		);
	}

	public getMessageForResponse(executionID: string, workItemID: string): UIConversationMessage | undefined {
		const key = this.responseKey(executionID, workItemID);
		const id = this.currentOperation.get(key)?.messageID ?? this.responses.get(key)?.messageID;
		return id ? this.uiMessages.get(id) : undefined;
	}

	/**
	 * Finds the public response-operation identity for one visible assistant
	 * message. Message origins are preferred because they remain valid for
	 * historical operations after a WorkItem starts a later response.
	 */
	public getResponseOperationFactsRequestForMessage(
		messageID: string
	): WorkflowResponseOperationFactsRequest | undefined {
		const uiMessage = this.uiMessages.get(messageID);
		const rawMessage = this.rawMessages.get(messageID);
		const origin = this.messageOrigins.get(messageID);
		const operation = this.operationByMessage.get(messageID);
		const response = operation ? this.responses.get(operation.targetKey) : this.getResponseForMessage(messageID);
		const executionID = origin?.executionID ?? response?.executionID;
		const workItemID = origin?.workItemID ?? response?.workItemID;
		const operationID =
			uiMessage?.modelOperationID ?? rawMessage?.modelOperationID ?? origin?.responseID ?? operation?.responseID;

		if (!executionID || !workItemID || !operationID) {
			return undefined;
		}

		return {
			target: {
				sessionID: this.sessionID,
				executionID,
				workItemID,
			},
			operationID,
		};
	}

	public getResponseOperationFacts(
		request: WorkflowResponseOperationFactsRequest
	): WorkflowResponseOperationFacts | undefined {
		if (request.target.sessionID !== this.sessionID) {
			return undefined;
		}

		const facts = this.responseOperationFacts.get(
			workflowResponseOperationFactsKey(request.target, request.operationID)
		);
		return facts ? structuredClone(facts) : undefined;
	}

	/**
	 * Commits one safe narrow detail read. Facts are keyed by the complete
	 * response identity and operation ID, so facts from a replaced or newer
	 * operation cannot overwrite another message row.
	 */
	public applyResponseOperationFacts(facts: WorkflowResponseOperationFacts): boolean {
		if (this.destroyed || facts.sessionID !== this.sessionID) {
			return false;
		}

		const target = {
			sessionID: facts.sessionID,
			executionID: facts.executionID,
			workItemID: facts.workItemID,
		};
		const key = workflowResponseOperationFactsKey(target, facts.operation.operationID);
		const previous = this.responseOperationFacts.get(key);

		if (previous && sameValue(previous, facts)) {
			return false;
		}

		this.responseOperationFacts.delete(key);
		this.responseOperationFacts.set(key, structuredClone(facts));
		while (this.responseOperationFacts.size > MAX_OPERATION_FACTS) {
			const oldest = this.responseOperationFacts.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			this.responseOperationFacts.delete(oldest);
		}

		for (const message of this.conversation.messages) {
			const request = this.getResponseOperationFactsRequestForMessage(message.id);
			if (!request || workflowResponseOperationFactsKey(request.target, request.operationID) !== key) {
				continue;
			}

			const raw = this.rawMessages.get(message.id);
			if (raw) {
				this.upsertUIMessage(this.projectMessage(raw, message));
			}
		}

		this.publish();
		return true;
	}

	public getStreamSourceForMessage(messageID: string): SessionResponseStreamSource | undefined {
		return this.operationByMessage.get(messageID)?.source;
	}

	public isResponseBusyForMessage(messageID: string): boolean {
		const operation = this.operationByMessage.get(messageID);
		const response = operation ? this.responses.get(operation.targetKey) : undefined;
		return Boolean(
			operation &&
			!operation.completed &&
			!operation.suppressed &&
			response?.state !== SessionTurnState.Paused &&
			this.readState !== UnifiedSessionReadState.Deleted &&
			this.readState !== UnifiedSessionReadState.Unavailable
		);
	}

	/** Replaces feature state from an authoritative narrow read. */
	public replaceTriggerRegistrations(values: WorkflowTriggerRegistrationPresentation[]): void {
		if (this.destroyed) {
			return;
		}

		const current = new Map(this.triggers.map(value => [value.id, value]));
		this.triggers = values.map(value => {
			const previous = current.get(value.id);
			return previous && previous.revision > value.revision ? previous : value;
		});
		this.publish();
	}

	public applyReadResult(read: UnifiedSessionReadResult, fence?: SessionRuntimeReadFence): void {
		if (this.destroyed) {
			return;
		}

		this.reading = false;
		if (read.snapshot) {
			this.hydrate(read.snapshot, read.state, fence);
			return;
		}

		this.hydrated = false;
		this.readState = read.state;
		this.needsResync = undefined;

		if (read.state === UnifiedSessionReadState.Deleted) {
			this.markDeleted(new Date().toISOString());
		}
		this.publish();
	}

	/**
	 * Applies a backend-validated contiguous replay without rebuilding the
	 * Session from a full snapshot. Events observed while replay was in flight
	 * remain buffered and are applied after the retained replay.
	 */
	public applyRuntimeEventReplay(replay: RuntimeEventReplayResult): boolean {
		if (
			this.destroyed ||
			!this.hydrated ||
			this.readState === UnifiedSessionReadState.Deleted ||
			!replay.available ||
			replay.sessionID !== this.sessionID ||
			replay.eventStreamID !== this.eventStreamID ||
			replay.afterEventSequence !== this.eventSequence ||
			replay.latestEventSequence < replay.afterEventSequence
		) {
			return false;
		}

		const events = replay.events ?? [];
		let expectedSequence = replay.afterEventSequence + 1;
		for (const event of events) {
			if (
				event.sessionID !== this.sessionID ||
				event.eventStreamID !== this.eventStreamID ||
				event.eventSequence !== expectedSequence
			) {
				return false;
			}
			expectedSequence += 1;
		}
		if (expectedSequence - 1 !== replay.latestEventSequence) {
			return false;
		}

		const buffered = this.bufferedEvents.splice(0);
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionBufferedEvents', -buffered.length);
		this.reading = false;
		this.needsResync = undefined;

		const restoreBuffered = (items: readonly BufferedEvent[], start: number) => {
			for (let index = start; index < items.length; index += 1) {
				this.buffer(items[index]);
			}
		};

		for (let index = 0; index < events.length; index += 1) {
			this.acceptEvent({
				event: events[index],
				receivedAt: this.receivedEvents,
			});
			if (this.needsResync) {
				restoreBuffered(
					events.slice(index + 1).map(event => ({
						event,
						receivedAt: this.receivedEvents,
					})),
					0
				);
				restoreBuffered(buffered, 0);
				this.publish();
				return false;
			}
		}

		const pending = [...buffered].toSorted(
			(left, right) => left.event.eventSequence - right.event.eventSequence || left.receivedAt - right.receivedAt
		);
		for (let index = 0; index < pending.length; index += 1) {
			this.acceptEvent(pending[index]);
			if (this.needsResync) {
				restoreBuffered(pending, index + 1);
				this.publish();
				return false;
			}
		}

		this.publish();
		return true;
	}

	public requestResync(reason: SessionRuntimeResyncReason): void {
		if (this.destroyed || this.readState === UnifiedSessionReadState.Deleted) {
			return;
		}

		this.invalidations += 1;
		if (this.needsResync) {
			return;
		}

		this.needsResync = reason;
		sessionRuntimeDiagnostics.count('runtimeSessionResyncRequests');
		if (reason === 'event-sequence-gap' || reason === 'event-stream-changed') {
			sessionRuntimeDiagnostics.count('runtimeSessionCursorGaps');
		}

		sessionRuntimeDiagnostics.trace('runtime.resync.required', {
			sessionID: this.sessionID,
			reason,
			eventStreamID: this.eventStreamID,
			eventSequence: this.eventSequence,
		});
		this.publish();
	}

	public hydrate(
		snapshot: UnifiedSessionSnapshot,
		readState?: UnifiedSessionReadState,
		readFence?: SessionRuntimeReadFence
	): void {
		if (this.destroyed) {
			return;
		}
		if (snapshot.sessionID !== this.sessionID) {
			throw new Error('The runtime Session read belongs to another conversation.');
		}
		if (!snapshot.eventStreamID || !Number.isSafeInteger(snapshot.eventSequence) || snapshot.eventSequence < 0) {
			throw new Error('The runtime Session read has an invalid event watermark.');
		}
		if (this.hydrated && snapshot.eventStreamID === this.eventStreamID && snapshot.eventSequence < this.eventSequence) {
			throw new Error('The runtime Session read regressed its public event watermark.');
		}

		const fence = readFence ?? {
			receivedEvents: this.receivedEvents,
			invalidations: this.invalidations,
		};
		const invalidatedDuringRead = this.invalidations > fence.invalidations ? this.needsResync : undefined;
		const overflowedDuringRead = this.lastOverflowAt > fence.receivedEvents;
		const buffered = this.bufferedEvents.splice(0);
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionBufferedEvents', -buffered.length);
		this.reading = false;
		this.publishDepth += 1;

		try {
			this.clearOperations();
			if (
				this.eventStreamID !== snapshot.eventStreamID ||
				this.conversationEpoch !== snapshot.conversationBoundary.epoch
			) {
				this.announced.clear();
			}
			this.suppressedMessageIDs.clear();
			this.hydrated = true;
			this.needsResync = undefined;
			this.eventStreamID = snapshot.eventStreamID;
			this.eventSequence = snapshot.eventSequence;
			this.sessionCursor = snapshot.sessionEventSequence;
			this.workflowCursor = snapshot.workflowEventSequence;
			this.sessionRevision = snapshot.sessionRevision;
			this.workflowRevision = snapshot.workflowRevision;
			this.conversationBoundary = structuredClone(snapshot.conversationBoundary);
			this.conversationRevision = snapshot.conversationBoundary.revision;
			this.conversationEpoch = snapshot.conversationBoundary.epoch;
			this.title = snapshot.title ?? snapshot.conversation.title ?? '';
			this.owner = snapshot.owner;
			this.pendingInput = snapshot.pendingInput;
			this.hasPendingInput = snapshot.pendingInput !== undefined;
			this.pendingInputCommandID = snapshot.pendingInput?.commandID;
			this.pendingInputUpdatedAt = snapshot.pendingInput?.updatedAt;
			this.selection = snapshot.selection;
			this.foregroundExecutionID = snapshot.foregroundExecutionID;
			this.closing = snapshot.closing;
			this.readState =
				readState ??
				(snapshot.closing
					? UnifiedSessionReadState.Closing
					: snapshot.ready
						? UnifiedSessionReadState.Available
						: UnifiedSessionReadState.Initializing);
			const configKey = JSON.stringify(snapshot.composerConfiguration.configuration);
			if (!this.composerConfigurationVersion || configKey !== this.composerConfigurationKey) {
				this.composerConfiguration = structuredClone(snapshot.composerConfiguration.configuration);
				this.composerConfigurationKey = configKey;
				this.composerConfigurationVersion += 1;
			}
			noteSessionRuntimeRead(this, snapshot);
			this.actions = captureSnapshotActions(snapshot);
			this.waitRelations = snapshot.presentation.waitRelations;
			this.triggers = snapshot.triggers ?? [];
			this.destinationPreferences = snapshot.destinationPreferences ?? [];

			this.messageUsages.clear();
			this.responses.clear();
			this.responseKeyByOperationID.clear();
			for (const response of snapshot.presentation.responses) {
				this.responses.set(this.responseKey(response.executionID, response.workItemID), response);
				this.indexResponseOperations(response);

				if (response.messageID && response.responseID) {
					this.messageUsages.set(response.messageID, {
						operationID: response.responseID,
						usage: response.usage,
					});
				}
			}
			for (const usage of snapshot.presentation.messageUsages) {
				this.messageUsages.set(usage.messageID, {
					operationID: usage.operationID,
					usage: usage.usage,
				});
			}

			this.messageOrigins.clear();
			this.executionByMessage.clear();
			for (const origin of snapshot.presentation.messageOrigins) {
				this.applyMessageOrigin(origin);
			}

			this.executions.clear();
			for (const execution of snapshot.presentation.executions) {
				this.executions.set(execution.executionID, mergeStepOutcomes(execution, snapshot.stepOutcomes ?? []));
			}

			this.apps.clear();
			this.appResults.clear();
			for (const app of snapshot.presentation.apps) {
				this.apps.set(app.appInstanceID, app);
			}

			this.timeline.clear();
			for (const item of snapshot.presentation.timeline) {
				this.timeline.set(timelineKey(item), item);
			}

			this.rawMessages.clear();
			for (const message of snapshot.conversation.messages) {
				this.rawMessages.set(message.id, message);
			}

			this.conversation = {
				schemaVersion: snapshot.conversation.schemaVersion,
				id: snapshot.sessionID,
				title: this.title,
				createdAt: snapshot.conversation.createdAt || snapshot.createdAt,
				updatedAt: snapshot.conversation.updatedAt || snapshot.updatedAt,
				messages: [],
			};
			this.replaceMessages(snapshot.conversation.messages.map(message => this.projectMessage(message)));

			// Some reads identify the current model operation but omit its
			// messageID. Recover completion evidence only from an exact origin.
			const byOperation = new Map<string, ConversationMessage | null>();
			for (const origin of snapshot.presentation.messageOrigins) {
				if (!origin.workItemID) {
					continue;
				}
				const raw = this.rawMessages.get(origin.messageID);
				if (raw?.role !== SessionMessageRole.Assistant) {
					continue;
				}
				const op = origin.responseID ?? raw.modelOperationID;
				if (!op || (raw.modelOperationID && raw.modelOperationID !== op)) {
					continue;
				}
				const k = this.identityKey(this.responseKey(origin.executionID, origin.workItemID), op);
				if (!byOperation.has(k)) {
					byOperation.set(k, raw);
				} else if (byOperation.get(k)?.id !== raw.id) {
					byOperation.set(k, null);
				}
			}
			for (const response of this.responses.values()) {
				const raw = response.messageID
					? this.rawMessages.get(response.messageID)
					: response.responseID
						? (byOperation.get(
								this.identityKey(this.responseKey(response.executionID, response.workItemID), response.responseID)
							) ?? undefined)
						: undefined;
				const responseID = response.responseID ?? raw?.modelOperationID;
				const operation = this.createOperation(
					response.executionID,
					response.workItemID,
					responseID,
					raw?.createdAt || snapshot.updatedAt,
					responseID === undefined
				);

				const rawIsFinal = terminalMessage(raw?.status);
				operation.source.replace(
					rawIsFinal ? (raw?.text ?? response.text ?? '') : (response.text ?? raw?.text ?? ''),
					response.thinking ?? ''
				);
				operation.completed =
					rawIsFinal ||
					terminalMessage(response.status) ||
					!runtimeResponseIsActive(response) ||
					response.state === SessionTurnState.Waiting;
				operation.finalized = rawIsFinal;
				operation.status = rawIsFinal
					? messageStatus(raw?.status)
					: operation.completed
						? responseMessageStatus(response)
						: Status.InProgress;
				operation.error = raw?.error ?? response.error;
				this.currentOperation.set(operation.targetKey, operation);

				const messageID = response.messageID ?? raw?.id;
				if (messageID) {
					this.bindMessage(operation, messageID);
				}
				if (messageID || !operation.completed || response.text || response.thinking || response.error) {
					this.ensureOperationRow(operation);
					this.refreshOperationRow(operation);
				}
			}

			for (const app of this.apps.values()) {
				this.upsertAppRow(app);
			}

			sessionRuntimeDiagnostics.count('runtimeSessionHydrations');
			sessionRuntimeDiagnostics.trace('runtime.hydrated', {
				sessionID: this.sessionID,
				eventStreamID: snapshot.eventStreamID,
				eventSequence: snapshot.eventSequence,
				messageCount: this.conversation.messages.length,
				responseCount: this.responses.size,
				executionCount: this.executions.size,
				bufferedEventCount: buffered.length,
			});

			for (const item of buffered) {
				if (item.event.eventStreamID !== snapshot.eventStreamID) {
					// A read started after this observation supersedes the old
					// stream. A different stream observed during this read needs
					// one further affected-Session recovery.
					if (item.receivedAt > fence.receivedEvents) {
						this.buffer(item);
						this.requestResync('event-stream-changed');
					}
					continue;
				}

				if (item.event.eventSequence > snapshot.eventSequence) {
					this.acceptEvent(item);
				}
			}

			if (overflowedDuringRead) {
				this.requestResync('event-buffer-overflow');
			}
			if (invalidatedDuringRead) {
				this.requestResync(invalidatedDuringRead);
			}
		} finally {
			this.publishDepth -= 1;
			this.publish();
		}
	}

	public receive(event: SessionRuntimeEvent): void {
		if (this.destroyed || event.sessionID !== this.sessionID) {
			return;
		}

		this.receivedEvents += 1;
		sessionRuntimeDiagnostics.count('runtimeSessionEventsReceived');
		if (
			event.kind !== SessionRuntimeEventKind.ResponseTextDelta &&
			event.kind !== SessionRuntimeEventKind.ResponseThinkingDelta
		) {
			sessionRuntimeDiagnostics.trace(`runtime.event.${event.kind}`, {
				sessionID: event.sessionID,
				executionID: event.executionID,
				workItemID: event.workItemID,
				responseID: event.responseID,
				eventStreamID: event.eventStreamID,
				eventSequence: event.eventSequence,
				responseSequence: event.responseSequence,
			});
		}

		// Session IDs are durable identities. A confirmed deletion must not
		// wait behind an initial read or be resurrected by an older read.
		if (event.kind === SessionRuntimeEventKind.SessionDeleted) {
			this.markDeleted(event.at);
			this.publish();
			return;
		}

		this.acceptEvent({ event, receivedAt: this.receivedEvents });
	}

	public dispose(): void {
		if (this.destroyed) {
			return;
		}

		this.destroyed = true;
		this.hydrated = false;
		this.readState = UnifiedSessionReadState.Unavailable;
		this.needsResync = undefined;
		this.clearOperations();
		this.responseOperationFacts.clear();
		this.messageUsages.clear();
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionBufferedEvents', -this.bufferedEvents.length);
		this.bufferedEvents.length = 0;
		this.publish();
		this.listeners.clear();
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionStores', -1);
	}

	private responseKey(executionID: string, workItemID: string): string {
		return uiSessionResponseKey(this.sessionID, executionID, workItemID);
	}

	private responseOperationFactsForMessage(messageID: string) {
		const request = this.getResponseOperationFactsRequestForMessage(messageID);
		if (!request) {
			return undefined;
		}

		return this.responseOperationFacts.get(workflowResponseOperationFactsKey(request.target, request.operationID))
			?.operation;
	}

	private identityKey(targetKey: string, responseID: string): string {
		return JSON.stringify([targetKey, responseID]);
	}

	private indexResponseOperations(response: WorkflowResponsePresentation): void {
		const key = this.responseKey(response.executionID, response.workItemID);
		if (response.responseID) {
			this.responseKeyByOperationID.set(response.responseID, key);
		}
		for (const call of response.toolCalls ?? []) {
			this.responseKeyByOperationID.set(call.originOperationID, key);
		}
	}

	private acceptEvent(item: BufferedEvent): void {
		const event = item.event;
		if (this.readState === UnifiedSessionReadState.Deleted) {
			return;
		}
		if (!event.eventStreamID || !Number.isSafeInteger(event.eventSequence) || event.eventSequence <= 0) {
			this.requestResync('invalid-event');
			return;
		}
		if (!this.hydrated || this.reading || this.needsResync) {
			this.buffer(item);
			return;
		}
		if (event.eventStreamID !== this.eventStreamID) {
			this.buffer(item);
			this.requestResync('event-stream-changed');
			return;
		}
		if (event.eventSequence <= this.eventSequence) {
			sessionRuntimeDiagnostics.count('runtimeSessionCursorDuplicates');
			return;
		}
		if (event.eventSequence !== this.eventSequence + 1) {
			this.buffer(item);
			this.requestResync('event-sequence-gap');
			return;
		}

		this.eventSequence = event.eventSequence;
		this.sessionCursor = Math.max(this.sessionCursor, event.sessionEventSequence ?? 0);
		this.workflowCursor = Math.max(this.workflowCursor, event.sequence);

		if (event.kind === SessionRuntimeEventKind.ResyncRequired) {
			this.requestResync('backend-resync-required');
			return;
		}
		if (!this.applyConversationEpoch(event)) {
			this.buffer(item);
			this.requestResync('conversation-replaced');
			return;
		}

		let changed = this.applySessionState(event);

		if (event.execution) {
			const previous = this.executions.get(event.execution.executionID);
			if (previous && event.execution.revision < previous.revision) {
				sessionRuntimeDiagnostics.count('runtimeExecutionStateRegressions');
			} else if (!sameValue(previous, event.execution)) {
				this.executions.set(event.execution.executionID, event.execution);
				// An execution upsert replaces its action list, including removals.
				const id = event.execution.executionID;
				this.actions = this.actions.filter(action => action.executionID !== id);
				changed = true;
				sessionRuntimeDiagnostics.count('runtimeExecutionUpdates');
			}
		}

		if (event.activity) {
			const timelineItem: UnifiedTimelineItem = {
				kind: 'activity',
				occurredAtUnixMilli: Date.parse(event.activity.createdAt) || 0,
				tieBreaker: event.activity.id,
				activity: event.activity,
			};
			this.timeline.set(timelineKey(timelineItem), timelineItem);
			changed = true;
		}

		if (event.response) {
			changed = this.applyResponse(event.response, event.at) || changed;
		}

		if (event.messageOrigin) {
			this.applyMessageOrigin(event.messageOrigin);
			changed = true;
		}
		if (event.message && !this.suppressedMessageIDs.has(event.message.id)) {
			this.upsertConversationMessage(event.message, event.messageOrigin?.executionID ?? event.executionID);
			changed = true;
		}

		for (const app of event.apps ?? []) {
			if (!sameValue(this.apps.get(app.appInstanceID), app)) {
				this.apps.set(app.appInstanceID, app);
				this.upsertAppRow(app);
				changed = true;
			}
		}

		if (event.appToolResult) {
			this.upsertAppToolResult(event.appToolResult);
			changed = true;
		}

		if (
			event.kind === SessionRuntimeEventKind.ResponseTextDelta ||
			event.kind === SessionRuntimeEventKind.ResponseThinkingDelta
		) {
			const rowChanged = this.applyDelta(event);
			if (changed || rowChanged) {
				this.publish();
			}
			return;
		}

		if (event.kind === SessionRuntimeEventKind.ResponseCompleted) {
			this.applyCompletion(event);
			changed = true;
		}

		if (changed || event.kind === SessionRuntimeEventKind.RecoveryApplied) {
			this.publish();
		}
	}

	private createOperation(
		executionID: string,
		workItemID: string,
		responseID: string | undefined,
		at: string,
		provisional: boolean
	): ResponseOperation {
		const targetKey = this.responseKey(executionID, workItemID);
		const operation: ResponseOperation = {
			key: JSON.stringify([targetKey, responseID ?? `local-${++this.operationSerial}`]),
			targetKey,
			executionID,
			workItemID,
			responseID,
			source: new ResponseStreamSource(),
			startedAt: at,
			completed: false,
			finalized: false,
			provisional,
			suppressed: false,
		};
		this.operations.add(operation);
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionStreamSources', 1);

		if (responseID) {
			this.operationByIdentity.set(this.identityKey(targetKey, responseID), operation);
			this.responseKeyByOperationID.set(responseID, targetKey);
		}
		return operation;
	}

	private operationForEvent(event: SessionRuntimeEvent): ResponseOperation | undefined {
		if (!event.executionID || !event.workItemID) {
			this.requestResync('invalid-event');
			return undefined;
		}

		const key = this.responseKey(event.executionID, event.workItemID);
		const response = this.responses.get(key);
		const current = this.currentOperation.get(key);

		if (event.responseID) {
			const existing = this.operationByIdentity.get(this.identityKey(key, event.responseID));
			if (existing) {
				return existing;
			}

			const raw = [...this.rawMessages.values()].find(
				message => message.role === SessionMessageRole.Assistant && message.modelOperationID === event.responseID
			);
			if (raw && terminalMessage(raw.status)) {
				const historical = this.createOperation(
					event.executionID,
					event.workItemID,
					event.responseID,
					raw.createdAt,
					false
				);
				historical.source.replace(raw.text ?? '');
				historical.completed = true;
				historical.finalized = true;
				historical.status = messageStatus(raw.status);
				historical.error = raw.error;
				this.bindMessage(historical, raw.id);
				return historical;
			}

			const streamText =
				event.kind === SessionRuntimeEventKind.ResponseThinkingDelta
					? current?.source.getThinking()
					: current?.source.getText();
			const prefixMatches =
				!event.responseDelta ||
				event.responseDelta.byteOffset !== 0 ||
				!streamText ||
				streamText.startsWith(event.responseDelta.text);
			const completionMatches =
				!event.responseCompleted?.messageID ||
				!current?.messageID ||
				current.messageID.startsWith('runtime-response:') ||
				event.responseCompleted.messageID === current.messageID;
			const represented =
				event.responseSequence !== undefined && event.responseSequence <= (response?.responseSequence ?? 0);

			if (
				current?.provisional &&
				!current.responseID &&
				(!current.completed || (represented && current.messageID !== undefined)) &&
				prefixMatches &&
				completionMatches
			) {
				current.responseID = event.responseID;
				current.provisional = false;
				this.operationByIdentity.set(this.identityKey(key, event.responseID), current);
				this.responseKeyByOperationID.set(event.responseID, key);
				return current;
			}
		} else if (current && !current.completed) {
			return current;
		}

		const operation = this.createOperation(event.executionID, event.workItemID, event.responseID, event.at, false);
		const canBecomeCurrent =
			event.responseSequence === undefined || event.responseSequence >= (response?.responseSequence ?? 0);

		if (canBecomeCurrent) {
			if (current && !current.completed) {
				this.finishOperation(current, event.at, Status.Incomplete);
			}
			this.currentOperation.set(key, operation);
		}
		return operation;
	}

	private bindMessage(operation: ResponseOperation, messageID: string): void {
		const previousID = operation.messageID;
		if (previousID && previousID !== messageID) {
			if (!previousID.startsWith('runtime-response:')) {
				this.requestResync('invalid-event');
				return;
			}
			this.operationByMessage.delete(previousID);
			this.responseTiming.delete(previousID);
			this.removeUIMessage(previousID);
		}

		operation.messageID = messageID;
		this.operationByMessage.set(messageID, operation);
		this.executionByMessage.set(messageID, operation.executionID);
		this.responseTiming.set(messageID, {
			startedAt: operation.startedAt,
			finishedAt: operation.finishedAt,
		});
	}

	private ensureOperationRow(operation: ResponseOperation): boolean {
		if (operation.suppressed || (operation.messageID && this.uiMessages.has(operation.messageID))) {
			return false;
		}

		const id = operation.messageID ?? `runtime-response:${operation.key}`;
		this.bindMessage(operation, id);
		const response = this.responses.get(operation.targetKey);

		this.upsertUIMessage({
			id,
			createdAt: operation.startedAt,
			role: RoleEnum.Assistant,
			status: operation.status ?? (operation.completed ? Status.Completed : Status.InProgress),
			modelOperationID: operation.responseID ?? operation.key,
			uiContent: operation.source.getText(),
			uiReasoningContents: thinkingContents(operation.source.getThinking(), id),
			uiToolCalls: response ? this.projectCallsForOperation(response, operation.responseID, true) : undefined,
			error: operation.error,
		});
		return true;
	}

	private refreshOperationRow(operation: ResponseOperation): void {
		const id = operation.messageID;
		if (!id || operation.suppressed) {
			return;
		}

		const raw = this.rawMessages.get(id);
		const previous = this.uiMessages.get(id);
		const response = this.responses.get(operation.targetKey);
		if (raw) {
			this.upsertUIMessage(this.projectMessage(raw, previous, response));
		} else if (previous) {
			this.upsertUIMessage({
				...previous,
				status: operation.status ?? previous.status,
				modelOperationID: operation.responseID ?? previous.modelOperationID,
				uiContent: operation.source.getText(),
				uiReasoningContents: thinkingContents(operation.source.getThinking(), id),
				uiToolCalls: response
					? this.projectCallsForOperation(response, operation.responseID, true)
					: previous.uiToolCalls,
				error: operation.error,
			});
		}
	}

	private finishOperation(operation: ResponseOperation, at: string, status: Status, error?: OperationError): void {
		operation.completed = true;
		operation.status = status;
		operation.error = error ?? operation.error;
		operation.finishedAt ??= at;

		if (operation.messageID) {
			this.responseTiming.set(operation.messageID, {
				startedAt: operation.startedAt,
				finishedAt: operation.finishedAt,
			});
		}
		this.refreshOperationRow(operation);
	}

	private applyDelta(event: SessionRuntimeEvent): boolean {
		const delta = event.responseDelta;
		if (
			!delta ||
			typeof delta.text !== 'string' ||
			!Number.isSafeInteger(delta.byteOffset) ||
			delta.byteOffset < 0 ||
			!event.executionID ||
			!event.workItemID
		) {
			this.requestResync('invalid-response-delta');
			return false;
		}

		const key = this.responseKey(event.executionID, event.workItemID);
		const represented = this.responses.get(key);
		const coveredByNewerResponse =
			represented !== undefined &&
			event.responseSequence !== undefined &&
			(event.responseSequence < represented.responseSequence ||
				(event.responseSequence === represented.responseSequence &&
					event.responseID !== undefined &&
					represented.responseID !== undefined &&
					event.responseID !== represented.responseID));
		if (coveredByNewerResponse) {
			return false;
		}

		if (!this.responses.has(key)) {
			this.responses.set(key, {
				executionID: event.executionID,
				workItemID: event.workItemID,
				revision: 0,
				responseSequence: event.responseSequence ?? 0,
				state: SessionTurnState.Running,
				continuation: { revision: 0 },
			});
		}

		const operation = this.operationForEvent(event);
		if (!operation || operation.completed || operation.suppressed) {
			return false;
		}
		if (this.currentOperation.get(key) === operation) {
			this.announced.delete(key);
		}

		const result =
			event.kind === SessionRuntimeEventKind.ResponseTextDelta
				? operation.source.appendText(delta.byteOffset, delta.text)
				: operation.source.appendThinking(delta.byteOffset, delta.text);

		if (result === 'invalid') {
			this.requestResync('invalid-response-delta');
		} else if (result === 'unchanged') {
			sessionRuntimeDiagnostics.count('runtimeResponseDeltaDuplicates');
		} else if (result === 'buffered') {
			sessionRuntimeDiagnostics.count('runtimeResponseDeltaChunksBuffered');
		}

		sessionRuntimeDiagnostics.count(
			event.kind === SessionRuntimeEventKind.ResponseTextDelta
				? 'runtimeResponseTextDeltas'
				: 'runtimeResponseThinkingDeltas'
		);

		return this.currentOperation.get(key) === operation ? this.ensureOperationRow(operation) : false;
	}

	private applyCompletion(event: SessionRuntimeEvent): void {
		const completed = event.responseCompleted;
		if (!completed || typeof completed.text !== 'string') {
			this.requestResync('invalid-event');
			return;
		}

		const operation = this.operationForEvent(event);
		if (!operation) {
			return;
		}
		if (operation.suppressed || (completed.messageID && this.suppressedMessageIDs.has(completed.messageID))) {
			return;
		}

		const id = completed.messageID ?? operation.messageID ?? `runtime-response:${operation.key}`;
		const status = completed.messageStatus
			? messageStatus(completed.messageStatus)
			: completed.error
				? Status.Failed
				: completed.usable
					? Status.Completed
					: Status.Incomplete;

		operation.source.replace(completed.text, completed.thinking ?? '');
		operation.completed = true;
		operation.finalized = true;
		operation.status = status;
		operation.error = completed.error;
		operation.finishedAt = event.at;
		this.bindMessage(operation, id);
		const operationID = event.responseID ?? operation.responseID;
		if (operationID) {
			this.setMessageUsage(id, operationID, completed.usage);
		}

		if (
			this.currentOperation.get(operation.targetKey) === operation ||
			!this.currentOperation.has(operation.targetKey)
		) {
			if (completed.toolCallIDs?.length) {
				this.announced.set(operation.targetKey, {
					executionID: operation.executionID,
					workItemID: operation.workItemID,
					ids: [...completed.toolCallIDs],
				});
			} else {
				this.announced.delete(operation.targetKey);
			}
		}

		// ResponseCompleted finalizes the stream only. The backend emits the
		// durable assistant message separately through event.message. Keep a
		// transient operation row visible until that upsert arrives, but do not
		// manufacture a durable history message or timeline item here.
		this.ensureOperationRow(operation);
		this.refreshOperationRow(operation);
		sessionRuntimeDiagnostics.count('runtimeResponseCompleted');
	}

	private applyResponse(response: WorkflowResponsePresentation, at: string): boolean {
		const key = this.responseKey(response.executionID, response.workItemID);
		const previous = this.responses.get(key);
		if (previous && (response.revision < previous.revision || response.responseSequence < previous.responseSequence)) {
			sessionRuntimeDiagnostics.count('runtimeResponseStateRegressions');
			return false;
		}
		if (sameValue(previous, response)) {
			sessionRuntimeDiagnostics.count('runtimeResponseCursorDuplicates');
			return false;
		}

		this.responses.set(key, response);
		this.indexResponseOperations(response);
		sessionRuntimeDiagnostics.count('runtimeResponseStateUpdates');
		if (response.messageID && response.responseID) {
			this.setMessageUsage(response.messageID, response.responseID, response.usage);
		}

		let operation = response.messageID ? this.operationByMessage.get(response.messageID) : undefined;
		const current = this.currentOperation.get(key);
		operation ??= current;

		if (
			operation &&
			response.messageID &&
			operation.messageID &&
			operation.messageID !== response.messageID &&
			!operation.messageID.startsWith('runtime-response:')
		) {
			operation = undefined;
		}
		if (operation && response.responseID && operation.responseID && operation.responseID !== response.responseID) {
			operation = undefined;
		}

		if (!operation && (response.messageID || runtimeResponseIsGenerating(response) || response.error)) {
			const raw = response.messageID ? this.rawMessages.get(response.messageID) : undefined;
			const responseID = response.responseID ?? raw?.modelOperationID;
			operation = this.createOperation(
				response.executionID,
				response.workItemID,
				responseID,
				raw?.createdAt || at,
				responseID === undefined
			);
			operation.source.replace(response.text ?? raw?.text ?? '', response.thinking ?? '');

			if (current && !current.completed) {
				this.finishOperation(current, at, Status.Incomplete);
			}
			this.currentOperation.set(key, operation);
		}

		if (!operation) {
			return true;
		}

		if (response.messageID && operation.messageID !== response.messageID) {
			this.bindMessage(operation, response.messageID);
		}

		if (!operation.finalized && !runtimeResponseIsGenerating(response)) {
			if (response.text !== undefined) {
				// A paused state read can trail deltas already applied locally.
				if (
					response.state !== SessionTurnState.Paused ||
					new TextEncoder().encode(response.text).length >= new TextEncoder().encode(operation.source.getText()).length
				) {
					operation.source.replace(response.text, response.thinking ?? operation.source.getThinking());
				}
			} else if (response.thinking !== undefined) {
				operation.source.replace(operation.source.getText(), response.thinking);
			}

			if (!runtimeResponseIsActive(response) || response.state === SessionTurnState.Waiting) {
				this.finishOperation(operation, at, responseMessageStatus(response), response.error);
			}
		}

		this.ensureOperationRow(operation);
		this.refreshOperationRow(operation);
		return true;
	}

	private discardOperation(operation: ResponseOperation): void {
		if (!this.operations.delete(operation)) {
			return;
		}

		operation.source.dispose();
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionStreamSources', -1);

		if (operation.responseID) {
			const key = this.identityKey(operation.targetKey, operation.responseID);
			if (this.operationByIdentity.get(key) === operation) {
				this.operationByIdentity.delete(key);
			}
		}
		if (this.currentOperation.get(operation.targetKey) === operation) {
			this.currentOperation.delete(operation.targetKey);
		}
		if (operation.messageID) {
			if (this.operationByMessage.get(operation.messageID) === operation) {
				this.operationByMessage.delete(operation.messageID);
			}
			this.responseTiming.delete(operation.messageID);
		}
	}

	private discardExecutionState(executionIDs: ReadonlySet<string>): void {
		if (executionIDs.size === 0) {
			return;
		}

		const responseKeys = new Set<string>();
		for (const [key, response] of this.responses) {
			if (executionIDs.has(response.executionID)) {
				this.responses.delete(key);
				responseKeys.add(key);
			}
		}
		for (const [operationID, targetKey] of this.responseKeyByOperationID) {
			if (responseKeys.has(targetKey)) {
				this.responseKeyByOperationID.delete(operationID);
			}
		}
		for (const operation of this.operations) {
			if (executionIDs.has(operation.executionID)) {
				this.discardOperation(operation);
			}
		}
		for (const executionID of executionIDs) {
			this.executions.delete(executionID);
		}

		const appInstanceIDs = new Set<string>();
		for (const [appInstanceID, app] of this.apps) {
			if (executionIDs.has(app.executionID)) {
				this.apps.delete(appInstanceID);
				appInstanceIDs.add(appInstanceID);
			}
		}
		for (const [key, result] of this.appResults) {
			if (appInstanceIDs.has(result.appInstanceID)) {
				this.appResults.delete(key);
			}
		}
		for (const [key, facts] of this.responseOperationFacts) {
			if (executionIDs.has(facts.executionID)) {
				this.responseOperationFacts.delete(key);
			}
		}
		for (const [key, hint] of this.announced) {
			if (executionIDs.has(hint.executionID)) {
				this.announced.delete(key);
			}
		}
		for (const [messageID, origin] of this.messageOrigins) {
			if (executionIDs.has(origin.executionID)) {
				this.messageOrigins.delete(messageID);
			}
		}
		for (const [messageID, executionID] of this.executionByMessage) {
			if (executionIDs.has(executionID)) {
				this.executionByMessage.delete(messageID);
			}
		}
		for (const [key, item] of this.timeline) {
			if (item.activity?.executionID && executionIDs.has(item.activity.executionID)) {
				this.timeline.delete(key);
			}
		}
		this.actions = this.actions.filter(action => !action.executionID || !executionIDs.has(action.executionID));
	}

	private applyConversationEpoch(event: SessionRuntimeEvent): boolean {
		const next = event.session.conversationEpoch;
		const replacementID =
			event.replacementMessageID ??
			event.execution?.replacementMessageID ??
			(event.session.foregroundExecutionID
				? this.executions.get(event.session.foregroundExecutionID)?.replacementMessageID
				: undefined);

		if (!replacementID) {
			return (
				event.kind !== SessionRuntimeEventKind.ConversationReplaced &&
				(this.conversationEpoch === undefined || next <= this.conversationEpoch)
			);
		}
		if (this.conversationEpoch !== undefined && next < this.conversationEpoch) {
			return true;
		}

		const index = this.conversation.messages.findIndex(message => message.id === replacementID);
		if (index < 0) {
			return false;
		}

		const removed = this.conversation.messages.slice(index);
		const discardedExecutionIDs = new Set<string>();
		const discardedOperations = new Set<ResponseOperation>();
		const previousForegroundExecutionID = this.foregroundExecutionID;

		if (previousForegroundExecutionID && previousForegroundExecutionID !== event.session.foregroundExecutionID) {
			discardedExecutionIDs.add(previousForegroundExecutionID);
		}

		for (const message of removed) {
			this.suppressedMessageIDs.add(message.id);

			const operation = this.operationByMessage.get(message.id);
			if (operation) {
				discardedOperations.add(operation);
				discardedExecutionIDs.add(operation.executionID);
			}

			const executionID = this.executionByMessage.get(message.id) ?? this.messageOrigins.get(message.id)?.executionID;
			if (executionID) {
				discardedExecutionIDs.add(executionID);
			}

			this.rawMessages.delete(message.id);
			this.timeline.delete(`message:${message.id}`);
			this.executionByMessage.delete(message.id);
			this.messageOrigins.delete(message.id);
			this.responseTiming.delete(message.id);
			this.messageUsages.delete(message.id);
		}

		this.discardExecutionState(discardedExecutionIDs);
		for (const operation of discardedOperations) {
			this.discardOperation(operation);
		}
		this.replaceMessages(this.conversation.messages.slice(0, index));
		return true;
	}

	private applySessionState(event: SessionRuntimeEvent): boolean {
		const state = event.session;

		// Admission fences can invalidate controls without changing any text.
		let changed = false;

		if (state.revision >= this.sessionRevision) {
			if (state.owner !== undefined && state.owner !== this.owner) {
				this.owner = state.owner;
				changed = true;
			}

			const retainedPendingInput =
				state.hasPendingInput &&
				this.pendingInput !== undefined &&
				(state.pendingInputCommandID === undefined || this.pendingInput.commandID === state.pendingInputCommandID) &&
				(state.pendingInputUpdatedAt === undefined || this.pendingInput.updatedAt === state.pendingInputUpdatedAt)
					? this.pendingInput
					: undefined;
			const pendingInputCommandID = state.hasPendingInput
				? (state.pendingInputCommandID ?? retainedPendingInput?.commandID)
				: undefined;
			const pendingInputUpdatedAt = state.hasPendingInput
				? (state.pendingInputUpdatedAt ?? retainedPendingInput?.updatedAt)
				: undefined;

			if (
				this.hasPendingInput !== state.hasPendingInput ||
				this.pendingInput !== retainedPendingInput ||
				this.pendingInputCommandID !== pendingInputCommandID ||
				this.pendingInputUpdatedAt !== pendingInputUpdatedAt
			) {
				this.hasPendingInput = state.hasPendingInput;
				this.pendingInput = retainedPendingInput;
				this.pendingInputCommandID = pendingInputCommandID;
				this.pendingInputUpdatedAt = pendingInputUpdatedAt;
				changed = true;
			}
		}

		if (state.revision >= this.sessionRevision) {
			this.sessionRevision = state.revision;
			if (state.title !== undefined && state.title !== this.title) {
				this.title = state.title;
				this.conversation = { ...this.conversation, title: this.title };
				changed = true;
			}

			if (state.composerConfiguration) {
				const key = JSON.stringify(state.composerConfiguration.configuration);
				if (key !== this.composerConfigurationKey) {
					this.composerConfigurationKey = key;
					this.composerConfiguration = structuredClone(state.composerConfiguration.configuration);
					this.composerConfigurationVersion += 1;
					sessionRuntimeDiagnostics.count('runtimeComposerConfigurationUpdates');
					changed = true;
				}
			}
		}

		if (state.workflowRevision >= this.workflowRevision) {
			const nextReadState = state.closing
				? UnifiedSessionReadState.Closing
				: state.initialization
					? UnifiedSessionReadState.Initializing
					: UnifiedSessionReadState.Available;

			changed =
				this.foregroundExecutionID !== state.foregroundExecutionID ||
				!sameValue(this.selection, state.selection) ||
				!sameValue(this.closing, state.closing) ||
				this.readState !== nextReadState ||
				changed;
			this.workflowRevision = state.workflowRevision;
			this.selection = state.selection;
			this.foregroundExecutionID = state.foregroundExecutionID;
			this.closing = state.closing;
			this.readState = nextReadState;
		}

		if (
			this.conversationEpoch === undefined ||
			state.conversationEpoch > this.conversationEpoch ||
			(state.conversationEpoch === this.conversationEpoch &&
				state.conversationRevision >= (this.conversationRevision ?? 0))
		) {
			this.conversationEpoch = state.conversationEpoch;
			this.conversationRevision = state.conversationRevision;
		}

		if (!sameValue(this.conversationBoundary, state.conversationBoundary)) {
			this.conversationBoundary = structuredClone(state.conversationBoundary);
			changed = true;
		}
		return changed;
	}

	private setMessageUsage(messageID: string, operationID: string, usage: InferenceUsage | undefined): void {
		const previous = this.messageUsages.get(messageID);
		if (previous?.operationID === operationID && sameValue(previous.usage, usage)) {
			return;
		}

		this.messageUsages.set(messageID, { operationID, usage });

		const message = this.rawMessages.get(messageID);
		if (message) {
			this.upsertUIMessage(this.projectMessage(message, this.uiMessages.get(messageID)));
		}
	}

	private applyMessageOrigin(origin: WorkflowMessageOrigin): void {
		this.messageOrigins.set(origin.messageID, origin);
		this.executionByMessage.set(origin.messageID, origin.executionID);

		if (origin.responseID && origin.workItemID) {
			this.responseKeyByOperationID.set(origin.responseID, this.responseKey(origin.executionID, origin.workItemID));
		}
	}

	private projectCallsForOperation(
		response: WorkflowResponsePresentation,
		operationID: string | undefined,
		currentFallback: boolean
	) {
		const calls = operationID
			? (response.toolCalls ?? []).filter(call => call.originOperationID === operationID)
			: currentFallback
				? (response.toolCalls ?? [])
				: [];

		return calls.map(call => projectRuntimeToolCall(call));
	}

	private projectMessage(
		message: ConversationMessage,
		previous?: UIConversationMessage,
		response = this.getResponseForMessage(message.id)
	): UIConversationMessage {
		const operation = this.operationByMessage.get(message.id);
		const responseOperationID = response?.messageID === message.id ? response.responseID : undefined;
		const operationID =
			operation?.responseID ??
			message.modelOperationID ??
			this.messageOrigins.get(message.id)?.responseID ??
			responseOperationID;
		const operationFacts = this.responseOperationFactsForMessage(message.id);
		const previousFacts = previous?.operationFacts;
		const preservePreviousFacts = previousFacts?.operationID === operationID;
		let previousForMessage = previous;

		if (previousFacts && !preservePreviousFacts) {
			const {
				operationFacts: _operationFacts,
				operationResolution: _operationResolution,
				usage: _usage,
				...withoutStaleOperationFacts
			} = previous;
			previousForMessage = withoutStaleOperationFacts;
		}

		const recordedOperation = operationFacts ?? (preservePreviousFacts ? previousFacts : undefined);
		const messageUsage = this.messageUsages.get(message.id);
		const usage =
			messageUsage && messageUsage?.operationID === operationID ? messageUsage.usage : recordedOperation?.usage;
		const useStream = operation !== undefined && (operation.completed || response?.state === SessionTurnState.Paused);
		const toolOutputs = (message.toolResults ?? []).map(result => {
			const call = response?.toolCalls?.find(candidate => candidate.id === result.callID);
			return projectRuntimeToolResult(result, call);
		});

		const { usage: _previousUsage, ...previousWithoutUsage } = previousForMessage ?? {};

		return {
			...previousWithoutUsage,
			id: message.id,
			createdAt: message.createdAt,
			role: messageRole(message.role),
			status:
				operation?.status ??
				(message.status !== undefined
					? messageStatus(message.status)
					: response && response.messageID === message.id && runtimeResponseIsGenerating(response)
						? Status.InProgress
						: Status.Completed),
			modelOperationID: operationID ?? previous?.modelOperationID,
			attachmentHandles: message.attachments,
			appContextUpdates: message.appContext,
			...(recordedOperation
				? {
						operationFacts: recordedOperation,
						operationResolution: recordedOperation.resolution,
					}
				: {}),
			...(usage === undefined ? {} : { usage }),
			error: recordedOperation?.error ?? operation?.error ?? message.error,
			uiContent: useStream ? operation.source.getText() : (message.text ?? previous?.uiContent ?? ''),
			uiReasoningContents: useStream
				? thinkingContents(operation.source.getThinking(), message.id)
				: response?.messageID === message.id
					? (thinkingContents(response.thinking, message.id) ?? previous?.uiReasoningContents)
					: previous?.uiReasoningContents,
			uiToolCalls: response
				? this.projectCallsForOperation(response, operationID, response.messageID === message.id)
				: previous?.uiToolCalls,
			uiToolOutputs: toolOutputs.length > 0 ? toolOutputs : previous?.uiToolOutputs,
		};
	}

	private putMessageTimeline(message: ConversationMessage, beforeOperation?: ResponseOperation): void {
		const previous = this.timeline.get(`message:${message.id}`);
		const anchorTime = beforeOperation ? Date.parse(beforeOperation.startedAt) : Number.NaN;
		const hasCausalAnchor = Number.isFinite(anchorTime);

		this.timeline.set(`message:${message.id}`, {
			kind: 'message',
			occurredAtUnixMilli:
				previous?.occurredAtUnixMilli ??
				(hasCausalAnchor ? Math.max(0, anchorTime - 1) : Date.parse(message.createdAt) || 0),
			tieBreaker: previous?.tieBreaker ?? (hasCausalAnchor ? `\u0000${message.id}` : message.id),
			message,
		});
	}

	private activeOperationForInputMessage(messageID: string): ResponseOperation | undefined {
		const origin = this.messageOrigins.get(messageID);
		if (!origin?.workItemID) {
			return undefined;
		}

		const operation = this.currentOperation.get(this.responseKey(origin.executionID, origin.workItemID));
		return operation && !operation.completed && !operation.suppressed ? operation : undefined;
	}

	private upsertConversationMessage(message: ConversationMessage, executionID?: string): void {
		const previousRaw = this.rawMessages.get(message.id);
		const activeOperation =
			message.role === SessionMessageRole.User ? this.activeOperationForInputMessage(message.id) : undefined;

		this.rawMessages.set(message.id, message);
		if (executionID) {
			this.executionByMessage.set(message.id, executionID);
		}

		let operation = this.operationByMessage.get(message.id);
		if (!operation && message.role === SessionMessageRole.Assistant && message.modelOperationID) {
			operation = [...this.operations].find(candidate => candidate.responseID === message.modelOperationID);
		}

		if (operation && !operation.suppressed) {
			this.bindMessage(operation, message.id);
			if (!operation.finalized && terminalMessage(message.status)) {
				operation.source.replace(message.text ?? operation.source.getText(), operation.source.getThinking());
				operation.completed = true;
				operation.finalized = true;
				operation.status = messageStatus(message.status);
				operation.error = message.error;
			}
		}

		// A repeated Base message can trail the responseCompleted delivery.
		// The operation's final streams and status remain authoritative.
		const previous = this.uiMessages.get(message.id);
		this.upsertUIMessage(this.projectMessage(message, previous), activeOperation?.messageID);
		this.putMessageTimeline(message, activeOperation);

		for (const app of this.apps.values()) {
			if (
				message.toolResults?.some(
					result => result.appInstanceID === app.appInstanceID || result.callID === app.originToolCallID
				)
			) {
				this.upsertAppRow(app);
			}
		}

		if (!sameValue(previousRaw, message)) {
			sessionRuntimeDiagnostics.count('runtimeConversationMessageUpserts');
		}
	}

	private upsertAppToolResult(result: WorkflowResponseAppToolResult): void {
		const key = result.resultID
			? JSON.stringify([result.appInstanceID, result.resultID])
			: JSON.stringify([result.appInstanceID, result.toolCallID]);
		this.appResults.delete(key);
		this.appResults.set(key, result);

		while (this.appResults.size > MAX_APP_RESULTS) {
			const oldest = this.appResults.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			this.appResults.delete(oldest);
		}

		const app = this.apps.get(result.appInstanceID);
		if (app && app.originToolCallID === result.toolCallID) {
			this.upsertAppRow(app);
		}
		sessionRuntimeDiagnostics.count('runtimeAppToolResultUpserts');
	}

	private upsertAppRow(app: WorkflowResponseAppPresentation): void {
		const response = this.getResponse(app.executionID, app.workItemID);
		const call = response?.toolCalls?.find(candidate => candidate.id === app.originToolCallID);
		const result = [...this.appResults.values()].findLast(
			candidate => candidate.appInstanceID === app.appInstanceID && candidate.toolCallID === app.originToolCallID
		);

		const appFields = {
			mcpApp: {
				resourceUri: app.resourceURI,
				allowAppInitiatedToolCalls: app.allowAppInitiatedToolCalls,
				requireApprovalForOpenLink: app.requireApprovalForOpenLink,
				requireApprovalForContextUpdates: app.requireApprovalForContextUpdates,
				...(result
					? {
							content: result.content,
							structuredContent: result.structuredContent,
							isError: result.isError,
						}
					: {}),
			},
			sessionApp: {
				sessionID: this.sessionID,
				executionID: app.executionID,
				workItemID: app.workItemID,
				appInstanceID: app.appInstanceID,
				serverID: app.serverID,
				resourceURI: app.resourceURI,
				available: app.available,
				unavailableReason: app.unavailableReason,
			},
		};

		const owner = [...this.rawMessages.values()].find(message =>
			message.toolResults?.some(
				toolResult => toolResult.appInstanceID === app.appInstanceID || toolResult.callID === app.originToolCallID
			)
		);
		const ownerRow = owner ? this.uiMessages.get(owner.id) : undefined;

		if (ownerRow?.uiToolOutputs?.some(output => output.callID === app.originToolCallID)) {
			this.removeUIMessage(`runtime-app:${app.appInstanceID}`);
			this.upsertUIMessage({
				...ownerRow,
				uiToolOutputs: ownerRow.uiToolOutputs.map(output =>
					output.callID === app.originToolCallID
						? {
								...output,
								...appFields,
								mcpApp: { ...output.mcpApp, ...appFields.mcpApp },
							}
						: output
				),
			});
			this.executionByMessage.set(ownerRow.id, app.executionID);
			return;
		}

		const output: UIToolOutput = {
			id: `runtime-app-output:${app.appInstanceID}`,
			callID: app.originToolCallID,
			name: call?.name ?? 'Tool',
			displayName: call?.displayName ?? 'MCP App',
			appToolName: call?.name ?? 'Tool',
			type: toolStoreChoiceTypeFromInference(call?.type ?? ToolType.Function),
			choiceID: call?.choiceID ?? '',
			summary: 'MCP App',
			arguments: call
				? typeof call.arguments === 'string'
					? call.arguments
					: JSON.stringify(call.arguments ?? {})
				: undefined,
			...appFields,
		};

		const id = `runtime-app:${app.appInstanceID}`;
		this.executionByMessage.set(id, app.executionID);
		this.upsertUIMessage({
			id,
			createdAt: app.createdAt,
			role: RoleEnum.Tool,
			status: Status.Completed,
			uiContent: '',
			uiToolOutputs: [output],
		});
	}

	private replaceMessages(messages: UIConversationMessage[]): void {
		this.uiMessages.clear();
		this.messageIndexes.clear();
		messages.forEach((message, index) => {
			this.uiMessages.set(message.id, message);
			this.messageIndexes.set(message.id, index);
		});
		this.conversation = { ...this.conversation, messages };
	}

	private removeUIMessage(messageID: string): void {
		if (!this.uiMessages.has(messageID)) {
			return;
		}
		this.replaceMessages(this.conversation.messages.filter(message => message.id !== messageID));
	}

	private upsertUIMessage(next: UIConversationMessage, beforeMessageID?: string): void {
		const previous = this.uiMessages.get(next.id);
		if (previous === next) {
			return;
		}

		const index = this.messageIndexes.get(next.id);
		const messages = [...this.conversation.messages];
		if (index === undefined) {
			const beforeIndex = beforeMessageID === undefined ? undefined : this.messageIndexes.get(beforeMessageID);
			if (beforeIndex !== undefined) {
				messages.splice(beforeIndex, 0, next);
				this.replaceMessages(messages);
				return;
			}
			this.messageIndexes.set(next.id, messages.length);
			messages.push(next);
		} else {
			messages[index] = next;
		}
		this.uiMessages.set(next.id, next);
		this.conversation = { ...this.conversation, messages };
	}

	private buffer(item: BufferedEvent): void {
		if (this.bufferedEvents.length >= MAX_BUFFERED_EVENTS) {
			sessionRuntimeDiagnostics.changeGauge('runtimeSessionBufferedEvents', -this.bufferedEvents.length);
			this.bufferedEvents.length = 0;
			this.lastOverflowAt = item.receivedAt;
		}

		this.bufferedEvents.push(item);
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionBufferedEvents', 1);
		sessionRuntimeDiagnostics.count('runtimeSessionEventsBuffered');
	}

	private markDeleted(at: string): void {
		this.reading = false;
		this.readState = UnifiedSessionReadState.Deleted;
		this.needsResync = undefined;
		sessionRuntimeDiagnostics.changeGauge('runtimeSessionBufferedEvents', -this.bufferedEvents.length);
		this.bufferedEvents.length = 0;

		for (const operation of this.operations) {
			if (!operation.completed) {
				this.finishOperation(operation, at, Status.Cancelled);
			}
		}
	}

	private clearOperations(): void {
		for (const operation of this.operations) {
			operation.source.dispose();
			sessionRuntimeDiagnostics.changeGauge('runtimeSessionStreamSources', -1);
		}
		this.operations.clear();
		this.operationByIdentity.clear();
		this.currentOperation.clear();
		this.operationByMessage.clear();
		this.responseTiming.clear();
	}

	private publish(): void {
		if (this.publishDepth > 0) {
			return;
		}

		const streamingMessageIDs = new Set<string>();
		for (const operation of this.operations) {
			if (operation.messageID && this.isResponseBusyForMessage(operation.messageID)) {
				streamingMessageIDs.add(operation.messageID);
			}
		}

		const hasLiveWork =
			!this.destroyed &&
			this.readState !== UnifiedSessionReadState.Deleted &&
			this.readState !== UnifiedSessionReadState.Unavailable &&
			(streamingMessageIDs.size > 0 ||
				[...this.responses.values()].some(r => {
					return runtimeResponseIsGenerating(r);
				}) ||
				[...this.executions.values()].some(
					execution =>
						execution.state === WorkflowExecutionState.Queued ||
						execution.state === WorkflowExecutionState.Cancelling ||
						execution.progress.runningWorkItems > 0
				));

		for (const [key, hint] of this.announced) {
			const r = this.responses.get(key);
			if (
				r &&
				(!runtimeResponseIsActive(r) ||
					(!runtimeResponseIsGenerating(r) && hint.ids.every(id => r.toolCalls?.some(c => c.id === id))))
			) {
				this.announced.delete(key);
			}
		}

		const finishedModelResponses = new Set<string>();
		for (const [key, operation] of this.currentOperation) {
			const r = this.responses.get(key);
			if (
				r &&
				operation.completed &&
				!operation.suppressed &&
				(operation.finalized || terminalMessage(r.status)) &&
				(!r.responseID || operation.responseID === r.responseID) &&
				(!r.messageID || operation.messageID === r.messageID)
			) {
				finishedModelResponses.add(key);
			}
		}

		this.snapshot = {
			finishedModelResponses,
			completedCallHints: [...this.announced.values()],
			sessionID: this.sessionID,
			hydrated: this.hydrated,
			readState: this.readState,
			title: this.title,
			...(this.owner === undefined ? {} : { owner: this.owner }),
			...(this.pendingInput === undefined ? {} : { pendingInput: this.pendingInput }),
			hasPendingInput: this.hasPendingInput,
			...(this.pendingInputCommandID === undefined ? {} : { pendingInputCommandID: this.pendingInputCommandID }),
			...(this.pendingInputUpdatedAt === undefined ? {} : { pendingInputUpdatedAt: this.pendingInputUpdatedAt }),
			conversation: this.conversation,
			composerConfiguration: this.composerConfiguration,
			composerConfigurationVersion: this.composerConfigurationVersion,
			sessionRevision: this.sessionRevision,
			workflowRevision: this.workflowRevision,
			conversationRevision: this.conversationRevision,
			conversationEpoch: this.conversationEpoch,
			...(this.conversationBoundary ? { conversationBoundary: structuredClone(this.conversationBoundary) } : {}),
			sessionEventSequence: this.sessionCursor,
			workflowEventSequence: this.workflowCursor,
			eventStreamID: this.eventStreamID,
			eventSequence: this.eventSequence,
			selection: this.selection,
			foregroundExecutionID: this.foregroundExecutionID,
			closing: this.closing,
			responses: [...this.responses.values()],
			executions: [...this.executions.values()],
			apps: [...this.apps.values()],
			actions: this.actions,
			waitRelations: this.waitRelations,
			timeline: [...this.timeline.values()],
			triggers: this.triggers,
			destinationPreferences: this.destinationPreferences,
			streamingMessageIDs,
			responseTimingByMessageID: new Map(this.responseTiming),
			hasLiveWork,
			...(this.needsResync ? { needsResync: this.needsResync } : {}),
		};

		sessionRuntimeDiagnostics.count('runtimeSessionStorePublishes');
		for (const listener of this.listeners) {
			try {
				listener();
			} catch (error) {
				sessionRuntimeDiagnostics.count('runtimeSessionListenerFailures');
				sessionRuntimeDiagnostics.reportError('runtime.store.listener.failed', error, { sessionID: this.sessionID });
			}
		}
	}
}

export function useSessionRuntimeSnapshot(store: SessionRuntimeStore | undefined): SessionRuntimeView {
	return useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.getSnapshot ?? emptySnapshot, emptySnapshot);
}
