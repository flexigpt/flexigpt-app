// oxlint-disable max-classes-per-file
import { useSyncExternalStore } from 'react';

import { isRecord } from '@/lib/obj_utils';

import { countDiffDebugEvent, setDiffDebugGauge } from '@/components/markdown/diff/diff_debug';

import type { OutputUnion, ReasoningContent } from '@/appsdk/models/inference';
import type { ConversationMessage, SessionConfiguration } from '@/appsdk/sessions/base';
import type { SessionID } from '@/appsdk/sessions/base_core';
import type { SessionToolCall } from '@/appsdk/sessions/base_tool';
import type {
	SessionRuntimeEvent,
	SessionRuntimeExecutionPresentation,
	SessionRuntimeResponsePresentation,
	SessionRuntimeSnapshot,
	SessionRuntimeTimelineItem,
} from '@/appsdk/sessions/session_runtime';
import type { UIConversation, UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type { WorkflowActionDescriptor, WorkflowTriggerRegistrationPresentation } from '@/appsdk/sessions/workflow';
import type { WorkflowDestinationPreferenceSet } from '@/appsdk/sessions/workflow_base';
import type { UIToolCall } from '@/appsdk/tools/ui_tool';
import type { MessageStreamSource } from '@/chats/messages/message_stream_snapshot';
import { RoleEnum, Status, ToolType } from '@/appsdk/models/inference';
import {
	SessionMessageRole,
	SessionRuntimeEventKind,
	SessionTurnState as SessionTurnStateValue,
} from '@/appsdk/sessions/base';
import { SessionToolCallState } from '@/appsdk/sessions/base_tool';
import { sessionResponseKey, SessionRuntimeReadState } from '@/appsdk/sessions/session_runtime';
import { WorkflowExecutionState } from '@/appsdk/sessions/workflow';
import { toolStoreChoiceTypeFromInference } from '@/appsdk/tools/tool';
import { UIToolCallStatus } from '@/appsdk/tools/ui_tool';
import { deriveUIFieldsFromOutputUnion } from '@/chats/workflowsession/completion_output_projection';
import { decodeWorkflowSessionOpaqueJSON } from '@/chats/workflowsession/opaque_json';

const EMPTY_SUBSCRIBE = () => () => {};

export type SessionRuntimeResyncReason =
	'response-cursor-gap' | 'session-cursor-gap' | 'workflow-cursor-gap' | 'invalid-response-cursor';

export interface SessionRuntimeView {
	sessionID: SessionID;
	hydrated: boolean;
	readState: SessionRuntimeReadState;
	title: string;
	conversation: UIConversation;
	composerConfiguration: SessionConfiguration;
	sessionRevision: number;
	workflowRevision: number;
	sessionEventSequence: number;
	workflowEventSequence: number;
	foregroundExecutionID?: string;
	closing?: SessionRuntimeSnapshot['closing'];
	responses: readonly SessionRuntimeResponsePresentation[];
	executions: readonly SessionRuntimeExecutionPresentation[];
	actions: WorkflowActionDescriptor[];
	timeline: SessionRuntimeTimelineItem[];
	triggers: WorkflowTriggerRegistrationPresentation[];
	destinationPreferences: WorkflowDestinationPreferenceSet[];
	streamingMessageIDs: ReadonlySet<string>;
	responseTimingByMessageID: ReadonlyMap<string, { startedAt?: string; finishedAt?: string }>;
	hasLiveWork: boolean;
	needsResync?: SessionRuntimeResyncReason;
}

class ResponseStreamSource implements MessageStreamSource {
	private version = 0;
	private text = '';
	private thinking = '';
	private readonly listeners = new Set<() => void>();

	public readonly subscribe = (callback: () => void): (() => void) => {
		this.listeners.add(callback);
		return () => {
			this.listeners.delete(callback);
		};
	};

	public readonly getVersionSnapshot = (): number => this.version;
	public readonly getText = (): string => this.text;
	public readonly getThinking = (): string => this.thinking;

	public appendText(value: string): void {
		if (!value) {
			return;
		}
		this.text += value;
		this.publish();
	}

	public appendThinking(value: string): void {
		if (!value) {
			return;
		}
		this.thinking += value;
		this.publish();
	}

	public replace(text: string, thinking = ''): void {
		if (this.text === text && this.thinking === thinking) {
			return;
		}
		this.text = text;
		this.thinking = thinking;
		this.publish();
	}

	public dispose(): void {
		this.listeners.clear();
	}

	private publish(): void {
		this.version += 1;
		for (const listener of this.listeners) {
			listener();
		}
	}
}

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
			return Status.Incomplete;
		case Status.Completed:
			return Status.Completed;
		default:
			return Status.Completed;
	}
}

