import { isRecord } from '@/lib/obj_utils';

import type { SessionActionRegistry } from '@/apis/sessions/session_action_registry';

import type { AppCitation, AppContentBlock, AppMedia, AppReasoningText } from '@/appsdk/contexts/app_content';
import type { JSONObject, JSONSchema, JSONValue } from '@/appsdk/jsonschema/json';
import type { ToolOutputItemUnion } from '@/appsdk/models/inference';
import type { Continuation, ConversationMessage, ModelOperation, Turn } from '@/appsdk/sessions/base';
import type { SessionID, TurnID } from '@/appsdk/sessions/base_core';
import type { SessionToolCall, SessionToolResult, TurnWait } from '@/appsdk/sessions/base_tool';
import type { AppRuntimeAction } from '@/appsdk/sessions/session_action';
import type { IBaseSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type {
	AppAttentionItem,
	AppContinuationView,
	AppExecutionResultView,
	AppExecutionView,
	AppMessageView,
	AppResponseView,
	AppSessionView,
	AppSessionViewRead,
	AppToolCallView,
	AppToolResultView,
	AppViewObservation,
	AppViewProblem,
} from '@/appsdk/sessions/session_view';
import type { AppViewReadOptions, ISessionViewAppAPI } from '@/appsdk/sessions/session_view_app_interface';
import type { UIWorkflowSessionSnapshotObservation } from '@/appsdk/sessions/ui_workflow';
import type {
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowActionDescriptor,
	WorkflowExecutionID,
	WorkflowExecutionPresentation,
	WorkflowWait,
} from '@/appsdk/sessions/workflow';
import type { WorkflowSelectionRequest } from '@/appsdk/sessions/workflow_base';
import { AppContentKind, AppMediaSourceKind, AppReasoningKind } from '@/appsdk/contexts/app_content';
import { ContentItemKind } from '@/appsdk/models/inference';
import { SessionMessageRole, SessionOperationState, SessionTurnState } from '@/appsdk/sessions/base';
import { SessionToolCallState, SessionWaitKind, SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import {
	AppAttentionKind,
	AppMessageSource,
	AppOutputState,
	AppSessionViewState,
	AppToolState,
	AppViewObservationKind,
} from '@/appsdk/sessions/session_view';
import {
	UIWorkflowSessionSnapshotObservationKind,
	UIWorkflowSessionTurnObservationKind,
} from '@/appsdk/sessions/ui_workflow';
import {
	UnifiedSessionReadState,
	WorkflowExecutionOutcomeKind,
	WorkflowExecutionState,
	WorkflowWaitKind,
	WorkflowWaitStatus,
} from '@/appsdk/sessions/workflow';

interface MappedAction {
	readonly descriptor: WorkflowActionDescriptor;
	readonly action: AppRuntimeAction;
}

interface SessionObservationState {
	readonly sessionID: SessionID;
	readonly listeners: Set<(value: AppViewObservation<AppSessionViewRead>) => void>;
	unsubscribe: () => void;
	lastSnapshot?: UnifiedSessionSnapshot;
	lastReadable?: AppSessionViewRead;
}

interface BaseWaitContext {
	readonly turnID: TurnID;
	readonly wait: TurnWait;
}

interface WorkflowWaitContext {
	readonly executionID: WorkflowExecutionID;
	readonly workflowDisplayName?: string;
	readonly wait: WorkflowWait;
}

interface MessageProjectionContext {
	readonly sessionID: SessionID;
	readonly turnID?: TurnID;
	readonly turn?: Turn;
	readonly actions: readonly MappedAction[];
	readonly executionID?: WorkflowExecutionID;
}

interface ProtocolProjection {
	readonly content: AppContentBlock[];
	readonly reasoning: AppReasoningText[];
}

function toJSONValue(value: unknown): JSONValue | undefined {
	if (value === undefined) {
		return undefined;
	}

	try {
		const serialized = JSON.stringify(value);
		if (serialized === undefined) {
			return undefined;
		}

		return JSON.parse(serialized) as JSONValue;
	} catch {
		return undefined;
	}
}

function toJSONSchema(value: unknown): JSONSchema | undefined {
	if (typeof value === 'boolean') {
		return value;
	}
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		return value as JSONObject;
	}

	return undefined;
}

function toProblem(error: unknown, fallbackCode = 'observation-error'): AppViewProblem {
	const record = isRecord(error) ? error : undefined;
	if (record && typeof record.code === 'string' && typeof record.message === 'string') {
		return { code: record.code, message: record.message };
	}
	if (error instanceof Error) {
		return { code: fallbackCode, message: error.message };
	}

	return { code: fallbackCode, message: String(error) };
}

function citationsFrom(value: unknown): readonly AppCitation[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}

	const citations: AppCitation[] = [];
	for (const item of value) {
		const record = isRecord(item) ? item : undefined;
		const urlCitation = record && isRecord(record.urlCitation) ? record.urlCitation : undefined;
		if (!urlCitation || typeof urlCitation.url !== 'string') {
			continue;
		}

		const range =
			typeof urlCitation.startIndex === 'number' &&
			typeof urlCitation.endIndex === 'number' &&
			urlCitation.startIndex <= urlCitation.endIndex
				? { start: urlCitation.startIndex, end: urlCitation.endIndex }
				: undefined;

		const citation: AppCitation = {
			url: urlCitation.url,
			...(typeof urlCitation.title === 'string' ? { title: urlCitation.title } : {}),
			...(typeof urlCitation.citedText === 'string' ? { citedText: urlCitation.citedText } : {}),
			...(range ? { range } : {}),
		};

		citations.push(citation);
	}

	return citations.length > 0 ? citations : undefined;
}

