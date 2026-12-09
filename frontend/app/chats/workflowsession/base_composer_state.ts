import type { SessionTurn } from '@/spec/session_base';
import { SessionTurnState } from '@/spec/session_base';
import { SessionToolCallState, SessionWaitStatus } from '@/spec/session_base_tool';

/**
 * A waiting Turn is still active, but is not necessarily busy generating.
 * Keep continuation eligibility in one place so rendering and submission
 * enforce the same rules.
 */
export function getSessionTurnComposerState(turn: SessionTurn | undefined, hasUnconsumedToolResults = false) {
	const isActive = Boolean(
		turn &&
		turn.state !== SessionTurnState.Completed &&
		turn.state !== SessionTurnState.Failed &&
		turn.state !== SessionTurnState.Cancelled
	);
	const pendingWait = isActive ? turn?.waits?.find(wait => wait.status === SessionWaitStatus.Pending) : undefined;
	const calls = isActive ? (turn?.toolCalls ?? []) : [];
	const pendingExecutableToolCallIDs = calls
		.filter(
			call =>
				call.state === SessionToolCallState.Proposed ||
				call.state === SessionToolCallState.Pending ||
				call.state === SessionToolCallState.Ready
		)
		.map(call => call.id);

	// Failed/running/approval-waiting calls must not be mistaken for a
	// completed manual batch merely because they are not executable yet.
	const hasUnresolvedToolCalls = calls.some(
		call => call.state !== SessionToolCallState.Resolved && call.state !== SessionToolCallState.Observed
	);
	const isWaitingForUser = turn?.state === SessionTurnState.Waiting && !pendingWait;
	const hasStagedContinuation = Boolean(
		isActive && turn && turn.continuation.revision > (turn.continuation.consumedRevision ?? 0)
	);
	const canStageContinuationInput = isWaitingForUser;
	const canComposeContinuationInput = canStageContinuationInput && !hasUnresolvedToolCalls;
	const canContinueWithoutDraft =
		canComposeContinuationInput &&
		(hasStagedContinuation || hasUnconsumedToolResults || turn?.continuationRequested === true);

	return {
		isActive,
		pendingWait,
		pendingExecutableToolCallIDs,
		hasStagedContinuation,
		canComposeContinuationInput,
		canStageContinuationInput,
		canContinueWithoutDraft,
		canRunPendingToolCalls: isWaitingForUser && pendingExecutableToolCallIDs.length > 0,
	};
}
