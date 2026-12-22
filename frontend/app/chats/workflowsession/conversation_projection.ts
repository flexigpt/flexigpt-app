import { isRecord } from '@/lib/obj_utils';
import { redactInternalPresentationFields } from '@/lib/user_facing_presentation';

import type { MCPContent } from '@/appsdk/mcps/mcp';
import type { UIMCPAppRenderTarget } from '@/appsdk/mcps/ui_mcp';
import type { InputUnion, OutputUnion, ReasoningContent, ToolOutputItemUnion } from '@/appsdk/models/inference';
import type {
	ConversationMessage,
	ModelOperation,
	SessionConfiguration,
	SessionSnapshot,
	Turn,
} from '@/appsdk/sessions/base';
import type { MCPAppInstance } from '@/appsdk/sessions/base_mcp';
import type { SessionToolCall, SessionToolResult } from '@/appsdk/sessions/base_tool';
import type { UIConversation, UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type { WorkflowActionDescriptor } from '@/appsdk/sessions/workflow';
import type { UIToolCall, UIToolOutput } from '@/appsdk/tools/ui_tool';
import { ContentItemKind, OutputKind, RoleEnum, Status } from '@/appsdk/models/inference';
import { SessionMessageRole, SessionOperationState, SessionTurnState } from '@/appsdk/sessions/base';
import { SessionToolCallState, SessionToolResultKind } from '@/appsdk/sessions/base_tool';
import { ToolStoreChoiceType } from '@/appsdk/tools/tool';
import { UIToolCallStatus, UIToolOutputKind } from '@/appsdk/tools/ui_tool';
import { deriveUIFieldsFromOutputUnion } from '@/chats/workflowsession/completion_output_projection';
import { workflowSessionTitle } from '@/chats/workflowsession/conversation_labels';
import { decodeWorkflowSessionOpaqueJSON } from '@/chats/workflowsession/opaque_json';
import { sessionToolCallActions } from '@/chats/workflowsession/tool_actions';

interface IndexedToolCall {
	call: SessionToolCall;
	turn: Turn;
}

interface IndexedOperation {
	operation: ModelOperation;
	turn: Turn;
}

interface SessionTurnIndex {
	turnsByOperationID: Map<string, Turn>;
	callsByOperationID: Map<string, SessionToolCall[]>;
	callsByID: Map<string, IndexedToolCall>;
	appsByTurnID: Map<string, Map<string, MCPAppInstance>>;
	operationsByCurrentMessageID: Map<string, IndexedOperation>;
	persistedToolResultIDs: Set<string>;
}

interface ConversationProjectionEvidence {
	fingerprint: string;
}

const CONVERSATION_PROJECTION_EVIDENCE = new WeakMap<UIConversationMessage, ConversationProjectionEvidence>();
const MAX_PROJECTION_FINGERPRINT_DEPTH = 96;
const EMPTY_PRESENTATION_OUTPUTS: OutputUnion[] = [];

interface ProjectionFingerprintState {
	first: number;
	second: number;
	length: number;
}

function appendProjectionFingerprintText(state: ProjectionFingerprintState, value: string): void {
	state.length += value.length;

	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		state.first = Math.imul(state.first ^ code, 0x01000193);
		state.second = Math.imul(state.second ^ code, 0x85ebca6b);
	}

	state.first = Math.imul(state.first ^ value.length ^ 0xffff, 0x01000193);
	state.second = Math.imul(state.second ^ value.length, 0xc2b2ae35);
}

function appendProjectionFingerprintValue(
	state: ProjectionFingerprintState,
	value: unknown,
	seen: WeakSet<object>,
	depth = 0
): void {
	if (value === null) {
		appendProjectionFingerprintText(state, 'null');
		return;
	}

	if (value === undefined) {
		appendProjectionFingerprintText(state, 'undefined');
		return;
	}

	const type = typeof value;
	if (type === 'string') {
		appendProjectionFingerprintText(state, 'string');
		appendProjectionFingerprintText(state, value as string);
		return;
	}
	if (type !== 'object') {
		// oxlint-disable-next-line typescript/no-base-to-string
		appendProjectionFingerprintText(state, `${type}:${String(value)}`);
		return;
	}

	const object = value as object;
	if (depth >= MAX_PROJECTION_FINGERPRINT_DEPTH) {
		appendProjectionFingerprintText(state, 'depth-limit');
		return;
	}
	if (seen.has(object)) {
		appendProjectionFingerprintText(state, 'cycle');
		return;
	}

	seen.add(object);

	if (Array.isArray(value)) {
		appendProjectionFingerprintText(state, `array:${value.length}`);
		for (const item of value) {
			appendProjectionFingerprintValue(state, item, seen, depth + 1);
		}
		seen.delete(object);
		return;
	}

	if (value instanceof Date) {
		appendProjectionFingerprintText(state, `date:${value.getTime()}`);
		seen.delete(object);
		return;
	}

	if (value instanceof Map) {
		appendProjectionFingerprintText(state, `map:${value.size}`);
		for (const [key, item] of value) {
			appendProjectionFingerprintValue(state, key, seen, depth + 1);
			appendProjectionFingerprintValue(state, item, seen, depth + 1);
		}
		seen.delete(object);
		return;
	}

	if (value instanceof Set) {
		appendProjectionFingerprintText(state, `set:${value.size}`);
		for (const item of value) {
			appendProjectionFingerprintValue(state, item, seen, depth + 1);
		}
		seen.delete(object);
		return;
	}

	const record = value as Record<string, unknown>;
	const keys = Object.keys(record).toSorted();
	appendProjectionFingerprintText(state, `object:${keys.length}`);
	for (const key of keys) {
		appendProjectionFingerprintText(state, key);
		appendProjectionFingerprintValue(state, record[key], seen, depth + 1);
	}

	seen.delete(object);
}

