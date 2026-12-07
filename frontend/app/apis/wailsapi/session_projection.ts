import type {
	Session,
	SessionListItem,
	SessionSnapshot,
	SessionTurn,
	SessionTurnListItem,
	SessionTurnSnapshot,
	SessionUserMessageSkillTemplateResult,
} from '@/spec/session';
import type { SessionCommandReceipt, SessionOpaqueJSON, SessionRuntimeEvent } from '@/spec/session_base';
import type { MCPAppResourceReadResult } from '@/spec/session_mcp';
import type {
	SessionStoreConversationProjection,
	SessionStoreSessionListItem,
	SessionStoreSessionPage,
} from '@/spec/sessionstore';
import { SessionRuntimeEventKind } from '@/spec/session_base';

import {
	enumFromWails,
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

export function sessionUserMessageSkillTemplateResultFromWails(
	value: unknown,
	operation: string
): SessionUserMessageSkillTemplateResult {
	const result = requiredObject<Record<string, unknown>>(value, operation);

	return {
		skill: requiredObject(result.skill, `${operation}.skill`),
		text: requireWailsString(result.text, `${operation}.text`),
	};
}

export function sessionFromWails(value: unknown, operation: string): Session {
	return requiredObject<Session>(value, operation);
}

function sessionTurnFromWails(value: unknown, operation: string): SessionTurn {
	return requiredObject<SessionTurn>(value, operation);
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

export function sessionListItemFromWails(value: unknown, operation: string): SessionListItem {
	return requiredObject<SessionListItem>(value, operation);
}

export function sessionRuntimeEventFromWails(value: unknown, operation: string): SessionRuntimeEvent {
	const rEvent = requiredObject<Record<string, unknown>>(value, operation);
	const event = requiredObject<Record<string, unknown>>(rEvent.data, operation);

	return {
		sessionID: requireWailsString(event.sessionID, `${operation}.sessionID`),
		turnID: optionalWailsString(event.turnID, `${operation}.turnID`),
		sequence: requireWailsFiniteNumber(event.sequence, `${operation}.sequence`),
		turnSequence:
			event.turnSequence === undefined
				? undefined
				: requireWailsFiniteNumber(event.turnSequence, `${operation}.turnSequence`),
		commandID: optionalWailsString(event.commandID, `${operation}.commandID`),
		operationID: optionalWailsString(event.operationID, `${operation}.operationID`),
		toolCallID: optionalWailsString(event.toolCallID, `${operation}.toolCallID`),
		toolAttemptID: optionalWailsString(event.toolAttemptID, `${operation}.toolAttemptID`),
		waitID: optionalWailsString(event.waitID, `${operation}.waitID`),
		kind: enumFromWails(event.kind, SessionRuntimeEventKind, `${operation}.kind`),
		at: requireWailsString(event.at, `${operation}.at`),
		data: event.data === undefined ? undefined : (event.data as SessionOpaqueJSON),
	};
}

export function mcpAppResourceReadResultFromWails(value: unknown, operation: string): MCPAppResourceReadResult {
	return requiredObject<MCPAppResourceReadResult>(value, operation);
}

function sessionStoreSessionListItemFromWails(value: unknown, operation: string): SessionStoreSessionListItem {
	return requiredObject<SessionStoreSessionListItem>(value, operation);
}

export function sessionStoreSessionPageFromWails(value: unknown, operation: string): SessionStoreSessionPage {
	const page = requiredObject<Record<string, unknown>>(value, operation);

	return {
		items: wailsObjectArrayOrEmpty(page.items, `${operation}.items`).map((item, index) =>
			sessionStoreSessionListItemFromWails(item, `${operation}.items[${index}]`)
		),
		nextPageToken: optionalWailsString(page.nextPageToken, `${operation}.nextPageToken`) || undefined,
	};
}

export function sessionConversationProjectionFromWails(
	value: unknown,
	operation: string
): SessionStoreConversationProjection {
	return requiredObject<SessionStoreConversationProjection>(value, operation);
}

export function sessionTurnListItemFromWails(value: unknown, operation: string): SessionTurnListItem {
	return requiredObject<SessionTurnListItem>(value, operation);
}
