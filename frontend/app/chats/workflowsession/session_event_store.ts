import { useSyncExternalStore } from 'react';

import { changeChatDebugGauge, countChatDebugEvent } from '@/lib/chat_debug_trace';
import { isRecord } from '@/lib/obj_utils';

import type { OutputUnion, ReasoningContent } from '@/appsdk/models/inference';
import type { ConversationMessage, SessionConfiguration } from '@/appsdk/sessions/base';
import type { SessionID } from '@/appsdk/sessions/base_core';
import type { SessionToolCall, SessionToolResult } from '@/appsdk/sessions/base_tool';
import type {
	SessionRuntimeEvent,
	SessionRuntimeExecutionPresentation,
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
import type { UIToolCall, UIToolOutput, UIToolOutputUnion } from '@/appsdk/tools/ui_tool';
import type { MessageStreamSource } from '@/chats/messages/message_stream_snapshot';
import { ContentItemKind, RoleEnum, Status, ToolType } from '@/appsdk/models/inference';
import { SessionMessageRole, SessionRuntimeEventKind, SessionTurnState } from '@/appsdk/sessions/base';
import { SessionToolCallState, SessionToolResultKind } from '@/appsdk/sessions/base_tool';
import { sessionResponseKey, SessionRuntimeReadState } from '@/appsdk/sessions/session_runtime';
import { WorkflowExecutionState } from '@/appsdk/sessions/workflow';
import { toolStoreChoiceTypeFromInference } from '@/appsdk/tools/tool';
import { UIToolCallStatus, UIToolOutputKind } from '@/appsdk/tools/ui_tool';
import { deriveUIFieldsFromOutputUnion } from '@/chats/workflowsession/completion_output_projection';
import { decodeWorkflowSessionOpaqueJSON } from '@/chats/workflowsession/opaque_json';
import { ResponseStreamSource } from '@/chats/workflowsession/response_stream_source';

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
	targetKey: string;
	executionID: string;
	workItemID: string;
	responseID?: string;
	messageID?: string;
	source: ResponseStreamSource;
	startedAt: string;
	finishedAt?: string;
	completed: boolean;
	fromSnapshot: boolean;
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

function roleForMessage(role: SessionMessageRole): RoleEnum {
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

function statusFromString(value: string | undefined): Status {
	switch (value) {
		case Status.InProgress:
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

function responseIsLive(response: SessionRuntimeResponsePresentation | undefined): boolean {
	return Boolean(
		response &&
		response.state !== SessionTurnState.Completed &&
		response.state !== SessionTurnState.Failed &&
		response.state !== SessionTurnState.Cancelled
	);
}

function terminalMessageStatus(value: string | undefined): boolean {
	return (
		value === Status.Completed ||
		value === Status.Failed ||
		value === Status.Cancelled ||
		value === Status.Incomplete ||
		value === 'interrupted'
	);
}

function toolStatus(state: SessionToolCallState): UIToolCallStatus {
	switch (state) {
		case SessionToolCallState.Running:
		case SessionToolCallState.Evaluating:
		case SessionToolCallState.EvaluationQueued:
		case SessionToolCallState.ExecutionQueued:
			return UIToolCallStatus.Running;
		case SessionToolCallState.Resolved:
		case SessionToolCallState.Observed:
			return UIToolCallStatus.Succeeded;
		case SessionToolCallState.Failed:
			return UIToolCallStatus.Failed;
		case SessionToolCallState.Waiting:
			return UIToolCallStatus.Waiting;
		case SessionToolCallState.Blocked:
			return UIToolCallStatus.Blocked;
		case SessionToolCallState.Uncertain:
			return UIToolCallStatus.Uncertain;
		case SessionToolCallState.Cancelled:
			return UIToolCallStatus.Cancelled;
		default:
			return UIToolCallStatus.Pending;
	}
}

function projectToolCall(call: SessionToolCall): UIToolCall {
	return {
		id: call.id,
		callID: call.providerCallID || call.id,
		name: call.name,
		displayName: call.displayName,
		description: call.description,
		arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}),
		choiceID: call.choiceID ?? '',
		type: toolStoreChoiceTypeFromInference(call.type ?? ToolType.Function),
		status: toolStatus(call.state),
		sessionState: call.state,
		providerManaged: call.providerManaged,
		source: call.source,
		automatic: call.automatic,
		errorMessage: call.lastFailure,
		waitID: call.waitID,
	};
}

function projectToolResult(result: SessionToolResult): UIToolOutput {
	const contents: UIToolOutputUnion[] = [];

	for (const item of result.contents ?? []) {
		switch (item.kind) {
			case ContentItemKind.Text:
				if (item.textItem?.text !== undefined) {
					contents.push({ kind: UIToolOutputKind.Text, textItem: { text: item.textItem.text } });
				}
				break;
			case ContentItemKind.Image:
				if (item.imageItem?.imageData !== undefined || item.imageItem?.imageURL) {
					contents.push({
						kind: UIToolOutputKind.Image,
						imageItem: {
							detail: item.imageItem.detail ?? 'auto',
							imageName: item.imageItem.imageName ?? 'image',
							imageMIME: item.imageItem.imageMIME ?? 'application/octet-stream',
							imageData: item.imageItem.imageData,
							imageURL: item.imageItem.imageURL,
						},
					});
				}
				break;
			case ContentItemKind.File:
				if (item.fileItem?.fileData !== undefined || item.fileItem?.fileURL) {
					contents.push({
						kind: UIToolOutputKind.File,
						fileItem: {
							fileName: item.fileItem.fileName ?? 'file',
							fileMIME: item.fileItem.fileMIME ?? 'application/octet-stream',
							fileData: item.fileItem.fileData,
							fileURL: item.fileItem.fileURL,
						},
					});
				}
				break;
			default:
				break;
		}
	}

	if (contents.length === 0 && (result.text || result.error)) {
		contents.push({
			kind: UIToolOutputKind.Text,
			textItem: { text: result.text || result.error || '' },
		});
	}

	return {
		id: result.id,
		callID: result.callID,
		name: result.name,
		displayName: 'Tool',
		choiceID: result.choiceID ?? '',
		type: toolStoreChoiceTypeFromInference(result.type ?? ToolType.Function),
		summary: result.kind === SessionToolResultKind.Success ? 'Tool result' : 'Tool result needs attention',
		toolOutputs: contents.length > 0 ? contents : undefined,
		isError: result.kind !== SessionToolResultKind.Success,
		isSkipped: result.kind === SessionToolResultKind.Skipped,
		isUncertain: result.kind === SessionToolResultKind.Uncertain,
		errorMessage: result.error,
	};
}

function outputUnions(message: ConversationMessage): OutputUnion[] {
	const outputs: OutputUnion[] = [];
	for (const value of message.protocolOutputs ?? []) {
		const decoded = decodeWorkflowSessionOpaqueJSON(value);
		if (isRecord(decoded)) {
			outputs.push(decoded as unknown as OutputUnion);
		}
	}
	return outputs;
}

function reasoning(thinking: string | undefined, id: string): ReasoningContent[] | undefined {
	if (!thinking?.trim()) {
		return undefined;
	}
	return [{ id: `runtime-thinking:${id}`, role: RoleEnum.Assistant, thinking: [thinking] }];
}

function timelineKey(item: SessionRuntimeTimelineItem): string {
	if (item.message) {
		return `message:${item.message.id}`;
	}
	if (item.activity) {
		return `activity:${item.activity.id}`;
	}
	return `${item.kind}:${item.tieBreaker}`;
}

function responseControlsKey(response: SessionRuntimeResponsePresentation): string {
	return JSON.stringify([
		response.state,
		response.messageID,
		response.status,
		response.error,
		response.continuation,
		response.toolCalls,
		response.waits,
		response.outcome,
	]);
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

	private hydrated = false;
	private destroyed = false;
	private bufferOverflowed = false;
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

	public constructor(public readonly sessionID: SessionID) {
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
		const messages = [...this.rawMessages.values()];
		return {
			sessionRevision: this.sessionRevision,
			workflowRevision: this.workflowRevision,
			conversationRevision: this.conversationRevision,
			conversationEpoch: this.conversationEpoch,
			lastMessageID: messages.at(-1)?.id,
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
		return operation ? this.responses.get(operation.targetKey) : undefined;
	}

	public getStreamSourceForMessage(messageID: string): MessageStreamSource | undefined {
		return this.operationByMessage.get(messageID)?.source;
	}

	public isResponseBusyForMessage(messageID: string): boolean {
		const operation = this.operationByMessage.get(messageID);
		return Boolean(operation && !operation.completed && responseIsLive(this.responses.get(operation.targetKey)));
	}

	public requestResync(reason: SessionRuntimeResyncReason): void {
		if (this.destroyed) {
			return;
		}
		if (this.needsResync) {
			if (reason === 'explicit') {
				this.needsResync = reason;
				this.publish();
			}
			return;
		}
		this.needsResync = reason;
		countChatDebugEvent('runtimeSessionCursorGaps');
		this.publish();
	}

	public hydrate(snapshot: SessionRuntimeSnapshot): void {
		if (this.destroyed || snapshot.sessionID !== this.sessionID) {
			return;
		}
		if (!snapshot.eventStreamID || !Number.isSafeInteger(snapshot.eventSequence) || snapshot.eventSequence < 0) {
			throw new Error('The Session snapshot has an invalid event watermark.');
		}

		const buffered = this.bufferedEvents.splice(0);
		const overflowed = this.bufferOverflowed;
		this.bufferOverflowed = false;
		this.clearOperations();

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
		this.composerConfiguration = structuredClone(snapshot.composerConfiguration.configuration);
		this.composerConfigurationKey = JSON.stringify(this.composerConfiguration);
		this.composerConfigurationVersion += 1;
		this.selection = snapshot.selection;
		this.foregroundExecutionID = snapshot.foregroundExecutionID;
		this.closing = snapshot.closing;
		this.readState = snapshot.closing
			? SessionRuntimeReadState.Closing
			: snapshot.ready
				? SessionRuntimeReadState.Available
				: SessionRuntimeReadState.Initializing;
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

		const previousMessages = new Map(this.conversation.messages.map(message => [message.id, message] as const));
		const responseByMessageID = new Map(
			[...this.responses.values()].flatMap(response =>
				response.messageID ? [[response.messageID, response] as const] : []
			)
		);
		this.conversation = {
			schemaVersion: snapshot.conversation.schemaVersion,
			id: snapshot.sessionID,
			title: this.title,
			createdAt: snapshot.conversation.createdAt || snapshot.createdAt,
			updatedAt: snapshot.conversation.updatedAt || snapshot.updatedAt,
			messages: snapshot.conversation.messages.map(message =>
				this.projectMessage(message, previousMessages.get(message.id), responseByMessageID.get(message.id))
			),
		};

		for (const response of this.responses.values()) {
			const raw = response.messageID ? this.rawMessages.get(response.messageID) : undefined;
			const operation = this.createOperation(
				response.executionID,
				response.workItemID,
				raw?.modelOperationID,
				snapshot.updatedAt,
				true
			);
			operation.source.replace(response.text ?? '', response.thinking ?? '');
			operation.completed =
				terminalMessageStatus(raw?.status ?? response.status) ||
				!responseIsLive(response) ||
				response.state === SessionTurnState.Waiting;
			this.currentOperation.set(operation.targetKey, operation);

			if (response.messageID) {
				operation.messageID = response.messageID;
				this.operationByMessage.set(response.messageID, operation);
				if (!this.conversation.messages.some(message => message.id === response.messageID)) {
					this.ensureOperationRow(operation);
				}
			} else if (!operation.completed) {
				this.ensureOperationRow(operation);
			}
		}

		for (const app of this.apps.values()) {
			this.upsertAppRow(app);
		}

		this.publish();

		if (overflowed) {
			this.requestResync('event-buffer-overflow');
			return;
		}
		if (buffered.length > 0 && buffered.at(-1)?.eventStreamID !== snapshot.eventStreamID) {
			this.requestResync('event-stream-changed');
			return;
		}

		for (const event of buffered) {
			if (event.eventStreamID === snapshot.eventStreamID && event.eventSequence > snapshot.eventSequence) {
				this.receive(event);
			}
		}
	}

	public receive(event: SessionRuntimeEvent): void {
		if (this.destroyed || event.sessionID !== this.sessionID) {
			return;
		}

		countChatDebugEvent('runtimeSessionEventsReceived');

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
			if (!previous || event.execution.revision > previous.revision) {
				this.executions.set(event.execution.executionID, event.execution);
				changed = true;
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
			changed = this.applyResponse(event.response) || changed;
		}
		if (event.message) {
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
			this.publish();
			return;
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
			this.publish();
			return;
		}

		// Non-delta events can change revisions, actions, waits, or lifecycle
		// state even when their older state cursors are equal.
		this.publish();
	}

	public dispose(): void {
		if (this.destroyed) {
			return;
		}
		this.destroyed = true;
		this.clearOperations();
		this.bufferedEvents.length = 0;
		this.listeners.clear();
		changeChatDebugGauge('runtimeSessionStores', -1);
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
		fromSnapshot: boolean
	): ResponseOperation {
		const operation: ResponseOperation = {
			targetKey: this.responseKey(executionID, workItemID),
			executionID,
			workItemID,
			responseID,
			source: new ResponseStreamSource(),
			startedAt: at,
			completed: false,
			fromSnapshot,
		};
		this.operations.add(operation);
		changeChatDebugGauge('runtimeSessionStreamSources', 1);
		if (responseID) {
			this.operationByIdentity.set(this.identityKey(operation.targetKey, responseID), operation);
		}
		return operation;
	}

	private operationForEvent(event: SessionRuntimeEvent): ResponseOperation | undefined {
		if (!event.executionID || !event.workItemID) {
			this.requestResync('invalid-event');
			return undefined;
		}

		const targetKey = this.responseKey(event.executionID, event.workItemID);
		const current = this.currentOperation.get(targetKey);
		const responseID = event.responseID;

		if (responseID) {
			const existing = this.operationByIdentity.get(this.identityKey(targetKey, responseID));
			if (existing) {
				return existing;
			}

			const response = this.responses.get(targetKey);
			const cursorCanMatch =
				event.responseSequence === undefined || event.responseSequence >= (response?.responseSequence ?? 0);
			const delta = event.responseDelta;
			const snapshotText =
				event.kind === SessionRuntimeEventKind.ResponseThinkingDelta
					? current?.source.getThinking()
					: current?.source.getText();
			const prefixCanMatch = !delta || delta.byteOffset !== 0 || !snapshotText || snapshotText.startsWith(delta.text);
			const completionCanMatch =
				!event.responseCompleted?.messageID ||
				!current?.messageID ||
				event.responseCompleted.messageID === current.messageID;

			if (
				current &&
				current.fromSnapshot &&
				!current.responseID &&
				!current.completed &&
				cursorCanMatch &&
				prefixCanMatch &&
				completionCanMatch
			) {
				current.responseID = responseID;
				current.fromSnapshot = false;
				this.operationByIdentity.set(this.identityKey(targetKey, responseID), current);
				return current;
			}
		} else if (current && !current.completed) {
			return current;
		}

		const operation = this.createOperation(event.executionID, event.workItemID, responseID, event.at, false);
		const response = this.responses.get(targetKey);
		const isCurrent =
			event.responseSequence === undefined || event.responseSequence >= (response?.responseSequence ?? 0);

		if (isCurrent) {
			if (current && !current.completed) {
				this.finishUncompletedOperation(current);
			}
			this.currentOperation.set(targetKey, operation);
		}
		return operation;
	}

	private ensureOperationRow(operation: ResponseOperation): boolean {
		if (operation.messageID && this.conversation.messages.some(message => message.id === operation.messageID)) {
			return false;
		}

		const messageID =
			operation.messageID ??
			`runtime-response:${JSON.stringify([
				this.sessionID,
				operation.executionID,
				operation.workItemID,
				operation.responseID ?? `local-${++this.operationSerial}`,
			])}`;
		operation.messageID = messageID;
		this.operationByMessage.set(messageID, operation);
		this.responseTiming.set(messageID, { startedAt: operation.startedAt, finishedAt: operation.finishedAt });

		this.upsertUIMessage({
			id: messageID,
			createdAt: operation.startedAt,
			role: RoleEnum.Assistant,
			status: operation.completed ? Status.Completed : Status.InProgress,
			/**
			 * The public snapshot does not identify its current model
			 * operation. The Session ID is a provisional UI identity while
			 * only one operation is in progress for this Workflow. Replace
			 * this fallback with the snapshot responseID when the backend
			 * exposes that field.
			 */
			modelOperationID: this.sessionID,
			uiContent: operation.source.getText(),
			uiReasoningContents: reasoning(operation.source.getThinking(), messageID),
		});
		return true;
	}

	private finishUncompletedOperation(operation: ResponseOperation): void {
		operation.completed = true;
		if (!operation.messageID) {
			return;
		}
		const previous = this.conversation.messages.find(message => message.id === operation.messageID);
		if (!previous) {
			return;
		}
		this.upsertUIMessage({
			...previous,
			status: Status.Incomplete,
			uiContent: operation.source.getText(),
			uiReasoningContents: reasoning(operation.source.getThinking(), previous.id) ?? previous.uiReasoningContents,
		});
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

		const targetKey = this.responseKey(event.executionID, event.workItemID);
		if (!this.responses.has(targetKey)) {
			this.responses.set(targetKey, {
				executionID: event.executionID,
				workItemID: event.workItemID,
				revision: 0,
				responseSequence: event.responseSequence ?? 0,
				state: SessionTurnState.Running,
				continuation: { revision: 0 },
			});
		}
		const operation = this.operationForEvent(event);
		if (!operation || operation.completed) {
			return false;
		}

		const result =
			event.kind === SessionRuntimeEventKind.ResponseTextDelta
				? operation.source.appendText(delta.byteOffset, delta.text)
				: operation.source.appendThinking(delta.byteOffset, delta.text);
		if (result === 'invalid') {
			this.requestResync('invalid-response-delta');
			return false;
		}

		if (event.kind === SessionRuntimeEventKind.ResponseTextDelta) {
			countChatDebugEvent('runtimeResponseTextDeltas');
		} else {
			countChatDebugEvent('runtimeResponseThinkingDeltas');
		}

		return this.currentOperation.get(operation.targetKey) === operation ? this.ensureOperationRow(operation) : false;
	}

	private applyCompletion(event: SessionRuntimeEvent): void {
		const completed = event.responseCompleted;
		const operation = this.operationForEvent(event);
		if (!completed || !operation) {
			this.requestResync('invalid-event');
			return;
		}

		const previousID = operation.messageID;
		const messageID =
			completed.messageID ??
			previousID ??
			`runtime-response:${JSON.stringify([
				this.sessionID,
				operation.executionID,
				operation.workItemID,
				operation.responseID ?? `local-${++this.operationSerial}`,
			])}`;
		const previous = previousID ? this.conversation.messages.find(message => message.id === previousID) : undefined;
		const durable = this.conversation.messages.find(message => message.id === messageID);

		operation.source.replace(completed.text, completed.thinking ?? '');
		operation.completed = true;
		operation.finishedAt = event.at;
		operation.messageID = messageID;

		if (previousID && previousID !== messageID) {
			this.operationByMessage.delete(previousID);
			this.responseTiming.delete(previousID);
			this.conversation = {
				...this.conversation,
				messages: this.conversation.messages.filter(message => message.id !== previousID),
			};
		}
		this.operationByMessage.set(messageID, operation);
		this.responseTiming.set(messageID, { startedAt: operation.startedAt, finishedAt: event.at });

		this.upsertUIMessage({
			...(previous ??
				durable ?? {
					id: messageID,
					createdAt: operation.startedAt,
					role: RoleEnum.Assistant,
					status: Status.Completed,
					uiContent: '',
				}),
			...durable,
			id: messageID,
			role: RoleEnum.Assistant,
			status: completed.messageStatus
				? statusFromString(completed.messageStatus)
				: completed.error
					? Status.Failed
					: completed.usable
						? Status.Completed
						: Status.Incomplete,
			modelOperationID: operation.responseID ?? durable?.modelOperationID,
			uiContent: completed.text,
			uiReasoningContents:
				reasoning(completed.thinking, messageID) ?? durable?.uiReasoningContents ?? previous?.uiReasoningContents,
			error: completed.error ?? durable?.error,
		});
		countChatDebugEvent('runtimeResponseCompleted');
	}

	private applyResponse(response: SessionRuntimeResponsePresentation): boolean {
		const key = this.responseKey(response.executionID, response.workItemID);
		const previous = this.responses.get(key);
		if (previous && (response.revision < previous.revision || response.responseSequence < previous.responseSequence)) {
			return false;
		}

		const changed = !previous || responseControlsKey(previous) !== responseControlsKey(response);
		this.responses.set(key, response);

		if (changed && response.messageID) {
			const message = this.rawMessages.get(response.messageID);
			if (message) {
				const previousMessage = this.conversation.messages.find(candidate => candidate.id === message.id);
				this.upsertUIMessage(this.projectMessage(message, previousMessage, response));
			}
		}
		return changed;
	}

	private applyConversationEpoch(event: SessionRuntimeEvent): boolean {
		const nextEpoch = event.session.conversationEpoch;
		if (this.conversationEpoch !== undefined && nextEpoch <= this.conversationEpoch) {
			return true;
		}

		// When the first event after hydration carries a replacement target,
		// the snapshot can precede that replacement. Apply the cut if the old
		// message is still present. If it is absent, the snapshot already
		// reflects the replacement.
		if (this.conversationEpoch === undefined) {
			const firstReplacementID = event.execution?.replacementMessageID;
			const firstIndex = firstReplacementID
				? this.conversation.messages.findIndex(message => message.id === firstReplacementID)
				: -1;
			if (firstIndex >= 0) {
				this.removeConversationSuffix(firstIndex);
			}
			return true;
		}

		const replacementID =
			event.execution?.replacementMessageID ??
			(event.session.foregroundExecutionID
				? this.executions.get(event.session.foregroundExecutionID)?.replacementMessageID
				: undefined);
		if (!replacementID) {
			return false;
		}

		const index = this.conversation.messages.findIndex(message => message.id === replacementID);
		if (index >= 0) {
			this.removeConversationSuffix(index);
		}
		return true;
	}

	private removeConversationSuffix(index: number): void {
		const removed = this.conversation.messages.slice(index);
		for (const message of removed) {
			this.rawMessages.delete(message.id);
			this.operationByMessage.delete(message.id);
		}
		this.conversation = {
			...this.conversation,
			messages: this.conversation.messages.slice(0, index),
		};
	}

	private applySessionState(event: SessionRuntimeEvent): boolean {
		let changed = false;
		const state = event.session;

		if (state.revision >= this.sessionRevision) {
			this.sessionRevision = state.revision;
			const title = state.title ?? '';
			if (title !== this.title) {
				this.title = title;
				this.conversation = { ...this.conversation, title };
				changed = true;
			}
			if (state.composerConfiguration) {
				const key = JSON.stringify(state.composerConfiguration.configuration);
				if (key !== this.composerConfigurationKey) {
					this.composerConfiguration = structuredClone(state.composerConfiguration.configuration);
					this.composerConfigurationKey = key;
					this.composerConfigurationVersion += 1;
					countChatDebugEvent('runtimeComposerConfigurationUpdates');
					changed = true;
				}
			}
		}
		if (state.workflowRevision >= this.workflowRevision) {
			this.workflowRevision = state.workflowRevision;
			const previousSelection = this.selection;
			const nextSelection = state.selection;
			const selectionChanged =
				previousSelection?.generation !== nextSelection?.generation ||
				previousSelection?.updatedAt !== nextSelection?.updatedAt ||
				previousSelection?.workflow.rootID !== nextSelection?.workflow.rootID ||
				previousSelection?.workflow.artifactID !== nextSelection?.workflow.artifactID;
			const previousClosing = this.closing;
			const nextClosing = state.closing;
			const closingChanged =
				previousClosing?.commandID !== nextClosing?.commandID ||
				previousClosing?.updatedAt !== nextClosing?.updatedAt ||
				previousClosing?.phase !== nextClosing?.phase ||
				previousClosing?.retryable !== nextClosing?.retryable ||
				previousClosing?.failure?.message !== nextClosing?.failure?.message;
			if (this.foregroundExecutionID !== state.foregroundExecutionID || closingChanged || selectionChanged) {
				changed = true;
			}
			this.foregroundExecutionID = state.foregroundExecutionID;
			this.closing = state.closing;
			this.selection = state.selection;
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
		response?: SessionRuntimeResponsePresentation
	): UIConversationMessage {
		const outputs = outputUnions(message);
		const derived = outputs.length > 0 ? deriveUIFieldsFromOutputUnion(outputs, new Map()) : { uiContent: '' };
		const toolOutputs = (message.toolResults ?? []).map(t => {
			return projectToolResult(t);
		});

		return {
			id: message.id,
			createdAt: message.createdAt,
			role: roleForMessage(message.role),
			status: message.status
				? statusFromString(message.status)
				: response && responseIsLive(response)
					? Status.InProgress
					: Status.Completed,
			modelOperationID: message.modelOperationID ?? previous?.modelOperationID,
			attachmentHandles: message.attachments,
			appContextUpdates: message.appContext,
			outputs: outputs.length > 0 ? outputs : undefined,
			error: message.error ?? response?.error,
			uiContent: message.text ?? previous?.uiContent ?? derived.uiContent,
			uiReasoningContents:
				derived.uiReasoningContents ?? previous?.uiReasoningContents ?? reasoning(response?.thinking, message.id),
			uiToolCalls: response?.toolCalls?.map(projectToolCall) ?? derived.uiToolCalls,
			uiToolOutputs: toolOutputs.length > 0 ? toolOutputs : derived.uiToolOutputs,
			uiCitations: derived.uiCitations,
		};
	}

	private upsertConversationMessage(message: ConversationMessage): void {
		this.rawMessages.set(message.id, message);
		const operation = message.modelOperationID
			? [...this.operations].find(candidate => candidate.responseID === message.modelOperationID)
			: undefined;
		const previous = operation?.messageID
			? this.conversation.messages.find(candidate => candidate.id === operation.messageID)
			: this.conversation.messages.find(candidate => candidate.id === message.id);
		const response = [...this.responses.values()].find(candidate => candidate.messageID === message.id);

		if (operation && operation.messageID && operation.messageID !== message.id) {
			const previousID = operation.messageID;
			this.conversation = {
				...this.conversation,
				messages: this.conversation.messages.filter(candidate => candidate.id !== previousID),
			};
			this.operationByMessage.delete(previousID);
			operation.messageID = message.id;
			this.operationByMessage.set(message.id, operation);
		}
		this.upsertUIMessage(this.projectMessage(message, previous, response));
		const item: SessionRuntimeTimelineItem = {
			kind: 'message',
			occurredAtUnixMilli: Date.parse(message.createdAt) || 0,
			tieBreaker: message.id,
			message,
		};
		this.timeline.set(timelineKey(item), item);
	}

	private upsertAppRow(app: WorkflowResponseAppPresentation): void {
		const response = this.responses.get(this.responseKey(app.executionID, app.workItemID));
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
			this.bufferedEvents.length = 0;
			this.bufferOverflowed = true;
		}
		this.bufferedEvents.push(event);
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
			if (operation.messageID && !operation.completed && responseIsLive(this.responses.get(operation.targetKey))) {
				streamingMessageIDs.add(operation.messageID);
			}
		}

		const hasLiveWork =
			[...this.responses.values()].some(r => {
				return responseIsLive(r);
			}) ||
			[...this.executions.values()].some(
				execution =>
					execution.state !== WorkflowExecutionState.Completed &&
					execution.state !== WorkflowExecutionState.Failed &&
					execution.state !== WorkflowExecutionState.Cancelled
			);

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
	return useSyncExternalStore(
		store?.subscribe ?? emptySubscribe,
		store?.getSnapshot ?? (() => EMPTY_VIEW),
		() => EMPTY_VIEW
	);
}