function projectionFingerprint(value: unknown): string {
	const state: ProjectionFingerprintState = {
		first: 0x811c9dc5,
		second: 0x9e3779b9,
		length: 0,
	};

	appendProjectionFingerprintValue(state, value, new WeakSet());
	return `${state.length}:${state.first >>> 0}:${state.second >>> 0}`;
}

function isTurn(value: unknown): value is Turn {
	return isRecord(value) && typeof value.id === 'string' && value.id.trim().length > 0;
}

function isConversationMessage(value: unknown): value is ConversationMessage {
	return isRecord(value) && typeof value.id === 'string' && value.id.trim().length > 0;
}

function safeSnapshotTurns(snapshot: SessionSnapshot | null | undefined): Turn[] {
	const turns = snapshot?.turns;
	return Array.isArray(turns)
		? turns.filter(t => {
				return isTurn(t);
			})
		: [];
}

function safeConversationMessages(snapshot: SessionSnapshot | null | undefined): ConversationMessage[] {
	const messages = snapshot?.session?.conversation?.messages;
	return Array.isArray(messages)
		? messages.filter(m => {
				return isConversationMessage(m);
			})
		: [];
}

function safeTurnTranscript(turn: Turn | undefined): ConversationMessage[] {
	const transcript = turn?.transcript;
	return Array.isArray(transcript)
		? transcript.filter(m => {
				return isConversationMessage(m);
			})
		: [];
}

function debugDetailsForOperation(operation: ModelOperation | undefined): unknown {
	if (operation?.debugDetails !== undefined && operation.debugDetails !== null) {
		return redactInternalPresentationFields(decodeWorkflowSessionOpaqueJSON(operation.debugDetails));
	}

	return undefined;
}

function debugDetailsErrorForOperation(operation: ModelOperation | undefined): string | undefined {
	const value = operation?.debugDetailsError;
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	return trimmed || undefined;
}