function mediaFromFields(
	fields: Record<string, unknown>,
	nameKeys: readonly string[],
	mimeKeys: readonly string[],
	urlKeys: readonly string[],
	dataKeys: readonly string[]
): AppMedia | undefined {
	const displayName =
		nameKeys.map(key => fields[key]).find((value): value is string => typeof value === 'string' && value.length > 0) ??
		'Media';
	const mediaType =
		mimeKeys.map(key => fields[key]).find((value): value is string => typeof value === 'string' && value.length > 0) ??
		'';
	const url = urlKeys
		.map(key => fields[key])
		.find((value): value is string => typeof value === 'string' && value.length > 0);
	const data = dataKeys
		.map(key => fields[key])
		.find((value): value is string => typeof value === 'string' && value.length > 0);

	if (url) {
		return {
			sourceKind: AppMediaSourceKind.URL,
			displayName,
			mediaType,
			url,
		};
	}
	if (data) {
		return {
			sourceKind: AppMediaSourceKind.Base64,
			displayName,
			mediaType,
			base64Data: data,
		};
	}

	return undefined;
}

function unsupportedBlock(key: string, label: string, explanation: string): AppContentBlock {
	return {
		key,
		kind: AppContentKind.Unsupported,
		label,
		explanation,
	};
}

function contentBlockFromProtocolItem(item: unknown, key: string): AppContentBlock | undefined {
	if (!isRecord(item)) {
		return undefined;
	}

	const kind = item.kind as ContentItemKind | undefined;
	switch (kind) {
		case ContentItemKind.Text: {
			const textItem = isRecord(item.textItem) ? item.textItem : undefined;
			const text = textItem?.text;
			if (typeof text !== 'string') {
				return undefined;
			}

			return {
				key,
				kind: AppContentKind.Text,
				text,
				citations: citationsFrom(textItem?.citations),
			};
		}
		case ContentItemKind.Refusal: {
			const refusalItem = isRecord(item.refusalItem) ? item.refusalItem : undefined;
			const refusal = refusalItem?.refusal;
			if (typeof refusal !== 'string') {
				return undefined;
			}

			return {
				key,
				kind: AppContentKind.Refusal,
				text: refusal,
			};
		}
		case ContentItemKind.Image: {
			const imageItem = isRecord(item.imageItem) ? item.imageItem : undefined;
			const media = imageItem
				? mediaFromFields(imageItem, ['imageName'], ['imageMIME'], ['imageURL'], ['imageData'])
				: undefined;
			if (!media) {
				return unsupportedBlock(key, 'Image', 'Image content has no data or URL.');
			}

			return {
				key,
				kind: AppContentKind.Image,
				media,
			};
		}
		case ContentItemKind.File: {
			const fileItem = isRecord(item.fileItem) ? item.fileItem : undefined;
			const media = fileItem
				? mediaFromFields(fileItem, ['fileName'], ['fileMIME'], ['fileURL'], ['fileData'])
				: undefined;
			if (!media) {
				return unsupportedBlock(key, 'File', 'File content has no data or URL.');
			}

			return {
				key,
				kind: AppContentKind.File,
				media,
			};
		}
		default:
			return unsupportedBlock(key, 'Content item', 'This content item kind is not supported.');
	}
}

function decodeProtocolOutputs(outputs: readonly unknown[] | undefined, keyPrefix: string): ProtocolProjection {
	const content: AppContentBlock[] = [];
	const reasoning: AppReasoningText[] = [];

	for (const [outputIndex, output] of (outputs ?? []).entries()) {
		if (!isRecord(output)) {
			continue;
		}

		const outputMessage = isRecord(output.outputMessage) ? output.outputMessage : undefined;
		if (outputMessage && Array.isArray(outputMessage.contents)) {
			outputMessage.contents.forEach((item, contentIndex) => {
				const block = contentBlockFromProtocolItem(item, `${keyPrefix}:output:${outputIndex}:content:${contentIndex}`);
				if (block) {
					content.push(block);
				}
			});
		}

		const reasoningMessage = isRecord(output.reasoningMessage) ? output.reasoningMessage : undefined;
		if (reasoningMessage) {
			if (Array.isArray(reasoningMessage.summary)) {
				reasoningMessage.summary.forEach(text => {
					if (typeof text === 'string' && text.length > 0) {
						reasoning.push({
							kind: AppReasoningKind.Summary,
							text,
						});
					}
				});
			}
			if (Array.isArray(reasoningMessage.thinking)) {
				reasoningMessage.thinking.forEach(text => {
					if (typeof text === 'string' && text.length > 0) {
						reasoning.push({
							kind: AppReasoningKind.VisibleText,
							text,
						});
					}
				});
			}
		}
	}

	return { content, reasoning };
}

function contentBlocksFromToolOutputItems(
	items: readonly ToolOutputItemUnion[] | undefined,
	keyPrefix: string
): AppContentBlock[] {
	const output: AppContentBlock[] = [];

	for (const [index, item] of (items ?? []).entries()) {
		const key = `${keyPrefix}:item:${index}`;
		switch (item.kind) {
			case ContentItemKind.Text:
				if (item.textItem?.text !== undefined) {
					output.push({
						key,
						kind: AppContentKind.Text,
						text: item.textItem.text,
						citations: citationsFrom(item.textItem.citations),
					});
				}
				break;
			case ContentItemKind.Image: {
				const imageItem = item.imageItem as unknown as Record<string, unknown> | undefined;
				const media = imageItem
					? mediaFromFields(imageItem, ['imageName'], ['imageMIME'], ['imageURL'], ['imageData'])
					: undefined;
				output.push(
					media
						? { key, kind: AppContentKind.Image, media }
						: unsupportedBlock(key, 'Image', 'Image content has no data or URL.')
				);
				break;
			}
			case ContentItemKind.File: {
				const fileItem = item.fileItem as unknown as Record<string, unknown> | undefined;
				const media = fileItem
					? mediaFromFields(fileItem, ['fileName'], ['fileMIME'], ['fileURL'], ['fileData'])
					: undefined;
				output.push(
					media
						? { key, kind: AppContentKind.File, media }
						: unsupportedBlock(key, 'File', 'File content has no data or URL.')
				);
				break;
			}
			default:
				output.push(unsupportedBlock(key, 'Tool output', 'This tool output kind is not supported.'));
				break;
		}
	}

	return output;
}

