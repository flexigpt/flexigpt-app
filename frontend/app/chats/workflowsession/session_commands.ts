import type { SessionSnapshot, Turn } from '@/appsdk/sessions/base';
import { SessionTurnState } from '@/appsdk/sessions/base';

function isTerminalSessionTurn(turn: Turn | undefined): boolean {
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
function compareSessionTurnsNewestFirst(left: Turn, right: Turn): number {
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

export function selectedSessionTurn(
	snapshot: SessionSnapshot | null | undefined,
	preferredTurnID?: string
): Turn | undefined {
	const turns = snapshot?.turns;

	if (!Array.isArray(turns)) {
		return undefined;
	}

	if (preferredTurnID) {
		const preferred = turns.find(turn => turn.id === preferredTurnID);
		if (preferred) {
			return preferred;
		}
	}

	const foregroundTurns = turns.filter(turn => !turn.scope.isolated);

	return (
		foregroundTurns.find(turn => !isTerminalSessionTurn(turn)) ??
		foregroundTurns.toSorted(compareSessionTurnsNewestFirst)[0]
	);
}
