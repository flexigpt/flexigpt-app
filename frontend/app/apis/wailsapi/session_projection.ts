import type {
	Session,
	SessionCommandReceipt,
	SessionContinuation,
	SessionConversationMessage,
	SessionModelOperation,
	SessionSnapshot,
	SessionTurn,
	SessionTurnSnapshot,
} from '@/spec/session_base';
import type { MCPAppContextUpdate } from '@/spec/session_mcp';
import type { SessionStoreConversationProjection } from '@/spec/session_store';

import {
	goBytesFromWails,
	optionalWailsString,
	requiredObject,
	requireWailsBoolean,
	requireWailsFiniteNumber,
	requireWailsString,
	stringArrayFromWails,
	wailsObjectArrayOrEmpty,
} from '@/apis/wailsapi/transport';

export function sessionCommandReceiptFromWails(value: unknown, operation: string): SessionCommandReceipt {
	const receipt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		commandID: requireWailsString(receipt.commandID, `${operation}.commandID`),
		accepted: requireWailsBoolean(receipt.accepted, `${operation}.accepted`),
		messageIDs: stringArrayFromWails(receipt.messageIDs, `${operation}.messageIDs`),
		conversationRevision:
			receipt.conversationRevision === null || receipt.conversationRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.conversationRevision, `${operation}.conversationRevision`),
		conversationEpoch:
			receipt.conversationEpoch === null || receipt.conversationEpoch === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.conversationEpoch, `${operation}.conversationEpoch`),
		duplicate:
			receipt.duplicate === undefined ? undefined : requireWailsBoolean(receipt.duplicate, `${operation}.duplicate`),
		sessionID: optionalWailsString(receipt.sessionID, `${operation}.sessionID`),
		turnID: optionalWailsString(receipt.turnID, `${operation}.turnID`),
		sessionRevision:
			receipt.sessionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.sessionRevision, `${operation}.sessionRevision`),
		turnRevision:
			receipt.turnRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.turnRevision, `${operation}.turnRevision`),
		operationIDs: stringArrayFromWails(receipt.operationIDs, `${operation}.operationIDs`),
		toolCallIDs: stringArrayFromWails(receipt.toolCallIDs, `${operation}.toolCallIDs`),
		waitIDs: stringArrayFromWails(receipt.waitIDs, `${operation}.waitIDs`),
		alreadyActiveToolCallIDs: stringArrayFromWails(
			receipt.alreadyActiveToolCallIDs,
			`${operation}.alreadyActiveToolCallIDs`
		),
		starterText: optionalWailsString(receipt.starterText, `${operation}.starterText`),
		message: optionalWailsString(receipt.message, `${operation}.message`),
		preparationFailure:
			receipt.preparationFailure === null || receipt.preparationFailure === undefined
				? undefined
				: requiredObject<NonNullable<SessionCommandReceipt['preparationFailure']>>(
						receipt.preparationFailure,
						`${operation}.preparationFailure`
					),
	};
}

function appContextUpdateFromWails(value: unknown, operation: string): MCPAppContextUpdate {
	const rawUpdate = requiredObject<Record<string, unknown>>(value, operation);
	const update = requiredObject<MCPAppContextUpdate>(value, operation);

	return {
		...update,
		content:
			rawUpdate.content === null || rawUpdate.content === undefined
				? undefined
				: wailsObjectArrayOrEmpty(rawUpdate.content, `${operation}.content`).map((v, index) => {
						const rawContent = requiredObject<Record<string, unknown>>(v, `${operation}.content[${index}]`);
						const content = requiredObject<NonNullable<MCPAppContextUpdate['content']>[number]>(
							v,
							`${operation}.content[${index}]`
						);

						return {
							...content,
							data: goBytesFromWails(rawContent.data, `${operation}.content[${index}].data`),
						};
					}),
	};
}

function conversationMessageFromWails(value: unknown, operation: string): SessionConversationMessage {
	const rawMessage = requiredObject<Record<string, unknown>>(value, operation);
	const message = requiredObject<SessionConversationMessage>(value, operation);

	return {
		...message,
		appContext:
			rawMessage.appContext === null || rawMessage.appContext === undefined
				? undefined
				: wailsObjectArrayOrEmpty(rawMessage.appContext, `${operation}.appContext`).map((context, index) =>
						appContextUpdateFromWails(context, `${operation}.appContext[${index}]`)
					),
	};
}