function mapToolState(state: SessionToolCallState): AppToolState {
	switch (state) {
		case SessionToolCallState.Proposed:
		case SessionToolCallState.Pending:
		case SessionToolCallState.EvaluationQueued:
		case SessionToolCallState.Ready:
		case SessionToolCallState.ExecutionQueued:
			return AppToolState.Pending;
		case SessionToolCallState.Evaluating:
		case SessionToolCallState.Running:
			return AppToolState.Running;
		case SessionToolCallState.Waiting:
			return AppToolState.Waiting;
		case SessionToolCallState.Resolved:
		case SessionToolCallState.Observed:
			return AppToolState.Succeeded;
		case SessionToolCallState.Failed:
			return AppToolState.Failed;
		case SessionToolCallState.Blocked:
			return AppToolState.Blocked;
		case SessionToolCallState.Uncertain:
			return AppToolState.Uncertain;
		case SessionToolCallState.Cancelled:
			return AppToolState.Cancelled;
	}
}

function mapOperationState(state: SessionOperationState): AppOutputState {
	switch (state) {
		case SessionOperationState.Queued:
		case SessionOperationState.Preparing:
			return AppOutputState.Pending;
		case SessionOperationState.Running:
			return AppOutputState.Streaming;
		case SessionOperationState.Completed:
			return AppOutputState.Completed;
		case SessionOperationState.Failed:
			return AppOutputState.Failed;
		case SessionOperationState.Interrupted:
			return AppOutputState.Incomplete;
		case SessionOperationState.Cancelled:
			return AppOutputState.Cancelled;
	}
}

function mapMessageState(message: ConversationMessage): AppOutputState {
	if (message.error) {
		return AppOutputState.Failed;
	}

	switch (message.status) {
		case 'inProgress':
		case 'queued':
		case 'searching':
			return AppOutputState.Streaming;
		case 'completed':
			return AppOutputState.Completed;
		case 'incomplete':
			return AppOutputState.Incomplete;
		case 'failed':
			return AppOutputState.Failed;
		case 'cancelled':
			return AppOutputState.Cancelled;
		default:
			break;
	}

	if (
		message.role === SessionMessageRole.Assistant &&
		message.text === undefined &&
		(message.toolResults?.length ?? 0) === 0 &&
		(message.protocolOutputs?.length ?? 0) === 0
	) {
		return AppOutputState.Unknown;
	}

	return AppOutputState.Completed;
}

function isTurnProcessing(state: SessionTurnState): boolean {
	return (
		state === SessionTurnState.Queued ||
		state === SessionTurnState.Running ||
		state === SessionTurnState.Waiting ||
		state === SessionTurnState.Paused ||
		state === SessionTurnState.Cancelling
	);
}

function isExecutionProcessing(state: WorkflowExecutionState): boolean {
	return (
		state === WorkflowExecutionState.Queued ||
		state === WorkflowExecutionState.Running ||
		state === WorkflowExecutionState.Waiting ||
		state === WorkflowExecutionState.Paused ||
		state === WorkflowExecutionState.Cancelling
	);
}

function isPendingSessionWait(wait: TurnWait): boolean {
	return wait.status === SessionWaitStatus.Pending || wait.status === SessionWaitStatus.Resolving;
}

function isPendingWorkflowWait(wait: WorkflowWait): boolean {
	return wait.status === WorkflowWaitStatus.Pending || wait.status === WorkflowWaitStatus.Resolving;
}

function shouldIncludeWorkflowWait(wait: WorkflowWait): boolean {
	if (!isPendingWorkflowWait(wait)) {
		return false;
	}

	if (
		wait.request.kind === WorkflowWaitKind.Approval ||
		wait.request.kind === WorkflowWaitKind.Manual ||
		wait.request.kind === WorkflowWaitKind.Human ||
		wait.request.kind === WorkflowWaitKind.Recovery
	) {
		return true;
	}

	return wait.request.allowedResolutions.length > 0;
}

function mapSessionWaitKind(kind: SessionWaitKind): AppAttentionKind {
	switch (kind) {
		case SessionWaitKind.Approval:
			return AppAttentionKind.Approval;
		case SessionWaitKind.ManualToolExecution:
			return AppAttentionKind.ManualExecution;
		case SessionWaitKind.UserInput:
			return AppAttentionKind.UserInput;
		case SessionWaitKind.Authentication:
			return AppAttentionKind.Authentication;
		case SessionWaitKind.Configuration:
			return AppAttentionKind.Configuration;
		case SessionWaitKind.ContinuationReview:
			return AppAttentionKind.ContinuationReview;
		case SessionWaitKind.Recovery:
			return AppAttentionKind.Recovery;
	}
}

function mapWorkflowWaitKind(kind: WorkflowWaitKind): AppAttentionKind {
	switch (kind) {
		case WorkflowWaitKind.Approval:
			return AppAttentionKind.Approval;
		case WorkflowWaitKind.Manual:
			return AppAttentionKind.ManualExecution;
		case WorkflowWaitKind.Human:
			return AppAttentionKind.UserInput;
		case WorkflowWaitKind.Recovery:
			return AppAttentionKind.Recovery;
		default:
			return AppAttentionKind.ContinuationReview;
	}
}

function titleForSessionWait(kind: SessionWaitKind): string {
	switch (kind) {
		case SessionWaitKind.Approval:
			return 'Approval requested';
		case SessionWaitKind.ManualToolExecution:
			return 'Manual tool execution requested';
		case SessionWaitKind.UserInput:
			return 'Input requested';
		case SessionWaitKind.Authentication:
			return 'Authentication requested';
		case SessionWaitKind.Configuration:
			return 'Configuration requested';
		case SessionWaitKind.ContinuationReview:
			return 'Continuation review requested';
		case SessionWaitKind.Recovery:
			return 'Recovery requested';
	}
}

function titleForWorkflowWait(kind: WorkflowWaitKind): string {
	switch (kind) {
		case WorkflowWaitKind.Approval:
			return 'Approval requested';
		case WorkflowWaitKind.Manual:
			return 'Manual execution requested';
		case WorkflowWaitKind.Human:
			return 'Input requested';
		case WorkflowWaitKind.Recovery:
			return 'Recovery requested';
		default:
			return 'Workflow request';
	}
}

function uniqueActions(actions: readonly MappedAction[]): AppRuntimeAction[] {
	const output = new Map<string, AppRuntimeAction>();
	for (const mapped of actions) {
		output.set(mapped.action.reference.id, mapped.action);
	}
	return [...output.values()];
}

