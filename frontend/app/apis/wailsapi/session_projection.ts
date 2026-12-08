import type { Session, SessionSnapshot, SessionTurn, SessionTurnSnapshot } from '@/spec/session';
import type { SessionCommandReceipt } from '@/spec/session_base';
import type { SessionStoreConversationProjection } from '@/spec/session_store';

import {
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

export function sessionConversationProjectionFromWails(
	value: unknown,
	operation: string
): SessionStoreConversationProjection {
	return requiredObject<SessionStoreConversationProjection>(value, operation);
}