function indexTurns(snapshot: SessionSnapshot | null | undefined): SessionTurnIndex {
	const turnsByOperationID = new Map<string, Turn>();
	const callsByOperationID = new Map<string, SessionToolCall[]>();
	const callsByID = new Map<string, IndexedToolCall>();
	const appsByTurnID = new Map<string, Map<string, MCPAppInstance>>();
	const operationsByCurrentMessageID = new Map<string, IndexedOperation>();
	const persistedToolResultIDs = new Set<string>();

	for (const message of safeConversationMessages(snapshot)) {
		for (const result of message.toolResults ?? []) {
			persistedToolResultIDs.add(result.id);
		}
	}

	for (const turn of safeSnapshotTurns(snapshot)) {
		appsByTurnID.set(turn.id, new Map((turn.apps ?? []).map(app => [app.id, app] as const)));

		for (const operation of turn.modelOperations ?? []) {
			turnsByOperationID.set(operation.id, turn);
			// A result-only continuation can refer to the same current user
			// message. Its later configuration must not replace the original
			// message's configuration during rehydration.
			if (!operationsByCurrentMessageID.has(operation.current.id)) {
				operationsByCurrentMessageID.set(operation.current.id, { operation, turn });
			}
		}

		for (const call of turn.toolCalls ?? []) {
			const calls = callsByOperationID.get(call.originOperationID) ?? [];
			calls.push(call);
			callsByOperationID.set(call.originOperationID, calls);
			callsByID.set(call.id, { call, turn });
		}
	}

	return {
		turnsByOperationID,
		callsByOperationID,
		callsByID,
		appsByTurnID,
		operationsByCurrentMessageID,
		persistedToolResultIDs,
	};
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

function messageStatus(message: ConversationMessage, operation?: ModelOperation): Status {
	if (message.status === Status.Cancelled || operation?.state === SessionOperationState.Cancelled) {
		return Status.Cancelled;
	}
	if (
		message.status === Status.Incomplete ||
		message.status === 'interrupted' ||
		operation?.state === SessionOperationState.Interrupted
	) {
		return Status.Incomplete;
	}
	if (
		message.error ||
		operation?.error ||
		message.status === 'failed' ||
		operation?.state === SessionOperationState.Failed
	) {
		return Status.Failed;
	}
	if (operation && modelOperationIsLive(operation)) {
		return Status.InProgress;
	}
	if (message.status === Status.Completed || operation?.state === SessionOperationState.Completed) {
		return Status.Completed;
	}
	return Status.None;
}

function terminalReasoningContents(
	operation: ModelOperation | undefined,
	derived: ReasoningContent[] | undefined,
	terminal: boolean
): ReasoningContent[] | undefined {
	const streamedThinking = operation?.streamedThinking ?? '';
	const includeStreamed = terminal || (operation !== undefined && modelOperationIsLive(operation));
	if (!includeStreamed || !streamedThinking.trim() || !operation) {
		return derived;
	}

	const summary = derived?.flatMap(value => value.summary ?? []) ?? [];
	return [
		{
			id: `session-terminal-thinking:${operation.id}`,
			role: RoleEnum.Assistant,
			...(summary.length > 0 ? { summary } : {}),
			thinking: [streamedThinking],
		},
	];
}

function toolCallStatus(state: SessionToolCallState): UIToolCallStatus {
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

function selectedToolResult(call: SessionToolCall): SessionToolResult | undefined {
	if (!call.selectedResultID) {
		return undefined;
	}

	return call.results?.find(result => result.id === call.selectedResultID);
}

function selectedResultPresentationState(calls: readonly SessionToolCall[], index: SessionTurnIndex) {
	return calls.map(call => {
		const result = selectedToolResult(call);

		return {
			callID: call.id,
			resultID: result?.id,
			persisted: result ? index.persistedToolResultIDs.has(result.id) : false,
		};
	});
}

function messageProjectionFingerprint(
	sessionID: string,
	message: ConversationMessage,
	indexedOperation: IndexedOperation | undefined,
	index: SessionTurnIndex
): string {
	const operation = indexedOperation?.operation;
	const operationCalls = operation ? (index.callsByOperationID.get(operation.id) ?? []) : [];

	return projectionFingerprint({
		sessionID,
		message,
		operation,
		operationCalls,
		operationTurn: indexedOperation
			? {
					id: indexedOperation.turn.id,
					revision: indexedOperation.turn.revision,
					state: indexedOperation.turn.state,
					updatedAt: indexedOperation.turn.updatedAt,
					outcome: indexedOperation.turn.outcome,
					apps: indexedOperation.turn.apps,
				}
			: undefined,
		messageResultCalls: (message.toolResults ?? []).map(result => index.callsByID.get(result.callID)?.call),
		selectedResults: selectedResultPresentationState(operationCalls, index),
	});
}

function fallbackProjectionFingerprint(turn: Turn, operation: ModelOperation, index: SessionTurnIndex): string {
	const calls = index.callsByOperationID.get(operation.id) ?? [];

	return projectionFingerprint({
		turn: {
			id: turn.id,
			revision: turn.revision,
			state: turn.state,
			updatedAt: turn.updatedAt,
			outcome: turn.outcome,
			apps: turn.apps,
		},
		operation,
		calls,
		selectedResults: selectedResultPresentationState(calls, index),
	});
}

function toolChoiceType(value: string | undefined): ToolStoreChoiceType {
	switch (value) {
		case ToolStoreChoiceType.Custom:
			return ToolStoreChoiceType.Custom;
		case ToolStoreChoiceType.WebSearch:
			return ToolStoreChoiceType.WebSearch;
		default:
			return ToolStoreChoiceType.Function;
	}
}

function uiToolOutputsFromSessionResult(
	contents: ToolOutputItemUnion[] | undefined
): NonNullable<UIToolOutput['toolOutputs']> {
	const outputs: NonNullable<UIToolOutput['toolOutputs']> = [];

	const appendText = (text: string) => {
		outputs.push({
			kind: UIToolOutputKind.Text,
			textItem: { text },
		});
	};

	for (const content of contents ?? []) {
		switch (content.kind) {
			case ContentItemKind.Text:
				if (content.textItem?.text !== undefined) {
					appendText(content.textItem.text);
				}
				break;

			case ContentItemKind.Image: {
				const image = content.imageItem;

				if (image?.imageData !== undefined || image?.imageURL) {
					outputs.push({
						kind: UIToolOutputKind.Image,
						imageItem: {
							detail: image.detail ?? 'auto',
							imageName: image.imageName ?? 'image',
							imageMIME: image.imageMIME ?? 'application/octet-stream',
							...(image.imageData === undefined ? {} : { imageData: image.imageData }),
							...(image.imageURL ? { imageURL: image.imageURL } : {}),
						},
					});
				}
				break;
			}

			case ContentItemKind.File: {
				const file = content.fileItem;

				if (file?.fileData !== undefined || file?.fileURL) {
					outputs.push({
						kind: UIToolOutputKind.File,
						fileItem: {
							fileName: file.fileName ?? 'file',
							fileMIME: file.fileMIME ?? 'application/octet-stream',
							...(file.fileData === undefined ? {} : { fileData: file.fileData }),
							...(file.fileURL ? { fileURL: file.fileURL } : {}),
						},
					});
				}
				break;
			}

			default:
				break;
		}
	}

	return outputs;
}

function appRenderTarget(
	app: MCPAppInstance | undefined,
	sessionSnapshot: SessionSnapshot,
	turn: Turn | undefined
): UIMCPAppRenderTarget | undefined {
	if (!app || !turn) {
		return undefined;
	}

	return {
		sessionID: app.sessionID,
		turnID: app.turnID,
		appInstanceID: app.id,
		serverID: app.serverID,
		resourceURI: app.resourceURI,
		sessionRevision: sessionSnapshot.session.revision,
		turnRevision: turn.revision,
	};
}

function toolOutputFromResult(
	result: SessionToolResult,
	call: SessionToolCall | undefined,
	turn: Turn | undefined,
	sessionSnapshot: SessionSnapshot,
	appsByID: Map<string, MCPAppInstance> | undefined
): UIToolOutput {
	const app = result.appInstanceID ? appsByID?.get(result.appInstanceID) : undefined;
	const displayName = call?.displayName?.trim() || 'Tool';
	const decodedAppPayload = decodeWorkflowSessionOpaqueJSON(result.app);
	const appPayload =
		decodedAppPayload && typeof decodedAppPayload === 'object' && !Array.isArray(decodedAppPayload)
			? (decodedAppPayload as {
					resourceUri?: string;
					resourceURI?: string;
					mimeType?: string;
					content?: MCPContent[];
					structuredContent?: unknown;
					isError?: boolean;
					allowAppInitiatedToolCalls?: boolean;
					requireApprovalForOpenLink?: boolean;
					requireApprovalForContextUpdates?: boolean;
				})
			: undefined;

	const text = result.text || result.error || 'Tool completed without textual output.';
	const toolOutputs = uiToolOutputsFromSessionResult(result.contents);

	return {
		id: result.id,
		callID: result.callID,
		name: displayName,
		displayName,
		description: call?.description,
		appToolName: call?.name,
		choiceID: result.choiceID ?? call?.choiceID ?? '',
		type: toolChoiceType(result.type || call?.type),
		summary:
			result.kind === SessionToolResultKind.Uncertain
				? `Outcome unconfirmed: ${displayName}`
				: result.kind === SessionToolResultKind.Skipped
					? `Skipped: ${displayName}`
					: result.kind === SessionToolResultKind.Success
						? `Result: ${displayName}`
						: `Tool error: ${displayName}`,
		toolOutputs: toolOutputs.length > 0 ? toolOutputs : [{ kind: UIToolOutputKind.Text, textItem: { text } }],
		isError: result.kind !== SessionToolResultKind.Success,
		isSkipped: result.kind === SessionToolResultKind.Skipped,
		isUncertain: result.kind === SessionToolResultKind.Uncertain,
		source: call?.source,
		errorMessage: result.error,
		arguments: call
			? typeof call.arguments === 'string'
				? call.arguments
				: JSON.stringify(call.arguments ?? {})
			: undefined,
		mcpApp:
			app || appPayload?.resourceUri || appPayload?.resourceURI
				? {
						resourceUri: app?.resourceURI ?? appPayload?.resourceUri ?? appPayload?.resourceURI,
						mimeType: appPayload?.mimeType,
						content: appPayload?.content,
						structuredContent: appPayload?.structuredContent,
						isError: appPayload?.isError,
						allowAppInitiatedToolCalls: appPayload?.allowAppInitiatedToolCalls,
						requireApprovalForOpenLink: appPayload?.requireApprovalForOpenLink,
						requireApprovalForContextUpdates: appPayload?.requireApprovalForContextUpdates,
					}
				: undefined,
		sessionApp: appRenderTarget(app, sessionSnapshot, turn),
	};
}

function uiToolCallFromSession(
	call: SessionToolCall,
	turn?: Turn,
	actions: readonly WorkflowActionDescriptor[] = []
): UIToolCall {
	const displayName = call.displayName?.trim() || 'Tool';
	return {
		id: call.id,
		callID: call.providerCallID || call.id,
		name: displayName,
		displayName,
		description: call.description,
		arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}),
		choiceID: call.choiceID ?? '',
		type: toolChoiceType(call.type),
		status: toolCallStatus(call.state),
		sessionState: call.state,
		sessionOwner: turn
			? {
					sessionID: turn.sessionID,
					turnID: turn.id,
				}
			: undefined,
		sessionActions: sessionToolCallActions(call, actions),
		providerManaged: call.providerManaged,
		consumedByOperationID: call.consumedByOperationID,
		waitID: call.waitID,
		source: call.source,
		automatic: call.automatic,
		errorMessage: call.lastFailure,
	};
}