function filterWaitActions(actions: readonly MappedAction[], waitID: string, workItemID?: string): AppRuntimeAction[] {
	return uniqueActions(
		actions.filter(
			mapped =>
				mapped.descriptor.waitID === waitID || (workItemID !== undefined && mapped.descriptor.workItemID === workItemID)
		)
	);
}

function filterToolCallActions(actions: readonly MappedAction[], callID: string): AppRuntimeAction[] {
	return uniqueActions(actions.filter(mapped => mapped.descriptor.toolCallID === callID));
}

function mapActions(
	sessionID: SessionID,
	descriptors: readonly WorkflowActionDescriptor[],
	registry: SessionActionRegistry
): MappedAction[] {
	return descriptors.map(descriptor => ({
		descriptor,
		action: registry.register(sessionID, descriptor),
	}));
}

function sessionSnapshotRegresses(candidate: UnifiedSessionSnapshot, current: UnifiedSessionSnapshot): boolean {
	const candidateVector = [
		candidate.base.session.revision,
		candidate.workflow.workflowRevision,
		candidate.baseEventSequence,
		candidate.workflowEventSequence,
	];
	const currentVector = [
		current.base.session.revision,
		current.workflow.workflowRevision,
		current.baseEventSequence,
		current.workflowEventSequence,
	];

	return candidateVector.some((value, index) => value < currentVector[index]);
}

function turnSnapshotRegresses(candidate: UnifiedTurnSnapshot, current: UnifiedTurnSnapshot): boolean {
	return (
		candidate.base.sessionRevision < current.base.sessionRevision ||
		candidate.base.turn.revision < current.base.turn.revision
	);
}

function mapUnifiedState(state: UnifiedSessionReadState): AppSessionViewState {
	switch (state) {
		case UnifiedSessionReadState.Available:
			return AppSessionViewState.Available;
		case UnifiedSessionReadState.Initializing:
			return AppSessionViewState.Initializing;
		case UnifiedSessionReadState.Closing:
			return AppSessionViewState.Closing;
		case UnifiedSessionReadState.Deleted:
			return AppSessionViewState.Deleted;
		case UnifiedSessionReadState.Unavailable:
			return AppSessionViewState.Unavailable;
	}
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
	if (!signal) {
		return promise;
	}
	if (signal.aborted) {
		return Promise.reject(new DOMException('Aborted', 'AbortError'));
	}

	return new Promise<T>((resolve, reject) => {
		const onAbort = () => {
			reject(new DOMException('Aborted', 'AbortError'));
		};
		signal.addEventListener('abort', onAbort, { once: true });
		void promise
			.then(value => {
				signal.removeEventListener('abort', onAbort);
				resolve(value);
			})
			.catch((error: unknown) => {
				signal.removeEventListener('abort', onAbort);
				reject(error);
			});
	});
}

function projectContinuation(continuation: Continuation): AppContinuationView {
	return {
		revision: continuation.revision,
		unconsumed: continuation.consumedRevision === undefined || continuation.revision > continuation.consumedRevision,
		text: continuation.text,
		attachments: continuation.attachments ?? [],
		appContextUpdateCount: continuation.appContext?.length ?? 0,
		configuration: continuation.defaults,
	};
}

function attentionFromBaseWait(key: string, wait: TurnWait, actions: readonly AppRuntimeAction[]): AppAttentionItem {
	return {
		key,
		kind: mapSessionWaitKind(wait.kind),
		title: titleForSessionWait(wait.kind),
		summary: toJSONValue(wait.summary),
		inputSchema: toJSONSchema(wait.inputSchema),
		createdAt: wait.createdAt,
		expiresAt: wait.expiresAt,
		actions: [...actions],
	};
}

function attentionFromWorkflowWait(
	key: string,
	wait: WorkflowWait,
	actions: readonly AppRuntimeAction[],
	workflowDisplayName?: string
): AppAttentionItem {
	return {
		key,
		kind: mapWorkflowWaitKind(wait.request.kind),
		title: titleForWorkflowWait(wait.request.kind),
		summary: toJSONValue(wait.request.summary),
		inputSchema: toJSONSchema(wait.request.inputSchema),
		workflowDisplayName,
		createdAt: wait.createdAt,
		expiresAt: wait.request.deadline,
		actions: [...actions],
	};
}

function hasOperationOutput(operation: ModelOperation): boolean {
	return Boolean(
		(operation.streamedText && operation.streamedText.length > 0) ||
		(operation.streamedThinking && operation.streamedThinking.length > 0) ||
		(operation.current.text && operation.current.text.length > 0) ||
		(operation.current.toolResults && operation.current.toolResults.length > 0)
	);
}

function collectBaseWaits(snapshot: UnifiedSessionSnapshot): BaseWaitContext[] {
	const output: BaseWaitContext[] = [];
	for (const turn of snapshot.base.turns) {
		for (const wait of turn.waits ?? []) {
			if (isPendingSessionWait(wait)) {
				output.push({ turnID: turn.id, wait });
			}
		}
	}
	return output;
}

function collectWorkflowWaits(snapshot: UnifiedSessionSnapshot): WorkflowWaitContext[] {
	const output: WorkflowWaitContext[] = [];
	for (const execution of snapshot.workflow.executions) {
		for (const wait of execution.waits) {
			if (shouldIncludeWorkflowWait(wait)) {
				output.push({
					executionID: execution.id,
					workflowDisplayName: execution.origin?.display?.workflowName,
					wait,
				});
			}
		}
	}
	return output;
}

export class SessionViewAPI implements ISessionViewAppAPI {
	private readonly sessionObservers = new Map<SessionID, SessionObservationState>();
	private readonly disposers = new Set<() => void>();

	constructor(
		private readonly session: IBaseSessionAppAPI,
		private readonly registry: SessionActionRegistry
	) {}

