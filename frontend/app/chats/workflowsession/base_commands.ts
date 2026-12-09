import type { SessionSnapshot, SessionTurn } from '@/spec/session_base';
import type { SessionCommandMeta, SessionRevision } from '@/spec/session_base_core';
import { SessionTurnState } from '@/spec/session_base';

import { ensureMakeID, getUUIDv7 } from '@/lib/uuid_utils';

function newSessionCommandID(): string {
	try {
		return getUUIDv7();
	} catch {
		return ensureMakeID();
	}
}

export function sessionCommandMeta(
	sessionRevision?: SessionRevision,
	turnRevision?: SessionRevision
): SessionCommandMeta {
	return {
		id: newSessionCommandID(),
		...(sessionRevision === undefined ? {} : { expectedSessionRevision: sessionRevision }),
		...(turnRevision === undefined ? {} : { expectedTurnRevision: turnRevision }),
	};
}

export function requireAcceptedSessionCommand<
	T extends {
		accepted: boolean;
		message?: string;
	},
>(receipt: T, operation: string): T {
	if (receipt.accepted) {
		return receipt;
	}

	throw new Error(receipt.message?.trim() || `${operation} was rejected by the Session Runtime.`);
}

function isTerminalSessionTurn(turn: SessionTurn | undefined): boolean {
	if (!turn) {
		return true;
	}

	return (
		turn.state === SessionTurnState.Completed ||
		turn.state === SessionTurnState.Failed ||
		turn.state === SessionTurnState.Cancelled
	);
}

function sessionTurnTimestampMilliseconds(value: string | undefined): number {
	const parsed = Date.parse(value ?? '');
	return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

// Go serializes time.Time as RFC3339Nano, where the fractional part is
// optional. A lexical comparison can therefore rank "...:01Z" after
// "...:01.100Z", even though the latter is newer.
function compareSessionTurnsNewestFirst(left: SessionTurn, right: SessionTurn): number {
	const leftUpdatedAt = sessionTurnTimestampMilliseconds(left.updatedAt);
	const rightUpdatedAt = sessionTurnTimestampMilliseconds(right.updatedAt);
	if (leftUpdatedAt !== rightUpdatedAt) {
		return rightUpdatedAt > leftUpdatedAt ? 1 : -1;
	}

	const leftCreatedAt = sessionTurnTimestampMilliseconds(left.createdAt);
	const rightCreatedAt = sessionTurnTimestampMilliseconds(right.createdAt);
	if (leftCreatedAt !== rightCreatedAt) {
		return rightCreatedAt > leftCreatedAt ? 1 : -1;
	}

	return right.id.localeCompare(left.id);
}

export function selectedSessionTurn(snapshot: SessionSnapshot, preferredTurnID?: string): SessionTurn | undefined {
	if (preferredTurnID) {
		const preferred = snapshot.turns.find(turn => turn.id === preferredTurnID);
		if (preferred) {
			return preferred;
		}
	}

	return (
		snapshot.turns.find(turn => !isTerminalSessionTurn(turn)) ??
		[...snapshot.turns].toSorted(compareSessionTurnsNewestFirst)[0]
	);
}