export function projectSessionTurnToolActivity(
	snapshot: SessionSnapshot,
	turn: Turn | undefined,
	actions: readonly WorkflowActionDescriptor[] = []
): {
	calls: UIToolCall[];
	outputs: UIToolOutput[];
} {
	if (!turn || !sessionTurnIsActive(turn)) {
		return {
			calls: [],
			outputs: [],
		};
	}

	const appsByID = new Map((turn.apps ?? []).map(app => [app.id, app] as const));
	const persistedResultIDs = new Set(
		safeConversationMessages(snapshot).flatMap(message => (message.toolResults ?? []).map(result => result.id))
	);
	// Model operations are appended by the Session Runtime. Once the next
	// operation exists, calls and results from the preceding operation belong to
	// history rather than the composer.
	const latestOperationID = turn.modelOperations?.at(-1)?.id ?? turn.activeModelOperationID;
	const composerCalls = (turn.toolCalls ?? []).filter(call => {
		if (latestOperationID && call.originOperationID !== latestOperationID) {
			return false;
		}

		const result = selectedToolResult(call);
		const unresolved = call.state !== SessionToolCallState.Resolved && call.state !== SessionToolCallState.Observed;

		return unresolved || Boolean(result && !persistedResultIDs.has(result.id));
	});
	const results = composerCalls
		.flatMap(call => {
			const result = selectedToolResult(call);
			return result && !persistedResultIDs.has(result.id) ? [{ call, result }] : [];
		})
		.toSorted((left, right) => left.result.createdAt.localeCompare(right.result.createdAt));

	return {
		calls: composerCalls.map(c => {
			return uiToolCallFromSession(c, turn, actions);
		}),
		outputs: results.map(({ call, result }) => toolOutputFromResult(result, call, turn, snapshot, appsByID)),
	};
}