	async readSession(sessionID: SessionID, options?: AppViewReadOptions): Promise<AppSessionViewRead> {
		const readPromise: Promise<UnifiedSessionReadResult> = options?.refresh
			? this.session.refreshSession(sessionID).then(snapshot => ({
					state: UnifiedSessionReadState.Available,
					snapshot,
				}))
			: this.session.getSessionReadResult(sessionID);

		const result = await raceWithAbort(readPromise, options?.signal);

		return this.toSessionReadResult(result);
	}

	observeSession(sessionID: SessionID, listener: (value: AppViewObservation<AppSessionViewRead>) => void): () => void {
		let state = this.sessionObservers.get(sessionID);
		if (!state) {
			const created: SessionObservationState = {
				sessionID,
				listeners: new Set(),
				unsubscribe: () => undefined,
			};
			state = created;
			this.sessionObservers.set(sessionID, state);
			created.unsubscribe = this.session.observeSession(sessionID, observation => {
				this.handleSessionObservation(created, observation);
			});
		}

		state.listeners.add(listener);

		const cleanup = () => {
			const current = this.sessionObservers.get(sessionID);
			if (!current) {
				return;
			}
			current.listeners.delete(listener);
			if (current.listeners.size === 0) {
				current.unsubscribe();
				this.sessionObservers.delete(sessionID);
			}
			this.disposers.delete(cleanup);
		};
		this.disposers.add(cleanup);

		return cleanup;
	}

	async readExecution(
		sessionID: SessionID,
		executionID: WorkflowExecutionID,
		options?: AppViewReadOptions
	): Promise<AppExecutionView> {
		const read = await this.readSession(sessionID, options);
		const execution = read.view?.executions.find(value => value.executionID === executionID);
		if (!execution) {
			throw new Error(`Execution ${executionID} is not available in this Session view.`);
		}

		return execution;
	}

	observeExecution(
		sessionID: SessionID,
		executionID: WorkflowExecutionID,
		listener: (value: AppViewObservation<AppExecutionView>) => void
	): () => void {
		let lastReadable: AppExecutionView | undefined;

		const unsubscribe = this.observeSession(sessionID, observation => {
			switch (observation.kind) {
				case AppViewObservationKind.Snapshot: {
					const execution = observation.value?.view?.executions.find(value => value.executionID === executionID);
					if (!execution) {
						listener({
							kind: AppViewObservationKind.Unavailable,
							value: lastReadable,
						});
						return;
					}

					lastReadable = execution;
					listener({
						kind: AppViewObservationKind.Snapshot,
						value: execution,
					});
					return;
				}
				case AppViewObservationKind.Deleted:
					lastReadable = undefined;
					listener({ kind: AppViewObservationKind.Deleted });
					return;
				case AppViewObservationKind.Error:
					listener({
						kind: AppViewObservationKind.Error,
						problem: observation.problem ?? { code: 'observation-error', message: 'Execution observation failed.' },
						value: lastReadable,
					});
					return;
				case AppViewObservationKind.Unavailable:
					listener({
						kind: AppViewObservationKind.Unavailable,
						value: lastReadable,
					});
			}
		});

		const cleanup = () => {
			unsubscribe();
			this.disposers.delete(cleanup);
		};
		this.disposers.add(cleanup);

		return cleanup;
	}

	async readResponse(sessionID: SessionID, turnID: TurnID, options?: AppViewReadOptions): Promise<AppResponseView> {
		const snapshot = await raceWithAbort(this.session.getTurnSnapshot(turnID), options?.signal);
		if (snapshot.base.sessionID !== sessionID || snapshot.base.turn.id !== turnID) {
			throw new Error('The response snapshot does not belong to the requested Session and response.');
		}

		return this.projectResponse(sessionID, snapshot);
	}

	observeResponse(
		sessionID: SessionID,
		turnID: TurnID,
		listener: (value: AppViewObservation<AppResponseView>) => void
	): () => void {
		let lastSnapshot: UnifiedTurnSnapshot | undefined;
		let lastReadable: AppResponseView | undefined;

		const unsubscribe = this.session.observeTurn(sessionID, turnID, observation => {
			switch (observation.kind) {
				case UIWorkflowSessionTurnObservationKind.Snapshot: {
					const snapshot = observation.snapshot;
					if (!snapshot) {
						return;
					}
					if (lastSnapshot && turnSnapshotRegresses(snapshot, lastSnapshot)) {
						return;
					}

					lastSnapshot = snapshot;
					try {
						const response = this.projectResponse(sessionID, snapshot);
						lastReadable = response;
						listener({
							kind: AppViewObservationKind.Snapshot,
							value: response,
						});
					} catch (error) {
						listener({
							kind: AppViewObservationKind.Error,
							problem: toProblem(error),
							value: lastReadable,
						});
					}
					return;
				}
				case UIWorkflowSessionTurnObservationKind.Deleted:
					lastSnapshot = undefined;
					lastReadable = undefined;
					listener({ kind: AppViewObservationKind.Deleted });
					return;
				case UIWorkflowSessionTurnObservationKind.Error:
					listener({
						kind: AppViewObservationKind.Error,
						problem: toProblem(observation.error),
						value: lastReadable,
					});
					return;
				case UIWorkflowSessionTurnObservationKind.Unavailable:
					listener({
						kind: AppViewObservationKind.Unavailable,
						value: lastReadable,
					});
			}
		});

		const cleanup = () => {
			unsubscribe();
			this.disposers.delete(cleanup);
		};
		this.disposers.add(cleanup);

		return cleanup;
	}

	dispose(): void {
		const disposers = [...this.disposers];
		this.disposers.clear();
		for (const dispose of disposers) {
			try {
				dispose();
			} catch {
				// Disposal must continue for remaining observers.
			}
		}
		this.sessionObservers.clear();
	}

	private emitSession(state: SessionObservationState, observation: AppViewObservation<AppSessionViewRead>): void {
		for (const listener of state.listeners) {
			try {
				listener(observation);
			} catch {
				// An observer failure must not stop other observers.
			}
		}
	}

