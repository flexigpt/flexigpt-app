import { useSyncExternalStore } from 'react';

import { changeChatDebugGauge, countChatDebugEvent } from '@/lib/chat_debug_trace';
import { chatTrace } from '@/lib/chat_trace';
import { isRecord } from '@/lib/obj_utils';

import type { OutputUnion, ReasoningContent } from '@/appsdk/models/inference';
import type { ConversationMessage, SessionConfiguration } from '@/appsdk/sessions/base';
import type { SessionID } from '@/appsdk/sessions/base_core';
import type {
	SessionRuntimeEvent,
	SessionRuntimeExecutionPresentation,
	SessionRuntimeReadResult,
	SessionRuntimeResponsePresentation,
	SessionRuntimeSnapshot,
	SessionRuntimeTimelineItem,
} from '@/appsdk/sessions/session_runtime';
import type { UIConversation, UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type {
	WorkflowActionDescriptor,
	WorkflowClosing,
	WorkflowSelection,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/workflow';
import type { WorkflowDestinationPreferenceSet } from '@/appsdk/sessions/workflow_base';
import type { WorkflowResponseAppPresentation } from '@/appsdk/sessions/workflow_response';
import type { UIToolOutput } from '@/appsdk/tools/ui_tool';
import type { MessageStreamSource } from '@/chats/messages/message_stream_snapshot';
import { RoleEnum, Status, ToolType } from '@/appsdk/models/inference';
import { SessionMessageRole, SessionRuntimeEventKind, SessionTurnState } from '@/appsdk/sessions/base';
import { sessionResponseKey, SessionRuntimeReadState } from '@/appsdk/sessions/session_runtime';
import { WorkflowExecutionState } from '@/appsdk/sessions/workflow';
import { toolStoreChoiceTypeFromInference } from '@/appsdk/tools/tool';
import { deriveUIFieldsFromOutputUnion } from '@/chats/workflowsession/completion_output_projection';
import { decodeWorkflowSessionOpaqueJSON } from '@/chats/workflowsession/opaque_json';
import { ResponseStreamSource } from '@/chats/workflowsession/response_stream_source';
import {
	projectRuntimeToolCall,
	projectRuntimeToolResult,
	runtimeResponseIsActive,
	runtimeResponseIsGenerating,
	runtimeResponseTarget,
} from '@/chats/workflowsession/runtime_presentation';

const MAX_BUFFERED_EVENTS = 4096;

export type SessionRuntimeResyncReason =
	| 'event-stream-changed'
	| 'event-sequence-gap'
	| 'backend-resync-required'
	| 'invalid-event'
	| 'invalid-response-delta'
	| 'event-buffer-overflow'
	| 'conversation-replaced'
	| 'listener-failure'
	| 'explicit';

export interface SessionRuntimeResponseTiming {
	startedAt?: string;
	finishedAt?: string;
}

export interface SessionRuntimeCommandState {
	sessionRevision: number;
	workflowRevision: number;
	conversationRevision?: number;
	conversationEpoch?: number;
	lastMessageID?: string;
	selection?: WorkflowSelection;
	closing?: WorkflowClosing;
}

export interface SessionRuntimeView {
	sessionID: SessionID;
	hydrated: boolean;
	readState: SessionRuntimeReadState;
	title: string;
	conversation: UIConversation;
	composerConfiguration: SessionConfiguration;
	composerConfigurationVersion: number;
	sessionRevision: number;
	workflowRevision: number;
	conversationRevision?: number;
	conversationEpoch?: number;
	sessionEventSequence: number;
	workflowEventSequence: number;
	eventStreamID: string;
	eventSequence: number;
	selection?: WorkflowSelection;
	foregroundExecutionID?: string;
	closing?: WorkflowClosing;
	responses: readonly SessionRuntimeResponsePresentation[];
	executions: readonly SessionRuntimeExecutionPresentation[];
	apps: readonly WorkflowResponseAppPresentation[];
	actions: WorkflowActionDescriptor[];
	timeline: SessionRuntimeTimelineItem[];
	triggers: WorkflowTriggerRegistrationPresentation[];
	destinationPreferences: WorkflowDestinationPreferenceSet[];
	streamingMessageIDs: ReadonlySet<string>;
	responseTimingByMessageID: ReadonlyMap<string, SessionRuntimeResponseTiming>;
	hasLiveWork: boolean;
	needsResync?: SessionRuntimeResyncReason;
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
	provisional: boolean;
	suppressed: boolean;
}

function emptyView(sessionID = ''): SessionRuntimeView {
	return {
		sessionID,
		hydrated: false,
		readState: SessionRuntimeReadState.Initializing,
		title: '',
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

function thinkingContents(text: string | undefined, id: string): ReasoningContent[] | undefined {
	return text?.trim() ? [{ id: `runtime-thinking:${id}`, role: RoleEnum.Assistant, thinking: [text] }] : undefined;
}

function protocolOutputs(message: ConversationMessage): OutputUnion[] {
	return (message.protocolOutputs ?? []).flatMap(raw => {
		const decoded = decodeWorkflowSessionOpaqueJSON(raw);
		return isRecord(decoded) ? [decoded as unknown as OutputUnion] : [];
	});
}

function timelineKey(item: SessionRuntimeTimelineItem): string {
	return item.message
		? `message:${item.message.id}`
		: item.activity
			? `activity:${item.activity.id}`
			: `${item.kind}:${item.tieBreaker}`;
}

export class SessionRuntimeStore {
	private readonly listeners = new Set<() => void>();
	private readonly bufferedEvents: SessionRuntimeEvent[] = [];
	private readonly responses = new Map<string, SessionRuntimeResponsePresentation>();
	private readonly executions = new Map<string, SessionRuntimeExecutionPresentation>();
	private readonly apps = new Map<string, WorkflowResponseAppPresentation>();
	private readonly timeline = new Map<string, SessionRuntimeTimelineItem>();
	private readonly rawMessages = new Map<string, ConversationMessage>();
	private readonly operations = new Set<ResponseOperation>();
	private readonly operationByIdentity = new Map<string, ResponseOperation>();
	private readonly currentOperation = new Map<string, ResponseOperation>();
	private readonly operationByMessage = new Map<string, ResponseOperation>();
	private readonly responseTiming = new Map<string, SessionRuntimeResponseTiming>();
	private readonly suppressedMessageIDs = new Set<string>();

	private hydrated = false;
	private destroyed = false;
	private overflowed = false;
	private operationSerial = 0;
	private readState = SessionRuntimeReadState.Initializing;
	private eventStreamID = '';
	private eventSequence = 0;
	private sessionCursor = 0;
	private workflowCursor = 0;
	private sessionRevision = 0;
	private workflowRevision = 0;
	private conversationRevision: number | undefined;
	private conversationEpoch: number | undefined;
	private title = '';
	private conversation: UIConversation;
	private composerConfiguration: SessionConfiguration = {};
	private composerConfigurationKey = '{}';
	private composerConfigurationVersion = 0;
	private selection: WorkflowSelection | undefined;
	private foregroundExecutionID: string | undefined;
	private closing: WorkflowClosing | undefined;
	private actions: WorkflowActionDescriptor[] = [];
	private triggers: WorkflowTriggerRegistrationPresentation[] = [];
	private destinationPreferences: WorkflowDestinationPreferenceSet[] = [];
	private needsResync: SessionRuntimeResyncReason | undefined;
	private snapshot: SessionRuntimeView;

	constructor(public readonly sessionID: SessionID) {
		this.conversation = emptyView(sessionID).conversation;
		this.snapshot = emptyView(sessionID);
		changeChatDebugGauge('runtimeSessionStores', 1);
	}

	public readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	public readonly getSnapshot = (): SessionRuntimeView => this.snapshot;

	public getCommandState(): SessionRuntimeCommandState {
		return {
			sessionRevision: this.sessionRevision,
			workflowRevision: this.workflowRevision,
			conversationRevision: this.conversationRevision,
			conversationEpoch: this.conversationEpoch,
			lastMessageID: [...this.rawMessages.keys()].at(-1),
			selection: this.selection,
			closing: this.closing,
		};
	}

	public getRawConversationMessage(messageID: string): ConversationMessage | undefined {
		const message = this.rawMessages.get(messageID);
		return message ? structuredClone(message) : undefined;
	}

	public getExecution(executionID: string): SessionRuntimeExecutionPresentation | undefined {
		return this.executions.get(executionID);
	}

	public getResponse(executionID: string, workItemID: string): SessionRuntimeResponsePresentation | undefined {
		return this.responses.get(this.responseKey(executionID, workItemID));
	}

	public getResponseForMessage(messageID: string): SessionRuntimeResponsePresentation | undefined {
		const operation = this.operationByMessage.get(messageID);
		return operation
			? this.responses.get(operation.targetKey)
			: [...this.responses.values()].find(response => response.messageID === messageID);
	}

	public getExecutionIDForMessage(messageID: string): string | undefined {
		return (
			this.operationByMessage.get(messageID)?.executionID ??
			this.getResponseForMessage(messageID)?.executionID ??
			this.conversation.messages
				.find(message => message.id === messageID)
				?.uiToolOutputs?.find(output => output.sessionApp)?.sessionApp?.executionID
		);
	}

	public getMessageForResponse(executionID: string, workItemID: string): UIConversationMessage | undefined {
		const key = this.responseKey(executionID, workItemID);
		const id = this.currentOperation.get(key)?.messageID ?? this.responses.get(key)?.messageID;
		return id ? this.conversation.messages.find(message => message.id === id) : undefined;
	}

	public getStreamSourceForMessage(messageID: string): MessageStreamSource | undefined {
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
			this.readState !== SessionRuntimeReadState.Deleted
		);
	}

	/** Authoritative narrow feature read, not a receipt-derived update. */
	public replaceTriggerRegistrations(values: WorkflowTriggerRegistrationPresentation[]): void {
		if (this.destroyed) {
			return;
		}
		this.triggers = values;
		this.publish();
	}

	public applyReadResult(read: SessionRuntimeReadResult): void {
		if (read.snapshot) {
			this.hydrate(read.snapshot, read.state);
		} else if (!this.destroyed) {
			this.readState = read.state;
			this.publish();
		}
	}

	public requestResync(reason: SessionRuntimeResyncReason): void {
		if (this.destroyed || this.needsResync) {
			return;
		}
		this.needsResync = reason;
		countChatDebugEvent('runtimeSessionResyncRequests');
		if (reason === 'event-sequence-gap' || reason === 'event-stream-changed') {
			countChatDebugEvent('runtimeSessionCursorGaps');
		}
		chatTrace('runtime.resync.required', {
			sessionID: this.sessionID,
			reason,
			eventStreamID: this.eventStreamID,
			eventSequence: this.eventSequence,
		});
		this.publish();
	}

	public hydrate(snapshot: SessionRuntimeSnapshot, readState?: SessionRuntimeReadState): void {
		if (this.destroyed || snapshot.sessionID !== this.sessionID) {
			return;
		}
		if (!snapshot.eventStreamID || !Number.isSafeInteger(snapshot.eventSequence) || snapshot.eventSequence < 0) {
			throw new Error('The runtime Session read has an invalid event watermark.');
		}

		const buffered = this.bufferedEvents.splice(0);
		changeChatDebugGauge('runtimeSessionBufferedEvents', -buffered.length);
		const overflowed = this.overflowed;
		this.overflowed = false;
		this.clearOperations();
		this.suppressedMessageIDs.clear();

		this.hydrated = true;
		this.needsResync = undefined;
		this.eventStreamID = snapshot.eventStreamID;
		this.eventSequence = snapshot.eventSequence;
		this.sessionCursor = snapshot.sessionEventSequence;
		this.workflowCursor = snapshot.workflowEventSequence;
		this.sessionRevision = snapshot.sessionRevision;
		this.workflowRevision = snapshot.workflowRevision;
		this.conversationRevision = undefined;
		this.conversationEpoch = undefined;
		this.title = snapshot.title ?? snapshot.conversation.title ?? '';
		this.selection = snapshot.selection;
		this.foregroundExecutionID = snapshot.foregroundExecutionID;
		this.closing = snapshot.closing;
		this.readState =
			readState ??
			(snapshot.closing
				? SessionRuntimeReadState.Closing
				: snapshot.ready
					? SessionRuntimeReadState.Available
					: SessionRuntimeReadState.Initializing);
		this.composerConfiguration = structuredClone(snapshot.composerConfiguration.configuration);
		this.composerConfigurationKey = JSON.stringify(this.composerConfiguration);
		this.composerConfigurationVersion += 1;
		this.actions = snapshot.presentation.actions;
		this.triggers = snapshot.triggers ?? [];
		this.destinationPreferences = snapshot.destinationPreferences ?? [];

		this.responses.clear();
		for (const response of snapshot.presentation.responses) {
			this.responses.set(this.responseKey(response.executionID, response.workItemID), response);
		}
		this.executions.clear();
		for (const execution of snapshot.presentation.executions) {
			this.executions.set(execution.executionID, execution);
		}
		this.apps.clear();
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
			messages: snapshot.conversation.messages.map(message => this.projectMessage(message)),
		};

		for (const response of this.responses.values()) {
			const raw = response.messageID ? this.rawMessages.get(response.messageID) : undefined;
			const operation = this.createOperation(
				response.executionID,
				response.workItemID,
				raw?.modelOperationID,
				raw?.createdAt || snapshot.updatedAt,
				true
			);
			operation.source.replace(response.text ?? raw?.text ?? '', response.thinking ?? '');
			operation.completed =
				terminalMessage(raw?.status ?? response.status) ||
				!runtimeResponseIsActive(response) ||
				response.state === SessionTurnState.Waiting;
			this.currentOperation.set(operation.targetKey, operation);

			if (response.messageID) {
				this.bindMessage(operation, response.messageID);
				this.ensureOperationRow(operation);
			} else if (!operation.completed) {
				this.ensureOperationRow(operation);
			}
		}

		for (const app of this.apps.values()) {
			this.upsertAppRow(app);
		}

		countChatDebugEvent('runtimeSessionHydrations');
		chatTrace('runtime.hydrated', {
			sessionID: this.sessionID,
			eventStreamID: snapshot.eventStreamID,
			eventSequence: snapshot.eventSequence,
			messageCount: this.conversation.messages.length,
			responseCount: this.responses.size,
			executionCount: this.executions.size,
			bufferedEventCount: buffered.length,
		});
		this.publish();

		if (overflowed) {
			this.requestResync('event-buffer-overflow');
			return;
		}
		if (buffered.length > 0 && buffered.at(-1)?.eventStreamID !== snapshot.eventStreamID) {
			for (const event of buffered) {
				this.buffer(event);
			}
			this.requestResync('event-stream-changed');
			return;
		}

		for (const event of buffered) {
			if (event.eventStreamID === snapshot.eventStreamID && event.eventSequence > snapshot.eventSequence) {
				this.acceptEvent(event);
			}
		}
	}

	public receive(event: SessionRuntimeEvent): void {
		if (this.destroyed || event.sessionID !== this.sessionID) {
			return;
		}
		countChatDebugEvent('runtimeSessionEventsReceived');
		chatTrace(`runtime.event.${event.kind}`, {
			sessionID: event.sessionID,
			executionID: event.executionID,
			workItemID: event.workItemID,
			responseID: event.responseID,
			eventStreamID: event.eventStreamID,
			eventSequence: event.eventSequence,
			responseSequence: event.responseSequence,
			byteOffset: event.responseDelta?.byteOffset,
			deltaCharacters: event.responseDelta?.text.length,
		});
		this.acceptEvent(event);
	}

	public dispose(): void {
		if (this.destroyed) {
			return;
		}
		this.destroyed = true;
		this.clearOperations();
		changeChatDebugGauge('runtimeSessionBufferedEvents', -this.bufferedEvents.length);
		this.bufferedEvents.length = 0;
		this.listeners.clear();
		changeChatDebugGauge('runtimeSessionStores', -1);
	}

	private acceptEvent(event: SessionRuntimeEvent): void {
		if (!this.hydrated || this.needsResync) {
			this.buffer(event);
			return;
		}
		if (!event.eventStreamID || !Number.isSafeInteger(event.eventSequence) || event.eventSequence <= 0) {
			this.requestResync('invalid-event');
			return;
		}
		if (event.eventStreamID !== this.eventStreamID) {
			this.buffer(event);
			this.requestResync('event-stream-changed');
			return;
		}
		if (event.eventSequence <= this.eventSequence) {
			countChatDebugEvent('runtimeSessionCursorDuplicates');
			return;
		}
		if (event.eventSequence !== this.eventSequence + 1) {
			this.buffer(event);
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
			this.buffer(event);
			this.requestResync('conversation-replaced');
			return;
		}

		let changed = this.applySessionState(event);

		if (event.execution) {
			const previous = this.executions.get(event.execution.executionID);
			// Equal state cursors do not make a distinct event kind redundant.
			if (!previous || event.execution.revision >= previous.revision) {
				this.executions.set(event.execution.executionID, event.execution);
				changed = true;
				countChatDebugEvent('runtimeExecutionUpdates');
			}
		}
		if (event.activity) {
			const item: SessionRuntimeTimelineItem = {
				kind: 'activity',
				occurredAtUnixMilli: Date.parse(event.activity.createdAt) || 0,
				tieBreaker: event.activity.id,
				activity: event.activity,
			};
			this.timeline.set(timelineKey(item), item);
			changed = true;
		}
		if (event.response) {
			changed = this.applyResponse(event.response, event.at) || changed;
		}
		if (event.message && !this.suppressedMessageIDs.has(event.message.id)) {
			this.upsertConversationMessage(event.message);
			changed = true;
		}
		for (const app of event.apps ?? []) {
			this.apps.set(app.appInstanceID, app);
			this.upsertAppRow(app);
			changed = true;
		}

		if (event.kind === SessionRuntimeEventKind.SessionDeleted) {
			this.readState = SessionRuntimeReadState.Deleted;
			for (const operation of this.operations) {
				if (!operation.completed) {
					this.finishOperation(operation, event.at);
				}
			}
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
		}

		this.publish();
	}

	private responseKey(executionID: string, workItemID: string): string {
		return sessionResponseKey(this.sessionID, executionID, workItemID);
	}

	private identityKey(targetKey: string, responseID: string): string {
		return JSON.stringify([targetKey, responseID]);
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
			provisional,
			suppressed: false,
		};
		this.operations.add(operation);
		changeChatDebugGauge('runtimeSessionStreamSources', 1);
		if (responseID) {
			this.operationByIdentity.set(this.identityKey(targetKey, responseID), operation);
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
				event.responseCompleted.messageID === current.messageID;
			const representedCompletion =
				current?.completed === true &&
				event.responseSequence !== undefined &&
				event.responseSequence <= (response?.responseSequence ?? 0);

			if (
				current?.provisional &&
				!current.responseID &&
				(!current.completed || representedCompletion) &&
				prefixMatches &&
				completionMatches
			) {
				current.responseID = event.responseID;
				current.provisional = false;
				this.operationByIdentity.set(this.identityKey(key, event.responseID), current);
				return current;
			}
		} else if (current && !current.completed) {
			return current;
		}

		const operation = this.createOperation(event.executionID, event.workItemID, event.responseID, event.at, false);
		if (event.responseSequence === undefined || event.responseSequence >= (response?.responseSequence ?? 0)) {
			if (current && !current.completed) {
				this.finishOperation(current, event.at);
			}
			this.currentOperation.set(key, operation);
		}
		return operation;
	}

	private bindMessage(operation: ResponseOperation, messageID: string): void {
		const previousID = operation.messageID;
		if (previousID && previousID !== messageID) {
			this.operationByMessage.delete(previousID);
			this.responseTiming.delete(previousID);
			this.conversation = {
				...this.conversation,
				messages: this.conversation.messages.filter(message => message.id !== previousID),
			};
		}
		operation.messageID = messageID;
		this.operationByMessage.set(messageID, operation);
		this.responseTiming.set(messageID, {
			startedAt: operation.startedAt,
			finishedAt: operation.finishedAt,
		});
	}

	private actionsForResponse(response: SessionRuntimeResponsePresentation): WorkflowActionDescriptor[] {
		return [...this.actions, ...(this.executions.get(response.executionID)?.actions ?? [])].filter(
			action =>
				(!action.executionID || action.executionID === response.executionID) &&
				(!action.workItemID || action.workItemID === response.workItemID)
		);
	}

	private ensureOperationRow(operation: ResponseOperation): boolean {
		if (operation.suppressed) {
			return false;
		}
		if (operation.messageID && this.conversation.messages.some(message => message.id === operation.messageID)) {
			return false;
		}

		const id = operation.messageID ?? `runtime-response:${operation.key}`;
		this.bindMessage(operation, id);
		const response = this.responses.get(operation.targetKey);
		this.upsertUIMessage({
			id,
			createdAt: operation.startedAt,
			role: RoleEnum.Assistant,
			status: operation.completed ? messageStatus(response?.status) : Status.InProgress,
			modelOperationID: operation.responseID ?? operation.key,
			uiContent: operation.source.getText(),
			uiReasoningContents: thinkingContents(operation.source.getThinking(), id),
			uiToolCalls: response?.toolCalls?.map(call =>
				projectRuntimeToolCall(call, runtimeResponseTarget(this.sessionID, response), this.actionsForResponse(response))
			),
			error: response?.error,
		});
		return true;
	}

	private finishOperation(operation: ResponseOperation, at: string): void {
		operation.completed = true;
		operation.finishedAt ??= at;
		if (!operation.messageID || operation.suppressed) {
			return;
		}
		const previous = this.conversation.messages.find(message => message.id === operation.messageID);
		if (previous) {
			this.upsertUIMessage({
				...previous,
				status: Status.Incomplete,
				uiContent: operation.source.getText(),
				uiReasoningContents: thinkingContents(operation.source.getThinking(), previous.id),
			});
			this.responseTiming.set(previous.id, {
				startedAt: operation.startedAt,
				finishedAt: operation.finishedAt,
			});
		}
	}

	private applyDelta(event: SessionRuntimeEvent): boolean {
		const delta = event.responseDelta;
		if (!delta || !Number.isSafeInteger(delta.byteOffset) || delta.byteOffset < 0) {
			this.requestResync('invalid-response-delta');
			return false;
		}
		if (!event.executionID || !event.workItemID) {
			this.requestResync('invalid-event');
			return false;
		}

		const key = this.responseKey(event.executionID, event.workItemID);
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

		const result =
			event.kind === SessionRuntimeEventKind.ResponseTextDelta
				? operation.source.appendText(delta.byteOffset, delta.text)
				: operation.source.appendThinking(delta.byteOffset, delta.text);

		if (result === 'invalid') {
			this.requestResync('invalid-response-delta');
		} else if (result === 'unchanged') {
			countChatDebugEvent('runtimeResponseDeltaDuplicates');
		} else if (result === 'buffered') {
			countChatDebugEvent('runtimeResponseDeltaChunksBuffered');
		}

		countChatDebugEvent(
			event.kind === SessionRuntimeEventKind.ResponseTextDelta
				? 'runtimeResponseTextDeltas'
				: 'runtimeResponseThinkingDeltas'
		);

		return this.currentOperation.get(key) === operation ? this.ensureOperationRow(operation) : false;
	}

	private applyCompletion(event: SessionRuntimeEvent): void {
		const completed = event.responseCompleted;
		const operation = this.operationForEvent(event);
		if (!completed || !operation) {
			this.requestResync('invalid-event');
			return;
		}
		if (operation.suppressed || (completed.messageID && this.suppressedMessageIDs.has(completed.messageID))) {
			return;
		}

		const previous = operation.messageID
			? this.conversation.messages.find(message => message.id === operation.messageID)
			: undefined;
		const id = completed.messageID ?? operation.messageID ?? `runtime-response:${operation.key}`;
		const durable = this.conversation.messages.find(message => message.id === id);
		const status = completed.messageStatus
			? messageStatus(completed.messageStatus)
			: completed.error
				? Status.Failed
				: completed.usable
					? Status.Completed
					: Status.Incomplete;

		operation.source.replace(completed.text, completed.thinking ?? '');
		operation.completed = true;
		operation.finishedAt = event.at;
		this.bindMessage(operation, id);

		const raw: ConversationMessage = {
			...this.rawMessages.get(id),
			id,
			createdAt: durable?.createdAt ?? previous?.createdAt ?? operation.startedAt,
			role: SessionMessageRole.Assistant,
			status,
			text: completed.text,
			modelOperationID: operation.responseID ?? durable?.modelOperationID,
			error: completed.error,
		};
		this.rawMessages.set(id, raw);
		this.putMessageTimeline(raw);
		this.upsertUIMessage({
			...(previous ?? durable),
			id,
			createdAt: raw.createdAt,
			role: RoleEnum.Assistant,
			status,
			modelOperationID: operation.responseID ?? durable?.modelOperationID ?? operation.key,
			uiContent: completed.text,
			// Completion replaces both streams, including an explicitly empty stream.
			uiReasoningContents: thinkingContents(completed.thinking, id),
			error: completed.error,
		});
		countChatDebugEvent('runtimeResponseCompleted');
	}

	private applyResponse(response: SessionRuntimeResponsePresentation, at: string): boolean {
		const key = this.responseKey(response.executionID, response.workItemID);
		const previous = this.responses.get(key);
		if (previous && (response.revision < previous.revision || response.responseSequence < previous.responseSequence)) {
			countChatDebugEvent('runtimeResponseStateRegressions');
			return false;
		}

		this.responses.set(key, response);
		countChatDebugEvent('runtimeResponseStateUpdates');

		let operation = response.messageID ? this.operationByMessage.get(response.messageID) : undefined;
		operation ??= this.currentOperation.get(key);

		if (!operation && (response.messageID || runtimeResponseIsGenerating(response))) {
			operation = this.createOperation(response.executionID, response.workItemID, undefined, at, true);
			operation.source.replace(response.text ?? '', response.thinking ?? '');
			this.currentOperation.set(key, operation);
		}

		if (operation) {
			if (response.messageID && (!operation.messageID || operation.messageID.startsWith('runtime-response:'))) {
				this.bindMessage(operation, response.messageID);
			}
			if (!runtimeResponseIsGenerating(response)) {
				if (response.text !== undefined) {
					operation.source.replace(response.text, response.thinking ?? '');
				}
				if (!runtimeResponseIsActive(response) || response.state === SessionTurnState.Waiting) {
					operation.completed = true;
				}
			}
			this.ensureOperationRow(operation);

			const id = operation.messageID;
			const raw = id ? this.rawMessages.get(id) : undefined;
			const row = id ? this.conversation.messages.find(message => message.id === id) : undefined;
			if (raw) {
				this.upsertUIMessage(this.projectMessage(raw, row, response));
			} else if (row) {
				this.upsertUIMessage({
					...row,
					...(runtimeResponseIsGenerating(response)
						? {}
						: {
								uiContent: operation.source.getText(),
								uiReasoningContents: thinkingContents(operation.source.getThinking(), row.id),
							}),
					uiToolCalls: response.toolCalls?.map(call =>
						projectRuntimeToolCall(
							call,
							runtimeResponseTarget(this.sessionID, response),
							this.actionsForResponse(response)
						)
					),
					error: response.error,
				});
			}
		}
		return true;
	}

	private applyConversationEpoch(event: SessionRuntimeEvent): boolean {
		const next = event.session.conversationEpoch;
		if (this.conversationEpoch !== undefined && next <= this.conversationEpoch) {
			return true;
		}

		const replacementID =
			event.execution?.replacementMessageID ??
			(event.session.foregroundExecutionID
				? this.executions.get(event.session.foregroundExecutionID)?.replacementMessageID
				: undefined);

		if (!replacementID) {
			return this.conversationEpoch === undefined;
		}

		const index = this.conversation.messages.findIndex(message => message.id === replacementID);
		if (index >= 0) {
			const removed = this.conversation.messages.slice(index);
			for (const message of removed) {
				this.suppressedMessageIDs.add(message.id);
				this.rawMessages.delete(message.id);
				this.timeline.delete(`message:${message.id}`);
				const operation = this.operationByMessage.get(message.id);
				if (operation) {
					operation.suppressed = true;
					operation.completed = true;
				}
				this.operationByMessage.delete(message.id);
				this.responseTiming.delete(message.id);
			}
			this.conversation = {
				...this.conversation,
				messages: this.conversation.messages.slice(0, index),
			};
		}
		return true;
	}

	private applySessionState(event: SessionRuntimeEvent): boolean {
		const state = event.session;
		let changed = false;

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
					countChatDebugEvent('runtimeComposerConfigurationUpdates');
					changed = true;
				}
			}
		}

		if (state.workflowRevision >= this.workflowRevision) {
			this.workflowRevision = state.workflowRevision;
			changed ||=
				this.foregroundExecutionID !== state.foregroundExecutionID ||
				this.selection?.generation !== state.selection?.generation ||
				this.selection?.updatedAt !== state.selection?.updatedAt ||
				this.closing?.updatedAt !== state.closing?.updatedAt;
			this.selection = state.selection;
			this.foregroundExecutionID = state.foregroundExecutionID;
			this.closing = state.closing;
			this.readState = state.closing
				? SessionRuntimeReadState.Closing
				: state.initialization
					? SessionRuntimeReadState.Initializing
					: SessionRuntimeReadState.Available;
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
		return changed;
	}

	private projectMessage(
		message: ConversationMessage,
		previous?: UIConversationMessage,
		response = [...this.responses.values()].find(candidate => candidate.messageID === message.id)
	): UIConversationMessage {
		const outputs = protocolOutputs(message);
		const derived = outputs.length > 0 ? deriveUIFieldsFromOutputUnion(outputs, new Map()) : { uiContent: '' };
		const operation = this.operationByMessage.get(message.id);
		const finalStream = operation?.completed === true;
		const toolOutputs = (message.toolResults ?? []).map(result => {
			const call = response?.toolCalls?.find(candidate => candidate.id === result.callID);
			return projectRuntimeToolResult(result, call);
		});

		return {
			...previous,
			id: message.id,
			createdAt: message.createdAt,
			role: messageRole(message.role),
			status: finalStream
				? previous?.status === Status.InProgress || previous?.status === undefined
					? messageStatus(message.status ?? response?.status)
					: previous.status
				: message.status
					? messageStatus(message.status)
					: response && runtimeResponseIsGenerating(response)
						? Status.InProgress
						: Status.Completed,
			modelOperationID: operation?.responseID ?? message.modelOperationID ?? previous?.modelOperationID,
			attachmentHandles: message.attachments,
			appContextUpdates: message.appContext,
			outputs: outputs.length > 0 ? outputs : previous?.outputs,
			error: message.error ?? response?.error,
			uiContent: finalStream ? operation.source.getText() : (message.text ?? previous?.uiContent ?? derived.uiContent),
			uiReasoningContents: finalStream
				? thinkingContents(operation.source.getThinking(), message.id)
				: (derived.uiReasoningContents ??
					thinkingContents(response?.thinking, message.id) ??
					previous?.uiReasoningContents),
			uiToolCalls:
				response?.toolCalls?.map(call =>
					projectRuntimeToolCall(
						call,
						runtimeResponseTarget(this.sessionID, response),
						this.actionsForResponse(response)
					)
				) ??
				derived.uiToolCalls ??
				previous?.uiToolCalls,
			uiToolOutputs: toolOutputs.length > 0 ? toolOutputs : (derived.uiToolOutputs ?? previous?.uiToolOutputs),
			uiCitations: derived.uiCitations ?? previous?.uiCitations,
		};
	}

	private putMessageTimeline(message: ConversationMessage): void {
		const item: SessionRuntimeTimelineItem = {
			kind: 'message',
			occurredAtUnixMilli: Date.parse(message.createdAt) || 0,
			tieBreaker: message.id,
			message,
		};
		this.timeline.set(timelineKey(item), item);
	}

	private upsertConversationMessage(message: ConversationMessage): void {
		this.rawMessages.set(message.id, message);
		let operation = this.operationByMessage.get(message.id);
		operation ??= message.modelOperationID
			? [...this.operations].find(candidate => candidate.responseID === message.modelOperationID)
			: undefined;

		if (operation && !operation.suppressed) {
			if (terminalMessage(message.status) && !operation.completed) {
				operation.source.replace(message.text ?? operation.source.getText(), operation.source.getThinking());
				operation.completed = true;
			}
			this.bindMessage(operation, message.id);
		}
		const previous = this.conversation.messages.find(candidate => candidate.id === message.id);
		this.upsertUIMessage(this.projectMessage(message, previous));
		this.putMessageTimeline(message);
		countChatDebugEvent('runtimeConversationMessageUpserts');
	}

	private upsertAppRow(app: WorkflowResponseAppPresentation): void {
		const response = this.getResponse(app.executionID, app.workItemID);
		const call = response?.toolCalls?.find(candidate => candidate.id === app.originToolCallID);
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
			mcpApp: {
				resourceUri: app.resourceURI,
				allowAppInitiatedToolCalls: app.allowAppInitiatedToolCalls,
				requireApprovalForOpenLink: app.requireApprovalForOpenLink,
				requireApprovalForContextUpdates: app.requireApprovalForContextUpdates,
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
		this.upsertUIMessage({
			id: `runtime-app:${app.appInstanceID}`,
			createdAt: app.createdAt,
			role: RoleEnum.Tool,
			status: Status.Completed,
			uiContent: '',
			uiToolOutputs: [output],
		});
	}

	private upsertUIMessage(next: UIConversationMessage): void {
		const index = this.conversation.messages.findIndex(message => message.id === next.id);
		const messages = [...this.conversation.messages];
		if (index >= 0) {
			messages[index] = next;
		} else {
			messages.push(next);
		}
		this.conversation = { ...this.conversation, messages };
	}

	private buffer(event: SessionRuntimeEvent): void {
		if (this.bufferedEvents.length >= MAX_BUFFERED_EVENTS) {
			changeChatDebugGauge('runtimeSessionBufferedEvents', -this.bufferedEvents.length);
			this.bufferedEvents.length = 0;
			this.overflowed = true;
		}
		this.bufferedEvents.push(event);
		changeChatDebugGauge('runtimeSessionBufferedEvents', 1);
		countChatDebugEvent('runtimeSessionEventsBuffered');
	}

	private clearOperations(): void {
		for (const operation of this.operations) {
			operation.source.dispose();
			changeChatDebugGauge('runtimeSessionStreamSources', -1);
		}
		this.operations.clear();
		this.operationByIdentity.clear();
		this.currentOperation.clear();
		this.operationByMessage.clear();
		this.responseTiming.clear();
	}

	private publish(): void {
		const streamingMessageIDs = new Set<string>();
		for (const operation of this.operations) {
			if (operation.messageID && this.isResponseBusyForMessage(operation.messageID)) {
				streamingMessageIDs.add(operation.messageID);
			}
		}

		const hasLiveWork =
			this.readState !== SessionRuntimeReadState.Deleted &&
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

		this.snapshot = {
			sessionID: this.sessionID,
			hydrated: this.hydrated,
			readState: this.readState,
			title: this.title,
			conversation: this.conversation,
			composerConfiguration: this.composerConfiguration,
			composerConfigurationVersion: this.composerConfigurationVersion,
			sessionRevision: this.sessionRevision,
			workflowRevision: this.workflowRevision,
			conversationRevision: this.conversationRevision,
			conversationEpoch: this.conversationEpoch,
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
			timeline: [...this.timeline.values()],
			triggers: this.triggers,
			destinationPreferences: this.destinationPreferences,
			streamingMessageIDs,
			responseTimingByMessageID: new Map(this.responseTiming),
			hasLiveWork,
			...(this.needsResync ? { needsResync: this.needsResync } : {}),
		};
		countChatDebugEvent('runtimeSessionStorePublishes');
		for (const listener of this.listeners) {
			listener();
		}
	}
}

export function useSessionRuntimeSnapshot(store: SessionRuntimeStore | undefined): SessionRuntimeView {
	return useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.getSnapshot ?? emptySnapshot, emptySnapshot);
}