/**
 * Session conversation projections intentionally do not resolve Tool Artifacts
 * synchronously. Edit hydration must use the configuration of the original
 * operation, not the current Session defaults or the calls the model
 * happened to make.
 */
export function sessionConfigurationForMessage(
	snapshot: SessionSnapshot,
	messageID: string
): SessionConfiguration | undefined {
	const message = safeConversationMessages(snapshot).find(candidate => candidate.id === messageID);

	for (const turn of safeSnapshotTurns(snapshot)) {
		const operation = turn.modelOperations?.find(candidate =>
			message?.modelOperationID ? candidate.id === message.modelOperationID : candidate.current.id === messageID
		);

		if (operation) {
			return operation.defaults;
		}
	}

	return undefined;
}

function protocolOutputs(message: ConversationMessage): OutputUnion[] {
	const output: OutputUnion[] = [];

	for (const raw of message.protocolOutputs ?? []) {
		const value = decodeWorkflowSessionOpaqueJSON(raw);

		if (value && typeof value === 'object' && !Array.isArray(value)) {
			output.push(value as OutputUnion);
		}
	}

	return output;
}

function mediaPresentationOutputs(outputs: OutputUnion[]): OutputUnion[] {
	const presentation: OutputUnion[] = [];

	for (const output of outputs) {
		const outputMessage = output.kind === OutputKind.OutputMessage ? output.outputMessage : undefined;
		if (!outputMessage?.contents) {
			continue;
		}

		const mediaContents = outputMessage.contents.filter(
			content => content.kind === ContentItemKind.Image || content.kind === ContentItemKind.File
		);
		if (mediaContents.length === 0) {
			continue;
		}

		presentation.push({
			...output,
			outputMessage: {
				...outputMessage,
				contents: mediaContents,
			},
		});
	}

	return presentation.length > 0 ? presentation : EMPTY_PRESENTATION_OUTPUTS;
}

function indexedOperationForMessage(
	message: ConversationMessage,
	index: SessionTurnIndex
): IndexedOperation | undefined {
	if (message.modelOperationID) {
		const turn = index.turnsByOperationID.get(message.modelOperationID);
		const operation = turn?.modelOperations?.find(candidate => candidate.id === message.modelOperationID);
		return operation && turn ? { operation, turn } : undefined;
	}

	return index.operationsByCurrentMessageID.get(message.id);
}

/*
 * `injectedContext` is intentionally not copied into UIConversationMessage
 * content. It is backend-authored semantic replay material. ProtocolInputs
 * remain authoritative when present; InjectedContext is the safe fallback
 * used by runtime setup when protocol inputs are unavailable.
 */
function projectConversationMessage(
	message: ConversationMessage,
	sessionSnapshot: SessionSnapshot,
	index: SessionTurnIndex
): UIConversationMessage {
	const outputs = protocolOutputs(message);
	const indexedOperation = indexedOperationForMessage(message, index);
	const operationTurn = indexedOperation?.turn;
	const operation = indexedOperation?.operation;
	const operationCalls = operation ? (index.callsByOperationID.get(operation.id) ?? []) : [];
	const appsByID = operationTurn ? index.appsByTurnID.get(operationTurn.id) : undefined;
	const derived = outputs.length > 0 ? deriveUIFieldsFromOutputUnion(outputs, new Map()) : { uiContent: '' };
	const modelRef = operation?.defaults.model
		? {
				rootID: operation.defaults.model.rootID,
				artifactID: operation.defaults.model.artifactID,
			}
		: operation?.preparation.resolution.model?.used
			? {
					rootID: operation.preparation.resolution.model.used.rootID,
					artifactID: operation.preparation.resolution.model.used.artifactID,
				}
			: undefined;

	const isAssistantMessage = message.role === SessionMessageRole.Assistant;
	const projectedStatus = messageStatus(message, isAssistantMessage ? operation : undefined);
	const uiReasoningContents = isAssistantMessage
		? terminalReasoningContents(
				operation,
				derived.uiReasoningContents,
				projectedStatus === Status.Cancelled ||
					projectedStatus === Status.Failed ||
					projectedStatus === Status.Incomplete
			)
		: undefined;

	// Usage/debug data belongs to the provider completion, represented by the
	// assistant output. The current user message also points at the operation
	// for replay/configuration purposes, but must not receive a duplicate
	// request/response debugger modal.
	const completionUsage = isAssistantMessage ? operation?.usage : undefined;
	const completionDebugDetails = isAssistantMessage ? debugDetailsForOperation(operation) : undefined;
	const completionDebugDetailsError = isAssistantMessage ? debugDetailsErrorForOperation(operation) : undefined;

	const projectToolResult = (
		result: SessionToolResult,
		call: SessionToolCall | undefined,
		turn: Turn | undefined
	): UIToolOutput => {
		const apps = turn ? index.appsByTurnID.get(turn.id) : appsByID;
		return toolOutputFromResult(result, call, turn, sessionSnapshot, apps);
	};

	const transcriptToolOutputs =
		message.toolResults
			?.map(result => {
				const indexed = index.callsByID.get(result.callID);
				const resultTurn = indexed?.turn ?? operationTurn;
				return projectToolResult(result, indexed?.call, resultTurn);
			})
			.filter(Boolean) ?? [];
	const pendingOperationToolOutputs =
		message.role === SessionMessageRole.Assistant && operationTurn && !sessionTurnIsActive(operationTurn)
			? operationCalls.flatMap(call => {
					const result = selectedToolResult(call);
					if (!result || index.persistedToolResultIDs.has(result.id)) {
						return [];
					}

					return [projectToolResult(result, call, operationTurn)];
				})
			: [];

	return {
		id: message.id,
		createdAt: message.createdAt,
		role: messageRole(message.role),
		status: projectedStatus,
		modelOperationID: message.modelOperationID ?? operation?.id,
		modelRef,
		attachmentHandles: message.attachments,
		operationResolution: operation?.preparation.resolution,
		appContextUpdates: message.appContext,
		usage: completionUsage,
		inputs: (message.protocolInputs ?? [])
			.map(raw => decodeWorkflowSessionOpaqueJSON(raw))
			.filter(value => value !== undefined) as InputUnion[],
		outputs: mediaPresentationOutputs(outputs),
		error: message.error ?? (message.role === SessionMessageRole.Assistant ? operation?.error : undefined),
		debugDetails: completionDebugDetails,
		debugDetailsError: completionDebugDetailsError,
		// Session Text is the canonicalized final stream. Prefer it over a
		// partial or error-shaped provider payload so cancellation never
		// replaces already displayed assistant content.
		uiContent:
			isAssistantMessage && operation && modelOperationIsLive(operation) && operation.streamedText
				? operation.streamedText
				: message.text || (isAssistantMessage ? operation?.streamedText : undefined) || derived.uiContent || '',
		uiReasoningContents,
		uiToolCalls: isAssistantMessage
			? operationCalls.length > 0
				? operationCalls.map(t => {
						return uiToolCallFromSession(t, operationTurn);
					})
				: derived.uiToolCalls
			: undefined,
		uiToolOutputs:
			transcriptToolOutputs.length > 0
				? transcriptToolOutputs
				: pendingOperationToolOutputs.length > 0
					? pendingOperationToolOutputs
					: derived.uiToolOutputs,
		uiCitations: derived.uiCitations,
	};
}