	private handleSessionObservation(
		state: SessionObservationState,
		observation: UIWorkflowSessionSnapshotObservation
	): void {
		switch (observation.kind) {
			case UIWorkflowSessionSnapshotObservationKind.Snapshot: {
				const snapshot = observation.snapshot;
				if (!snapshot) {
					return;
				}
				if (state.lastSnapshot && sessionSnapshotRegresses(snapshot, state.lastSnapshot)) {
					return;
				}

				state.lastSnapshot = snapshot;
				try {
					const read = this.buildSessionViewReadFromSnapshot(snapshot);
					state.lastReadable = read;
					this.emitSession(state, {
						kind: AppViewObservationKind.Snapshot,
						value: read,
					});
				} catch (error) {
					this.emitSession(state, {
						kind: AppViewObservationKind.Error,
						problem: toProblem(error),
						value: state.lastReadable,
					});
				}
				return;
			}
			case UIWorkflowSessionSnapshotObservationKind.Deleted:
				state.lastSnapshot = undefined;
				state.lastReadable = undefined;
				this.emitSession(state, { kind: AppViewObservationKind.Deleted });
				return;
			case UIWorkflowSessionSnapshotObservationKind.Error:
				this.emitSession(state, {
					kind: AppViewObservationKind.Error,
					problem: toProblem(observation.error),
					value: state.lastReadable,
				});
				return;
			case UIWorkflowSessionSnapshotObservationKind.Initializing:
				this.emitSession(state, {
					kind: AppViewObservationKind.Unavailable,
					value: {
						state: AppSessionViewState.Initializing,
						view: state.lastReadable?.view,
						message: observation.message,
					},
				});
				return;
			case UIWorkflowSessionSnapshotObservationKind.Closing:
				this.emitSession(state, {
					kind: AppViewObservationKind.Unavailable,
					value: {
						state: AppSessionViewState.Closing,
						view: state.lastReadable?.view,
						message: observation.message,
					},
				});
				return;
			case UIWorkflowSessionSnapshotObservationKind.Unavailable:
				this.emitSession(state, {
					kind: AppViewObservationKind.Unavailable,
					value: {
						state: AppSessionViewState.Unavailable,
						view: state.lastReadable?.view,
						message: observation.message,
					},
				});
		}
	}

	private buildSessionViewReadFromSnapshot(snapshot: UnifiedSessionSnapshot): AppSessionViewRead {
		const state = snapshot.closing
			? AppSessionViewState.Closing
			: snapshot.ready
				? AppSessionViewState.Available
				: AppSessionViewState.Initializing;

		return {
			state,
			view: this.projectSessionView(snapshot),
		};
	}

	private toSessionReadResult(result: UnifiedSessionReadResult): AppSessionViewRead {
		const state = mapUnifiedState(result.state);
		if (!result.snapshot) {
			return {
				state,
				message: result.message,
			};
		}

		try {
			return {
				state,
				view: this.projectSessionView(result.snapshot),
				message: result.message,
			};
		} catch (error) {
			return {
				state: AppSessionViewState.Unavailable,
				message: toProblem(error).message,
			};
		}
	}

	private projectSessionView(snapshot: UnifiedSessionSnapshot): AppSessionView {
		const session = snapshot.base.session;
		const actions = mapActions(session.id, snapshot.presentation.actions, this.registry);
		const attention = this.buildSessionAttention(snapshot, actions);
		const messages = this.projectSessionMessages(snapshot, actions);
		const executions = snapshot.presentation.executions.map(execution => this.projectExecution(snapshot, execution));

		let workflowSelection: WorkflowSelectionRequest | undefined;
		if (snapshot.selection) {
			workflowSelection = { workflow: snapshot.selection.workflow };
			if (snapshot.selection.bindings !== undefined) {
				workflowSelection.bindings = snapshot.selection.bindings;
			}
		}

		const processing =
			snapshot.base.turns.some(turn => isTurnProcessing(turn.state)) ||
			snapshot.presentation.executions.some(execution => isExecutionProcessing(execution.state));

		return {
			sessionID: session.id,
			title: session.title ?? '',
			createdAt: session.createdAt,
			updatedAt: session.updatedAt,
			configuration: session.defaults,
			workflowSelection,
			foregroundExecutionID: snapshot.foregroundExecutionID,
			processing,
			needsAttention: attention.length > 0,
			messages,
			executions,
			attention,
			actions: uniqueActions(actions),
		};
	}

	private projectResponse(sessionID: SessionID, snapshot: UnifiedTurnSnapshot): AppResponseView {
		const turn = snapshot.base.turn;
		const actions = mapActions(sessionID, snapshot.actions, this.registry);
		const executionID = snapshot.workflow?.[0]?.executionID;
		const context: MessageProjectionContext = {
			sessionID,
			turnID: turn.id,
			turn,
			actions,
			executionID,
		};
		const messages = this.projectTurnMessages(turn, context);
		const toolCalls = (turn.toolCalls ?? []).map(call => this.projectToolCall(call, context));
		const attention = (turn.waits ?? [])
			.filter(wait => isPendingSessionWait(wait))
			.map(wait => attentionFromBaseWait(`base-wait:${turn.id}:${wait.id}`, wait, filterWaitActions(actions, wait.id)));

		return {
			sessionID,
			turnID: turn.id,
			state: turn.state,
			isolated: turn.scope.isolated ?? false,
			processing: isTurnProcessing(turn.state),
			configuration: turn.defaults,
			continuation: projectContinuation(turn.continuation),
			messages,
			toolCalls,
			attention,
			actions: uniqueActions(actions),
		};
	}