function continuationFromWails(value: unknown, operation: string): SessionContinuation {
	const rawContinuation = requiredObject<Record<string, unknown>>(value, operation);
	const continuation = requiredObject<SessionContinuation>(value, operation);

	return {
		...continuation,
		appContext:
			rawContinuation.appContext === null || rawContinuation.appContext === undefined
				? undefined
				: wailsObjectArrayOrEmpty(rawContinuation.appContext, `${operation}.appContext`).map((context, index) =>
						appContextUpdateFromWails(context, `${operation}.appContext[${index}]`)
					),
	};
}

function modelOperationFromWails(value: unknown, operation: string): SessionModelOperation {
	const rawOperation = requiredObject<Record<string, unknown>>(value, operation);
	const modelOperation = requiredObject<SessionModelOperation>(value, operation);

	return {
		...modelOperation,
		current: conversationMessageFromWails(rawOperation.current, `${operation}.current`),
		history:
			rawOperation.history === null || rawOperation.history === undefined
				? undefined
				: wailsObjectArrayOrEmpty(rawOperation.history, `${operation}.history`).map((message, index) =>
						conversationMessageFromWails(message, `${operation}.history[${index}]`)
					),
	};
}

export function sessionFromWails(value: unknown, operation: string): Session {
	const rawSession = requiredObject<Record<string, unknown>>(value, operation);
	const session = requiredObject<Session>(value, operation);
	const rawConversation = requiredObject<Record<string, unknown>>(rawSession.conversation, `${operation}.conversation`);

	return {
		...session,
		conversation: {
			...session.conversation,
			messages: wailsObjectArrayOrEmpty(rawConversation.messages, `${operation}.conversation.messages`).map(
				(message, index) => conversationMessageFromWails(message, `${operation}.conversation.messages[${index}]`)
			),
		},
		turns: wailsObjectArrayOrEmpty(rawSession.turns, `${operation}.turns`).map((turn, index) =>
			sessionTurnFromWails(turn, `${operation}.turns[${index}]`)
		),
	};
}

function sessionTurnFromWails(value: unknown, operation: string): SessionTurn {
	const rawTurn = requiredObject<Record<string, unknown>>(value, operation);
	const turn = requiredObject<SessionTurn>(value, operation);

	return {
		...turn,
		transcript: wailsObjectArrayOrEmpty(rawTurn.transcript, `${operation}.transcript`).map((message, index) =>
			conversationMessageFromWails(message, `${operation}.transcript[${index}]`)
		),
		continuation: continuationFromWails(rawTurn.continuation, `${operation}.continuation`),
		modelOperations:
			rawTurn.modelOperations === null || rawTurn.modelOperations === undefined
				? undefined
				: wailsObjectArrayOrEmpty(rawTurn.modelOperations, `${operation}.modelOperations`).map(
						(modelOperation, index) => modelOperationFromWails(modelOperation, `${operation}.modelOperations[${index}]`)
					),
	};
}

export function sessionSnapshotFromWails(value: unknown, operation: string): SessionSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		session: sessionFromWails(snapshot.session, `${operation}.session`),
		turns: wailsObjectArrayOrEmpty(snapshot.turns, `${operation}.turns`).map((turn, index) =>
			sessionTurnFromWails(turn, `${operation}.turns[${index}]`)
		),
		sequence: requireWailsFiniteNumber(snapshot.sequence, `${operation}.sequence`),
	};
}

export function sessionTurnSnapshotFromWails(value: unknown, operation: string): SessionTurnSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		sessionID: requireWailsString(snapshot.sessionID, `${operation}.sessionID`),
		sessionRevision: requireWailsFiniteNumber(snapshot.sessionRevision, `${operation}.sessionRevision`),
		turn: sessionTurnFromWails(snapshot.turn, `${operation}.turn`),
	};
}

export function sessionConversationProjectionFromWails(
	value: unknown,
	operation: string
): SessionStoreConversationProjection {
	const rawProjection = requiredObject<Record<string, unknown>>(value, operation);
	const projection = requiredObject<SessionStoreConversationProjection>(value, operation);

	return {
		...projection,
		messages: wailsObjectArrayOrEmpty(rawProjection.messages, `${operation}.messages`).map((message, index) =>
			conversationMessageFromWails(message, `${operation}.messages[${index}]`)
		),
	};
}