function modelOperationIsLive(operation: ModelOperation): boolean {
	return (
		operation.state === SessionOperationState.Queued ||
		operation.state === SessionOperationState.Preparing ||
		operation.state === SessionOperationState.Running
	);
}

function presentationFallbackOperations(turn: Turn): ModelOperation[] {
	const operations = turn.modelOperations ?? [];
	const live = operations.filter(o => {
		return modelOperationIsLive(o);
	});
	const latest = operations.at(-1);

	if (!latest || live.some(operation => operation.id === latest.id)) {
		return live;
	}

	// Durable transcript rows remain the source of historical conversation
	// output. A synthetic fallback exists only to present live work or the
	// latest missing terminal result, not every obsolete retry attempt.
	return [...live, latest];
}

function canReuseProjectedToolOutputs(
	left: readonly UIToolOutput[] | undefined,
	right: readonly UIToolOutput[]
): boolean {
	return left?.length === right.length && left.every((output, index) => output === right[index]);
}

function operationStatus(operation: ModelOperation): Status {
	switch (operation.state) {
		case SessionOperationState.Completed:
			return Status.Completed;
		case SessionOperationState.Failed:
			return Status.Failed;
		case SessionOperationState.Cancelled:
			return Status.Cancelled;
		case SessionOperationState.Interrupted:
			return Status.Incomplete;
		default:
			return Status.InProgress;
	}
}

function projectOperationFallback(
	turn: Turn,
	operation: ModelOperation,
	snapshot: SessionSnapshot,
	index: SessionTurnIndex
): UIConversationMessage | undefined {
	const status = operationStatus(operation);
	const terminalOutcome =
		(turn.state === SessionTurnState.Failed || turn.state === SessionTurnState.Cancelled) &&
		turn.modelOperations?.at(-1)?.id === operation.id
			? turn.outcome
			: undefined;
	const error =
		operation.error ??
		(status === Status.Failed || status === Status.Cancelled
			? {
					code: terminalOutcome?.code || (status === Status.Cancelled ? 'cancelled' : 'response_failed'),
					message:
						terminalOutcome?.message ||
						(status === Status.Cancelled
							? 'The response was cancelled before a final message was recorded.'
							: 'The response failed before a final message was recorded.'),
				}
			: undefined);

	const toolCalls = turn.toolCalls
		?.filter(call => call.originOperationID === operation.id)
		.map(t => {
			return uiToolCallFromSession(t, turn);
		});
	const terminalToolOutputs = !sessionTurnIsActive(turn)
		? (turn.toolCalls ?? []).flatMap(call => {
				if (call.originOperationID !== operation.id) {
					return [];
				}
				const result = selectedToolResult(call);
				if (!result || index.persistedToolResultIDs.has(result.id)) {
					return [];
				}
				return [toolOutputFromResult(result, call, turn, snapshot, index.appsByTurnID.get(turn.id))];
			})
		: [];

	return {
		id: `session-stream:${turn.id}:${operation.id}`,
		createdAt: operation.startedAt || operation.current.createdAt,
		role: RoleEnum.Assistant,
		status,
		modelOperationID: operation.id,
		operationResolution: operation.preparation.resolution,
		usage: operation.usage,
		debugDetails: debugDetailsForOperation(operation),
		debugDetailsError: debugDetailsErrorForOperation(operation),
		uiContent: operation.streamedText || '',
		...(error ? { error } : {}),
		uiReasoningContents: operation.streamedThinking
			? [
					{
						id: `session-thinking:${turn.id}:${operation.id}`,
						role: RoleEnum.Assistant,
						thinking: [operation.streamedThinking],
					},
				]
			: undefined,
		uiToolCalls: toolCalls?.length ? toolCalls : undefined,
		uiToolOutputs: terminalToolOutputs.length > 0 ? terminalToolOutputs : undefined,
	};
}