	private projectSessionMessages(snapshot: UnifiedSessionSnapshot, actions: readonly MappedAction[]): AppMessageView[] {
		const session = snapshot.base.session;
		const turns = snapshot.base.turns.length > 0 ? snapshot.base.turns : session.turns;
		const turnByID = new Map<TurnID, Turn>();
		const messageTurnMap = new Map<string, Turn>();
		const turnExecutionMap = new Map<TurnID, WorkflowExecutionID>();

		for (const turn of session.turns) {
			turnByID.set(turn.id, turn);
		}
		for (const turn of snapshot.base.turns) {
			turnByID.set(turn.id, turn);
		}
		for (const turn of turns) {
			turnByID.set(turn.id, turn);
			for (const message of turn.transcript) {
				messageTurnMap.set(message.id, turn);
			}
		}
		for (const execution of snapshot.presentation.executions) {
			for (const workItem of execution.workItems) {
				if (workItem.baseTurnID) {
					turnExecutionMap.set(workItem.baseTurnID, execution.executionID);
				}
			}
		}

		const messages: AppMessageView[] = [];
		const seenMessageIDs = new Set<string>();
		const seenOperationIDs = new Set<string>();

		for (const message of session.conversation.messages) {
			if (seenMessageIDs.has(message.id)) {
				continue;
			}
			const turn = message.provenance?.turnID
				? turnByID.get(message.provenance.turnID)
				: messageTurnMap.get(message.id);
			const executionID = turn ? turnExecutionMap.get(turn.id) : undefined;
			const context: MessageProjectionContext = {
				sessionID: session.id,
				turnID: turn?.id ?? message.provenance?.turnID,
				turn,
				actions,
				executionID,
			};
			messages.push(this.projectMessage(message, context));
			seenMessageIDs.add(message.id);
			if (message.modelOperationID) {
				seenOperationIDs.add(message.modelOperationID);
			}
		}

		for (const turn of turns) {
			const executionID = turnExecutionMap.get(turn.id);
			for (const message of turn.transcript) {
				if (seenMessageIDs.has(message.id)) {
					continue;
				}
				const context: MessageProjectionContext = {
					sessionID: session.id,
					turnID: turn.id,
					turn,
					actions,
					executionID,
				};
				messages.push(this.projectMessage(message, context));
				seenMessageIDs.add(message.id);
				if (message.modelOperationID) {
					seenOperationIDs.add(message.modelOperationID);
				}
			}
		}

		for (const turn of turns) {
			const executionID = turnExecutionMap.get(turn.id);
			for (const operation of turn.modelOperations ?? []) {
				if (
					seenOperationIDs.has(operation.id) ||
					seenMessageIDs.has(operation.current.id) ||
					!hasOperationOutput(operation)
				) {
					continue;
				}

				const context: MessageProjectionContext = {
					sessionID: session.id,
					turnID: turn.id,
					turn,
					actions,
					executionID,
				};
				messages.push(this.projectOperationOutput(turn, operation, context));
				seenOperationIDs.add(operation.id);
			}
		}

		return messages;
	}

	private projectTurnMessages(turn: Turn, context: MessageProjectionContext): AppMessageView[] {
		const messages: AppMessageView[] = [];
		const seenMessageIDs = new Set<string>();
		const seenOperationIDs = new Set<string>();

		for (const message of turn.transcript) {
			if (seenMessageIDs.has(message.id)) {
				continue;
			}
			messages.push(this.projectMessage(message, context));
			seenMessageIDs.add(message.id);
			if (message.modelOperationID) {
				seenOperationIDs.add(message.modelOperationID);
			}
		}

		for (const operation of turn.modelOperations ?? []) {
			if (
				seenOperationIDs.has(operation.id) ||
				seenMessageIDs.has(operation.current.id) ||
				!hasOperationOutput(operation)
			) {
				continue;
			}
			messages.push(this.projectOperationOutput(turn, operation, context));
			seenOperationIDs.add(operation.id);
		}

		return messages;
	}

	private projectMessage(message: ConversationMessage, context: MessageProjectionContext): AppMessageView {
		const turn = context.turn;
		const operation = message.modelOperationID
			? turn?.modelOperations?.find(value => value.id === message.modelOperationID)
			: undefined;
		const protocol = decodeProtocolOutputs(message.protocolOutputs, `message:${message.id}:protocol`);
		const content =
			message.text !== undefined && message.text.length > 0
				? [
						{
							key: `message:${message.id}:text`,
							kind: AppContentKind.Text,
							text: message.text,
						} satisfies AppContentBlock,
					]
				: protocol.content;
		const toolCalls =
			turn && message.modelOperationID
				? (turn.toolCalls ?? [])
						.filter(call => call.originOperationID === message.modelOperationID)
						.map(call => this.projectToolCall(call, context))
				: [];
		const toolResults = (message.toolResults ?? []).map((result, index) =>
			this.projectToolResult(result, index, context)
		);

		return {
			key: `message:${message.id}`,
			source: AppMessageSource.Transcript,
			messageID: message.id,
			operationID: message.modelOperationID,
			turnID: context.turnID,
			executionID: context.executionID,
			role: message.role,
			state: mapMessageState(message),
			createdAt: message.createdAt,
			content,
			reasoning: protocol.reasoning,
			attachments: message.attachments ?? [],
			toolCalls,
			toolResults,
			configuration: operation?.preparation.resolution,
			usage: operation?.usage,
			problem: message.error ? { code: message.error.code, message: message.error.message } : undefined,
		};
	}

	private projectOperationOutput(
		turn: Turn,
		operation: ModelOperation,
		context: MessageProjectionContext
	): AppMessageView {
		const protocol = decodeProtocolOutputs(
			[...(operation.protocolOutputs ?? []), ...(operation.current.protocolOutputs ?? [])],
			`operation:${operation.id}:protocol`
		);
		const text =
			operation.streamedText !== undefined && operation.streamedText.length > 0
				? operation.streamedText
				: operation.current.text;
		const content =
			text !== undefined && text.length > 0
				? [
						{
							key: `operation:${operation.id}:text`,
							kind: AppContentKind.Text,
							text,
						} satisfies AppContentBlock,
					]
				: protocol.content;
		const reasoning = [...protocol.reasoning];
		if (operation.streamedThinking && operation.streamedThinking.trim().length > 0) {
			const exists = reasoning.some(
				value => value.kind === AppReasoningKind.VisibleText && value.text === operation.streamedThinking
			);
			if (!exists) {
				reasoning.push({
					kind: AppReasoningKind.VisibleText,
					text: operation.streamedThinking,
				});
			}
		}
		const toolCalls = (turn.toolCalls ?? [])
			.filter(call => call.originOperationID === operation.id)
			.map(call => this.projectToolCall(call, context));
		const toolResults = (operation.current.toolResults ?? []).map((result, index) =>
			this.projectToolResult(result, index, context)
		);

		return {
			key: `operation:${operation.id}`,
			source: AppMessageSource.OperationOutput,
			operationID: operation.id,
			turnID: turn.id,
			executionID: context.executionID,
			role: operation.current.role,
			state: mapOperationState(operation.state),
			createdAt: operation.startedAt ?? operation.current.createdAt ?? turn.createdAt,
			content,
			reasoning,
			attachments: operation.current.attachments ?? [],
			toolCalls,
			toolResults,
			configuration: operation.preparation.resolution,
			usage: operation.usage,
			problem: operation.error ? { code: operation.error.code, message: operation.error.message } : undefined,
		};
	}