function statusFromResponse(response: SessionRuntimeResponsePresentation): Status {
	switch (response.state) {
		case SessionTurnStateValue.Queued:
		case SessionTurnStateValue.Running:
		case SessionTurnStateValue.Waiting:
		case SessionTurnStateValue.Paused:
		case SessionTurnStateValue.Cancelling:
			return Status.InProgress;
		case SessionTurnStateValue.Failed:
			return Status.Failed;
		case SessionTurnStateValue.Cancelled:
			return Status.Cancelled;
		default:
			return statusFromString(response.status);
	}
}

function responseIsLive(response: SessionRuntimeResponsePresentation): boolean {
	return (
		response.state === SessionTurnStateValue.Queued ||
		response.state === SessionTurnStateValue.Running ||
		response.state === SessionTurnStateValue.Waiting ||
		response.state === SessionTurnStateValue.Paused ||
		response.state === SessionTurnStateValue.Cancelling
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

function outputUnions(message: ConversationMessage): OutputUnion[] {
	const result: OutputUnion[] = [];

	for (const value of message.protocolOutputs ?? []) {
		const decoded = decodeWorkflowSessionOpaqueJSON(value);
		if (isRecord(decoded)) {
			result.push(decoded as unknown as OutputUnion);
		}
	}

	return result;
}

function reasoning(thinking: string | undefined, id: string): ReasoningContent[] | undefined {
	if (!thinking?.trim()) {
		return undefined;
	}

	return [
		{
			id: `session-runtime-thinking:${id}`,
			role: RoleEnum.Assistant,
			thinking: [thinking],
		},
	];
}

function projectMessage(
	message: ConversationMessage,
	response: SessionRuntimeResponsePresentation | undefined
): UIConversationMessage {
	const outputs = outputUnions(message);
	const derived = outputs.length > 0 ? deriveUIFieldsFromOutputUnion(outputs, new Map()) : { uiContent: '' };
	const responseText = response?.text;
	const responseThinking = response?.thinking;

	return {
		id: message.id,
		createdAt: message.createdAt,
		role: roleForMessage(message.role),
		status: response ? statusFromResponse(response) : statusFromString(message.status),
		modelOperationID: message.modelOperationID,
		attachmentHandles: message.attachments ?? undefined,
		appContextUpdates: message.appContext ?? undefined,
		outputs: outputs.length > 0 ? outputs : undefined,
		error:
			(response?.error ?? message.error) === undefined
				? undefined
				: ((response?.error ?? message.error) as UIConversationMessage['error']),
		uiContent: responseText ?? message.text ?? derived.uiContent,
		uiReasoningContents: responseThinking ? reasoning(responseThinking, message.id) : derived.uiReasoningContents,
		uiToolCalls: response?.toolCalls?.map(projectToolCall) ?? derived.uiToolCalls,
		uiToolOutputs: derived.uiToolOutputs,
		uiCitations: derived.uiCitations,
	};
}

function syntheticResponseMessage(
	id: string,
	at: string,
	response: SessionRuntimeResponsePresentation,
	text: string,
	thinking: string
): UIConversationMessage {
	return {
		id,
		createdAt: at,
		role: RoleEnum.Assistant,
		status: statusFromResponse(response),
		// This is a local presentation identity only. It is never used in a
		// backend command and is replaced by response.messageID when available.
		modelOperationID: `runtime-response:${response.executionID}:${response.workItemID}`,
		error: response.error as UIConversationMessage['error'],
		uiContent: text,
		uiReasoningContents: reasoning(thinking, id),
		uiToolCalls: response.toolCalls?.map(projectToolCall),
	};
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
		sessionRevision: 0,
		workflowRevision: 0,
		sessionEventSequence: 0,
		workflowEventSequence: 0,
		responses: [],
		executions: [],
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
const emptySubscribe = () => EMPTY_SUBSCRIBE;

export class SessionRuntimeStore {
	private readonly listeners = new Set<() => void>();
	private readonly bufferedEvents: SessionRuntimeEvent[] = [];
	private readonly responses = new Map<string, SessionRuntimeResponsePresentation>();
	private readonly responseMessageIDs = new Map<string, string>();
	private readonly streams = new Map<string, ResponseStreamSource>();
	private readonly responseCursor = new Map<string, number>();
	private readonly responseTiming = new Map<string, { startedAt?: string; finishedAt?: string }>();
	private readonly executions = new Map<string, SessionRuntimeExecutionPresentation>();
	private readonly timeline = new Map<string, SessionRuntimeSnapshot['presentation']['timeline'][number]>();

	private hydrated = false;
	private destroyed = false;
	private sessionCursor = 0;
	private workflowCursor = 0;
	private sessionRevision = 0;
	private workflowRevision = 0;
	private title = '';
	private conversation = emptyView().conversation;
	private composerConfiguration: SessionConfiguration = {};
	private foregroundExecutionID: string | undefined;
	private closing: SessionRuntimeSnapshot['closing'];
	private actions: SessionRuntimeSnapshot['presentation']['actions'] = [];
	private triggers: SessionRuntimeSnapshot['triggers'] = [];
	private destinationPreferences: SessionRuntimeSnapshot['destinationPreferences'] = [];
	private needsResync: SessionRuntimeResyncReason | undefined;
	private snapshot: SessionRuntimeView;
	// oxlint-disable-next-line no-unused-private-class-members
	private createdAt = '';
	// oxlint-disable-next-line no-unused-private-class-members
	private updatedAt = '';

	public constructor(public readonly sessionID: SessionID) {
		this.snapshot = emptyView(sessionID);
		setDiffDebugGauge('runtimeSessionStores', 1);
	}

	public readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	public readonly getSnapshot = (): SessionRuntimeView => this.snapshot;

	public getStreamSourceForMessage(messageID: string): MessageStreamSource | undefined {
		for (const [responseKey, candidateMessageID] of this.responseMessageIDs) {
			if (candidateMessageID === messageID) {
				return this.streams.get(responseKey);
			}
		}
		return undefined;
	}

	public isResponseBusyForMessage(messageID: string): boolean {
		for (const [responseKey, candidateMessageID] of this.responseMessageIDs) {
			if (candidateMessageID === messageID) {
				const response = this.responses.get(responseKey);
				return response ? responseIsLive(response) : false;
			}
		}
		return false;
	}

	public hydrate(snapshot: SessionRuntimeSnapshot): void {
		if (this.destroyed || snapshot.sessionID !== this.sessionID) {
			return;
		}

		this.hydrated = true;
		this.needsResync = undefined;
		this.sessionCursor = snapshot.sessionEventSequence;
		this.workflowCursor = snapshot.workflowEventSequence;
		this.sessionRevision = snapshot.sessionRevision;
		this.workflowRevision = snapshot.workflowRevision;
		this.title = snapshot.title ?? snapshot.conversation.title ?? '';
		this.createdAt = snapshot.createdAt;
		this.updatedAt = snapshot.updatedAt;
		this.composerConfiguration = structuredClone(snapshot.composerConfiguration.configuration);
		this.foregroundExecutionID = snapshot.foregroundExecutionID;
		this.closing = snapshot.closing;
		this.actions = snapshot.presentation.actions;
		this.triggers = snapshot.triggers;
		this.destinationPreferences = snapshot.destinationPreferences;

		this.responses.clear();
		this.responseMessageIDs.clear();
		this.responseCursor.clear();
		this.responseTiming.clear();
		for (const response of snapshot.presentation.responses) {
			const key = this.responseKey(response.executionID, response.workItemID);
			this.responses.set(key, response);
			this.responseCursor.set(key, response.responseSequence);
			if (response.messageID) {
				this.responseMessageIDs.set(key, response.messageID);
			}
			const stream = this.streamFor(key);
			stream.replace(response.text ?? '', response.thinking ?? '');
		}

		this.executions.clear();
		for (const execution of snapshot.presentation.executions) {
			this.executions.set(execution.executionID, execution);
		}

		this.timeline.clear();
		for (const item of snapshot.presentation.timeline) {
			this.timeline.set(`${item.kind}\u0000${item.tieBreaker}`, item);
		}

		this.conversation = {
			schemaVersion: snapshot.conversation.schemaVersion,
			id: snapshot.sessionID,
			title: this.title,
			createdAt: snapshot.conversation.createdAt || snapshot.createdAt,
			updatedAt: snapshot.conversation.updatedAt || snapshot.updatedAt,
			messages: snapshot.conversation.messages.map(message => {
				const response = [...this.responses.values()].find(candidate => candidate.messageID === message.id);
				return projectMessage(message, response);
			}),
		};

		for (const [key, response] of this.responses) {
			if (response.messageID && !this.conversation.messages.some(message => message.id === response.messageID)) {
				this.upsertResponseMessage(key, response, snapshot.updatedAt);
			}
		}

		const buffered = [...this.bufferedEvents];
		this.bufferedEvents.length = 0;
		this.publish();

		for (const event of buffered) {
			this.receive(event);
		}
	}

	public receive(event: SessionRuntimeEvent): void {
		if (this.destroyed || event.sessionID !== this.sessionID) {
			return;
		}

		countDiffDebugEvent('runtimeSessionEventsReceived');

		if (!this.hydrated) {
			this.bufferedEvents.push(event);
			countDiffDebugEvent('runtimeSessionEventsBuffered');
			setDiffDebugGauge('runtimeSessionBufferedEvents', this.bufferedEvents.length);
			return;
		}

		if (!this.acceptCursor(event)) {
			return;
		}

		this.applySessionState(event);
		if (event.execution) {
			this.executions.set(event.execution.executionID, event.execution);
		}
		if (event.activity) {
			this.timeline.set(`activity\u0000${event.activity.id}`, {
				kind: 'activity',
				occurredAtUnixMilli: Date.parse(event.activity.createdAt) || Date.now(),
				tieBreaker: event.activity.id,
				activity: event.activity,
			});
		}
		if (event.response) {
			this.upsertResponse(event.response, event.at);
		}
		if (event.message) {
			this.upsertMessage(projectMessage(event.message, this.responseForMessage(event.message.id)));
		}

		switch (event.kind) {
			case SessionRuntimeEventKind.SessionDeleted:
				this.publish(SessionRuntimeReadState.Deleted);
				return;

			case SessionRuntimeEventKind.ResponseTextDelta:
				this.applyResponseDelta(event, 'text');
				return;

			case SessionRuntimeEventKind.ResponseThinkingDelta:
				this.applyResponseDelta(event, 'thinking');
				return;

			case SessionRuntimeEventKind.ResponseCompleted:
				this.applyResponseCompleted(event);
				return;

			case SessionRuntimeEventKind.ConversationMessageAdded:
			case SessionRuntimeEventKind.ResponseChanged:
			case SessionRuntimeEventKind.ExecutionChanged:
			case SessionRuntimeEventKind.WorkChanged:
			case SessionRuntimeEventKind.WaitChanged:
			case SessionRuntimeEventKind.RecoveryApplied:
			case SessionRuntimeEventKind.SessionChanged:
			case SessionRuntimeEventKind.SessionCreated:
				this.publish();
		}
	}

	public dispose(): void {
		if (this.destroyed) {
			return;
		}

		this.destroyed = true;
		for (const stream of this.streams.values()) {
			stream.dispose();
		}
		this.streams.clear();
		this.listeners.clear();
	}

	private responseKey(executionID: string, workItemID: string): string {
		return sessionResponseKey(this.sessionID, executionID, workItemID);
	}

	private streamFor(responseKey: string): ResponseStreamSource {
		let stream = this.streams.get(responseKey);
		if (!stream) {
			stream = new ResponseStreamSource();
			this.streams.set(responseKey, stream);
			setDiffDebugGauge('runtimeSessionStreamSources', this.streams.size);
		}
		return stream;
	}

	private responseForMessage(messageID: string): SessionRuntimeResponsePresentation | undefined {
		for (const [key, candidateMessageID] of this.responseMessageIDs) {
			if (candidateMessageID === messageID) {
				return this.responses.get(key);
			}
		}
		return undefined;
	}

	private applySessionState(event: SessionRuntimeEvent): void {
		this.sessionRevision = event.session.revision;
		this.workflowRevision = event.session.workflowRevision;
		this.title = event.session.title ?? this.title;
		this.foregroundExecutionID = event.session.foregroundExecutionID ?? this.foregroundExecutionID;
		this.closing = event.session.closing ?? this.closing;

		if (event.session.composerConfiguration) {
			this.composerConfiguration = structuredClone(event.session.composerConfiguration.configuration);
			countDiffDebugEvent('runtimeComposerConfigurationUpdates');
		}

		if (this.conversation.title !== this.title) {
			this.conversation = {
				...this.conversation,
				title: this.title,
			};
		}
	}

	private applyResponseDelta(event: SessionRuntimeEvent, kind: 'text' | 'thinking'): void {
		const key = this.requireResponseKey(event);
		if (!key || !event.responseDelta?.text) {
			return;
		}

		const response = this.responses.get(key) ?? this.createRunningResponse(event);
		if (!response) {
			return;
		}

		this.responses.set(key, response);
		const stream = this.streamFor(key);
		if (kind === 'text') {
			stream.appendText(event.responseDelta.text);
			countDiffDebugEvent('runtimeResponseTextDeltas');
		} else {
			stream.appendThinking(event.responseDelta.text);
			countDiffDebugEvent('runtimeResponseThinkingDeltas');
		}

		this.upsertResponseMessage(key, response, event.at);
		this.publish();
	}

	private applyResponseCompleted(event: SessionRuntimeEvent): void {
		const key = this.requireResponseKey(event);
		const completed = event.responseCompleted;
		if (!key || !completed) {
			return;
		}

		const prior = this.responses.get(key) ?? this.createRunningResponse(event);
		if (!prior) {
			return;
		}

		const response: SessionRuntimeResponsePresentation = {
			...prior,
			...event.response,
			executionID: event.executionID ?? prior.executionID,
			workItemID: event.workItemID ?? prior.workItemID,
			responseSequence: event.responseSequence ?? prior.responseSequence,
			messageID: completed.messageID ?? event.response?.messageID ?? prior.messageID,
			status: completed.messageStatus ?? event.response?.status ?? prior.status,
			text: completed.text,
			thinking: completed.thinking,
			error: completed.error,
		};

		this.responses.set(key, response);
		if (response.messageID) {
			this.responseMessageIDs.set(key, response.messageID);
		}

		this.streamFor(key).replace(completed.text, completed.thinking ?? '');
		this.upsertResponseMessage(key, response, event.at);

		const messageID = this.responseMessageIDs.get(key);
		if (messageID) {
			const priorTiming = this.responseTiming.get(messageID);
			this.responseTiming.set(messageID, {
				...priorTiming,
				finishedAt: event.at,
			});
		}

		countDiffDebugEvent('runtimeResponseCompleted');
		this.publish();
	}

	private upsertResponse(response: SessionRuntimeResponsePresentation, at: string): void {
		const key = this.responseKey(response.executionID, response.workItemID);
		this.responses.set(key, response);
		this.responseCursor.set(key, response.responseSequence);
		if (response.messageID) {
			this.responseMessageIDs.set(key, response.messageID);
		}

		this.streamFor(key).replace(response.text ?? '', response.thinking ?? '');
		this.upsertResponseMessage(key, response, at);
	}

	private createRunningResponse(event: SessionRuntimeEvent): SessionRuntimeResponsePresentation | undefined {
		if (!event.executionID || !event.workItemID) {
			this.requireResync('invalid-response-cursor');
			return undefined;
		}

		return {
			executionID: event.executionID,
			workItemID: event.workItemID,
			revision: 0,
			responseSequence: event.responseSequence ?? 0,
			state: SessionTurnStateValue.Running,
			continuation: {
				revision: 0,
			},
		};
	}

	private upsertResponseMessage(responseKey: string, response: SessionRuntimeResponsePresentation, at: string): void {
		const previousID = this.responseMessageIDs.get(responseKey);
		const messageID = response.messageID ?? previousID ?? `runtime-response:${responseKey}`;
		const stream = this.streamFor(responseKey);
		const next = syntheticResponseMessage(messageID, at, response, stream.getText(), stream.getThinking());

		if (previousID && previousID !== messageID) {
			this.conversation = {
				...this.conversation,
				messages: this.conversation.messages.map(message => (message.id === previousID ? next : message)),
			};
		} else {
			this.upsertMessage(next);
		}

		this.responseMessageIDs.set(responseKey, messageID);
		const timing = this.responseTiming.get(messageID);
		this.responseTiming.set(messageID, {
			startedAt: timing?.startedAt ?? at,
			finishedAt: responseIsLive(response) ? undefined : timing?.finishedAt,
		});
	}

	private upsertMessage(next: UIConversationMessage): void {
		const index = this.conversation.messages.findIndex(message => message.id === next.id);
		const messages =
			index < 0
				? [...this.conversation.messages, next]
				: this.conversation.messages.map((message, current) => (current === index ? { ...message, ...next } : message));

		this.conversation = {
			...this.conversation,
			messages,
		};
	}

	private requireResponseKey(event: SessionRuntimeEvent): string | undefined {
		if (!event.executionID || !event.workItemID) {
			this.requireResync('invalid-response-cursor');
			return undefined;
		}
		return this.responseKey(event.executionID, event.workItemID);
	}

	private acceptCursor(event: SessionRuntimeEvent): boolean {
		if (event.responseSequence && event.responseSequence > 0) {
			const key = this.requireResponseKey(event);
			if (!key) {
				return false;
			}

			const previous = this.responseCursor.get(key) ?? 0;
			if (event.responseSequence <= previous) {
				countDiffDebugEvent('runtimeResponseCursorDuplicates');
				return false;
			}
			if (previous > 0 && event.responseSequence > previous + 1) {
				this.requireResync('response-cursor-gap');
				return false;
			}

			this.responseCursor.set(key, event.responseSequence);
			return true;
		}

		if (event.sessionEventSequence && event.sessionEventSequence > 0) {
			if (event.sessionEventSequence <= this.sessionCursor) {
				countDiffDebugEvent('runtimeSessionCursorDuplicates');
				return false;
			}
			if (this.sessionCursor > 0 && event.sessionEventSequence > this.sessionCursor + 1) {
				this.requireResync('session-cursor-gap');
				return false;
			}

			this.sessionCursor = event.sessionEventSequence;
			return true;
		}

		if (event.sequence <= this.workflowCursor) {
			countDiffDebugEvent('runtimeWorkflowCursorDuplicates');
			return false;
		}
		if (this.workflowCursor > 0 && event.sequence > this.workflowCursor + 1) {
			this.requireResync('workflow-cursor-gap');
			return false;
		}

		this.workflowCursor = event.sequence;
		return true;
	}

	private requireResync(reason: SessionRuntimeResyncReason): void {
		if (this.needsResync) {
			return;
		}

		this.needsResync = reason;
		countDiffDebugEvent('runtimeSessionCursorGaps');
		this.publish();
	}

	private publish(readState: SessionRuntimeReadState = SessionRuntimeReadState.Available): void {
		const streamingMessageIDs = new Set<string>();
		for (const [key, response] of this.responses) {
			if (!responseIsLive(response)) {
				continue;
			}
			const messageID = this.responseMessageIDs.get(key);
			if (messageID) {
				streamingMessageIDs.add(messageID);
			}
		}

		const hasLiveWork =
			streamingMessageIDs.size > 0 ||
			[...this.executions.values()].some(
				execution =>
					execution.state !== WorkflowExecutionState.Completed &&
					execution.state !== WorkflowExecutionState.Failed &&
					execution.state !== WorkflowExecutionState.Cancelled
			);

		this.snapshot = {
			sessionID: this.sessionID,
			hydrated: this.hydrated,
			readState,
			title: this.title,
			conversation: this.conversation,
			composerConfiguration: this.composerConfiguration,
			sessionRevision: this.sessionRevision,
			workflowRevision: this.workflowRevision,
			sessionEventSequence: this.sessionCursor,
			workflowEventSequence: this.workflowCursor,
			foregroundExecutionID: this.foregroundExecutionID,
			closing: this.closing,
			responses: [...this.responses.values()],
			executions: [...this.executions.values()],
			actions: this.actions,
			timeline: [...this.timeline.values()],
			triggers: this.triggers,
			destinationPreferences: this.destinationPreferences,
			streamingMessageIDs,
			responseTimingByMessageID: new Map(this.responseTiming),
			hasLiveWork,
			...(this.needsResync ? { needsResync: this.needsResync } : {}),
		};

		countDiffDebugEvent('runtimeSessionStorePublishes');
		setDiffDebugGauge('runtimeSessionBufferedEvents', this.bufferedEvents.length);
		setDiffDebugGauge('runtimeSessionStreamSources', this.streams.size);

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