function latestConversationUserMessageID(messages: ConversationMessage[]): string | undefined {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (message.role === SessionMessageRole.User) {
			return message.id;
		}
	}

	return undefined;
}

function projectTerminalTurnOutcome(
	turn: Turn,
	messages: ConversationMessage[],
	projectedMessages: readonly UIConversationMessage[] = []
): UIConversationMessage | undefined {
	if (turn.state !== SessionTurnState.Failed && turn.state !== SessionTurnState.Cancelled) {
		return undefined;
	}

	const latestOperation = turn.modelOperations?.at(-1);
	const latestUserMessageID = latestConversationUserMessageID(messages);

	// EditAndResend removes the replaced transcript branch but retains its Run.
	// A fallback has no historical insertion point, so emit it only for the
	// current visible user turn.
	if (!latestOperation || !latestOperation.current.id || latestOperation.current.id !== latestUserMessageID) {
		return undefined;
	}

	const alreadyRepresented = [...messages, ...projectedMessages].some(message => {
		if (message.role !== SessionMessageRole.Assistant || message.modelOperationID !== latestOperation.id) {
			return false;
		}

		const status = messageStatus(message, latestOperation);
		return status === Status.Cancelled || status === Status.Failed || status === Status.Incomplete;
	});

	if (alreadyRepresented) {
		return undefined;
	}

	const cancelled = turn.state === SessionTurnState.Cancelled;
	const outcomeMessage =
		turn.outcome?.message?.trim() ||
		(cancelled ? 'The Turn was cancelled before a terminal assistant message was recorded.' : 'The Turn failed.');
	const terminalError = latestOperation?.error ?? {
		code: turn.outcome?.code || (cancelled ? 'cancelled' : 'turn_failed'),
		message: outcomeMessage,
	};

	return {
		id: `session-turn-outcome:${turn.id}`,
		createdAt: turn.updatedAt,
		role: RoleEnum.Assistant,
		status: cancelled ? Status.Cancelled : Status.Failed,
		modelOperationID: latestOperation.id,
		error: terminalError,
		// Never replace terminal partial output with a generic cancellation
		// sentence. ChatMessage renders terminalError after this preserved body.
		uiContent: latestOperation?.streamedText ?? '',
		uiReasoningContents: latestOperation?.streamedThinking
			? [
					{
						id: `session-turn-outcome-thinking:${turn.id}:${latestOperation.id}`,
						role: RoleEnum.Assistant,
						thinking: [latestOperation.streamedThinking],
					},
				]
			: undefined,
	};
}

/**
 * Presentation only. Durable User/Tool result records remain authoritative.
 * Assistant-owned provider results and terminal unconsumed results receive
 * an input-side footer without creating a submitted user message.
 */
function toolResultPresentationRows(
	messages: UIConversationMessage[],
	previousMessagesByID?: ReadonlyMap<string, UIConversationMessage>
): UIConversationMessage[] {
	const inputResultIDs = new Set(
		messages.flatMap(message =>
			message.role === RoleEnum.User || message.role === RoleEnum.Tool
				? (message.uiToolOutputs ?? []).map(output => output.id)
				: []
		)
	);
	const seenResultIDs = new Set(inputResultIDs);
	const rows: UIConversationMessage[] = [];

	for (const message of messages) {
		rows.push(message);
		if (message.role !== RoleEnum.Assistant) {
			continue;
		}

		const outputs = (message.uiToolOutputs ?? []).filter(output => {
			if (seenResultIDs.has(output.id)) {
				return false;
			}
			seenResultIDs.add(output.id);
			return true;
		});
		if (outputs.length === 0) {
			continue;
		}

		const id = `session-result-presentation:${message.id}`;
		const previous = previousMessagesByID?.get(id);
		const reusable =
			previous &&
			previous.role === RoleEnum.Tool &&
			previous.status === Status.Completed &&
			previous.createdAt === message.createdAt &&
			previous.modelOperationID === message.modelOperationID &&
			previous.uiContent === '' &&
			canReuseProjectedToolOutputs(previous.uiToolOutputs, outputs);

		rows.push(
			reusable
				? previous
				: {
						id,
						createdAt: message.createdAt,
						role: RoleEnum.Tool,
						status: Status.Completed,
						modelOperationID: message.modelOperationID,
						uiContent: '',
						uiToolOutputs: outputs,
					}
		);
	}

	return rows;
}