	private projectToolCall(call: SessionToolCall, context: MessageProjectionContext): AppToolCallView {
		const selected =
			call.results?.find(result => result.id === call.selectedResultID) ??
			(call.results?.length === 1 ? call.results[0] : undefined);
		const selectedResult = selected ? this.projectToolResult(selected, 0, context) : undefined;
		const actions = filterToolCallActions(context.actions, call.id);

		return {
			callID: call.id,
			displayName: call.displayName ?? call.name,
			description: call.description,
			arguments: toJSONValue(call.arguments),
			state: mapToolState(call.state),
			automatic: call.automatic,
			providerManaged: call.providerManaged,
			source: call.source,
			selectedResult,
			actions,
			problem: call.lastFailure ? { code: 'tool-call', message: call.lastFailure } : undefined,
		};
	}

	private projectToolResult(
		result: SessionToolResult,
		index: number,
		context: MessageProjectionContext
	): AppToolResultView {
		const content: AppContentBlock[] = [];
		if (result.text !== undefined && result.text.length > 0) {
			content.push({
				key: `tool-result:${result.id}:text:${index}`,
				kind: AppContentKind.Text,
				text: result.text,
			});
		} else {
			content.push(...contentBlocksFromToolOutputItems(result.contents, `tool-result:${result.id}:contents:${index}`));
		}

		const embeddedApp =
			result.appInstanceID && context.turnID
				? {
						sessionID: context.sessionID,
						turnID: context.turnID,
						appInstanceID: result.appInstanceID,
						displayName: result.name,
					}
				: undefined;

		return {
			resultID: result.id,
			callID: result.callID,
			kind: result.kind,
			displayName: result.name,
			content,
			structured: toJSONValue(result.structured),
			embeddedApp,
			problem: result.error ? { code: 'tool-result', message: result.error } : undefined,
			createdAt: result.createdAt,
		};
	}

	private buildSessionAttention(
		snapshot: UnifiedSessionSnapshot,
		actions: readonly MappedAction[]
	): AppAttentionItem[] {
		const baseWaits = collectBaseWaits(snapshot);
		const workflowWaits = collectWorkflowWaits(snapshot);
		const baseWaitIDs = new Set(baseWaits.map(item => item.wait.id));
		const workflowWaitIDs = new Set(workflowWaits.map(item => item.wait.id));
		const suppressedWorkflowWaitIDs = new Set<string>();

		for (const relation of snapshot.presentation.waitRelations) {
			if (
				baseWaitIDs.has(relation.baseWaitID) &&
				relation.workflowWaitID &&
				workflowWaitIDs.has(relation.workflowWaitID)
			) {
				suppressedWorkflowWaitIDs.add(relation.workflowWaitID);
			}
		}

		const attention: AppAttentionItem[] = [];
		for (const item of baseWaits) {
			attention.push(
				attentionFromBaseWait(
					`base-wait:${item.turnID}:${item.wait.id}`,
					item.wait,
					filterWaitActions(actions, item.wait.id)
				)
			);
		}

		for (const item of workflowWaits) {
			if (suppressedWorkflowWaitIDs.has(item.wait.id)) {
				continue;
			}
			attention.push(
				attentionFromWorkflowWait(
					`workflow-wait:${item.executionID}:${item.wait.id}`,
					item.wait,
					filterWaitActions(actions, item.wait.id, item.wait.workItemID),
					item.workflowDisplayName
				)
			);
		}

		return attention;
	}

	private projectExecution(
		snapshot: UnifiedSessionSnapshot,
		presentation: WorkflowExecutionPresentation
	): AppExecutionView {
		const executionID = presentation.executionID;
		const actions = mapActions(snapshot.base.session.id, presentation.actions, this.registry);
		const execution = snapshot.workflow.executions.find(value => value.id === executionID);
		const attention = (execution?.waits ?? [])
			.filter(wait => shouldIncludeWorkflowWait(wait))
			.map(wait =>
				attentionFromWorkflowWait(
					`workflow-wait:${executionID}:${wait.id}`,
					wait,
					filterWaitActions(actions, wait.id, wait.workItemID),
					presentation.workflow?.workflowName
				)
			);

		const responseIDs = [
			...new Set(
				presentation.workItems
					.map(item => item.baseTurnID)
					.filter((value): value is TurnID => typeof value === 'string')
			),
		];

		const resultPresentation = presentation.result;
		const result: AppExecutionResultView = {
			present: resultPresentation?.present === true,
			value: resultPresentation?.present === true ? toJSONValue(resultPresentation.value) : undefined,
			content:
				resultPresentation?.media?.flatMap((media, mediaIndex) =>
					contentBlocksFromToolOutputItems(
						media.contents,
						`execution:${executionID}:media:${mediaIndex}:${media.workItemID}`
					)
				) ?? [],
		};

		let problem: AppViewProblem | undefined;
		if (presentation.outcome?.error) {
			problem = toProblem(presentation.outcome.error);
		} else if (presentation.outcome?.kind === WorkflowExecutionOutcomeKind.Failed && presentation.outcome.message) {
			problem = { code: 'execution-failed', message: presentation.outcome.message };
		}

		return {
			sessionID: snapshot.base.session.id,
			executionID,
			revision: presentation.revision,
			state: presentation.state,
			displayName: presentation.workflow?.workflowName ?? executionID,
			description: presentation.workflow?.workflowDescription,
			foreground: presentation.foreground,
			progress: presentation.progress,
			result,
			responseIDs,
			actions: uniqueActions(actions),
			attention,
			createdAt: presentation.createdAt,
			updatedAt: presentation.updatedAt,
			problem,
		};
	}
}