export function projectSessionTurnTranscript(snapshot: SessionSnapshot, turn: Turn): UIConversationMessage[] {
	const scopedSnapshot: SessionSnapshot = {
		...snapshot,
		session: {
			...snapshot.session,
			conversation: {
				...snapshot.session.conversation,
				messages: safeTurnTranscript(turn),
			},
		},
		turns: [turn],
	};
	const index = indexTurns(scopedSnapshot);
	const transcript = safeTurnTranscript(turn);
	const messages = transcript.map(message => projectConversationMessage(message, scopedSnapshot, index));
	for (const operation of presentationFallbackOperations(turn)) {
		const outputRecorded = transcript.some(
			message => message.role === SessionMessageRole.Assistant && message.modelOperationID === operation.id
		);

		if (!outputRecorded) {
			const fallback = projectOperationFallback(turn, operation, scopedSnapshot, index);
			if (fallback) {
				messages.push(fallback);
			}
		}
	}

	const terminal = projectTerminalTurnOutcome(turn, transcript, messages);
	if (terminal) {
		messages.push(terminal);
	}

	return toolResultPresentationRows(messages);
}

export function projectSessionSnapshotToConversation(
	snapshot: SessionSnapshot | null | undefined,
	previousConversation?: UIConversation
): UIConversation {
	if (!snapshot?.session?.conversation) {
		return (
			previousConversation ?? {
				schemaVersion: 'session-v1',
				id: '',
				title: workflowSessionTitle(),
				createdAt: '',
				updatedAt: '',
				messages: [],
			}
		);
	}

	const ind = indexTurns(snapshot);
	const previousMessagesByID = new Map(previousConversation?.messages.map(message => [message.id, message] as const));
	const turns = safeSnapshotTurns(snapshot);
	const conversationMessages = safeConversationMessages(snapshot);
	const visibleMessageIDs = new Set(conversationMessages.map(message => message.id));
	const messages = conversationMessages.map(message => {
		const previous = previousMessagesByID.get(message.id);
		const indexedOperation = indexedOperationForMessage(message, ind);
		const evidence: ConversationProjectionEvidence = {
			fingerprint: messageProjectionFingerprint(snapshot.session.id, message, indexedOperation, ind),
		};
		const recorded = previous ? CONVERSATION_PROJECTION_EVIDENCE.get(previous) : undefined;
		if (previous && recorded?.fingerprint === evidence.fingerprint) {
			return previous;
		}

		const projected = projectConversationMessage(message, snapshot, ind);
		CONVERSATION_PROJECTION_EVIDENCE.set(projected, evidence);
		return projected;
	});

	for (const turn of turns) {
		if (turn.scope.isolated) {
			continue;
		}

		for (const operation of presentationFallbackOperations(turn)) {
			if (!visibleMessageIDs.has(operation.current.id)) {
				continue;
			}

			const hasPersistedAssistant = conversationMessages.some(
				message => message.role === SessionMessageRole.Assistant && message.modelOperationID === operation.id
			);

			if (!hasPersistedAssistant) {
				const fallbackID = `session-stream:${turn.id}:${operation.id}`;
				const fingerprint = fallbackProjectionFingerprint(turn, operation, ind);
				const previous = previousMessagesByID.get(fallbackID);
				const recorded = previous ? CONVERSATION_PROJECTION_EVIDENCE.get(previous) : undefined;

				if (previous && recorded?.fingerprint === fingerprint) {
					messages.push(previous);
					continue;
				}

				const fallback = projectOperationFallback(turn, operation, snapshot, ind);
				if (fallback) {
					CONVERSATION_PROJECTION_EVIDENCE.set(fallback, { fingerprint });
					messages.push(fallback);
				}
			}
		}
	}

	for (const turn of turns) {
		if (turn.scope.isolated) {
			continue;
		}
		const terminalOutcome = projectTerminalTurnOutcome(turn, conversationMessages, messages);
		if (terminalOutcome) {
			const previous = previousMessagesByID.get(terminalOutcome.id);
			messages.push(
				previous?.status === terminalOutcome.status &&
					previous.uiContent === terminalOutcome.uiContent &&
					previous.error?.message === terminalOutcome.error?.message
					? previous
					: terminalOutcome
			);
		}
	}

	const next: UIConversation = {
		schemaVersion: 'session-v1',
		id: snapshot.session.id,
		title: workflowSessionTitle(snapshot.session.title),
		createdAt: snapshot.session.createdAt,
		updatedAt: snapshot.session.updatedAt,
		messages: toolResultPresentationRows(messages, previousMessagesByID),
	};

	if (
		previousConversation?.schemaVersion === next.schemaVersion &&
		previousConversation.id === next.id &&
		previousConversation.title === next.title &&
		previousConversation.createdAt === next.createdAt &&
		previousConversation.updatedAt === next.updatedAt &&
		previousConversation.messages.length === next.messages.length &&
		previousConversation.messages.every((message, index) => message === next.messages[index])
	) {
		return previousConversation;
	}

	return next;
}

export function sessionTurnIsActive(turn: Turn | undefined): boolean {
	return Boolean(
		turn &&
		turn.state !== SessionTurnState.Completed &&
		turn.state !== SessionTurnState.Failed &&
		turn.state !== SessionTurnState.Cancelled
	);
}

export function sessionTurnHasLiveRuntimeWork(turn: Turn | undefined): boolean {
	return Boolean(
		turn?.modelOperations?.some(modelOperationIsLive) ||
		turn?.toolCalls?.some(
			call =>
				call.state === SessionToolCallState.Running ||
				call.state === SessionToolCallState.Evaluating ||
				call.state === SessionToolCallState.EvaluationQueued ||
				call.state === SessionToolCallState.ExecutionQueued
		)
	);
}
