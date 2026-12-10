import type { Turn } from '@/spec/session_base';
import { SessionTurnState } from '@/spec/session_base';
import { SessionToolCallState, SessionWaitKind, SessionWaitStatus } from '@/spec/session_base_tool';

import { sessionToolCallActions } from '@/chats/workflowsession/base_tool_actions';

export function getSessionTurnComposerState(turn: Turn | undefined, hasUnconsumedToolResults = false) {
	const isActive = Boolean(
		turn &&
		turn.state !== SessionTurnState.Completed &&
		turn.state !== SessionTurnState.Failed &&
		turn.state !== SessionTurnState.Cancelled
	);
	const pendingWait = isActive
		? turn?.waits?.find(
				wait => wait.status === SessionWaitStatus.Pending || wait.status === SessionWaitStatus.Resolving
			)
		: undefined;
	const calls = isActive
		? (turn?.toolCalls ?? []).filter(call => !call.providerManaged && !call.consumedByOperationID)
		: [];
	const pendingExecutableToolCallIDs = calls
		.filter(call => sessionToolCallActions(call, turn).canExecute)
		.map(call => call.id);

	const hasUnresolvedToolCalls = calls.some(
		call => call.state !== SessionToolCallState.Resolved && call.state !== SessionToolCallState.Observed
	);
	const controlsPermitWork = turn?.controls.paused !== true && turn?.controls.cancellationRequested !== true;
	const isWaiting = turn?.state === SessionTurnState.Waiting && controlsPermitWork;
	const isManualToolWait =
		pendingWait?.status === SessionWaitStatus.Pending && pendingWait.kind === SessionWaitKind.ManualToolExecution;
	const canStageContinuationInput = isWaiting && !pendingWait;
	const canComposeContinuationInput = canStageContinuationInput && !hasUnresolvedToolCalls;
	const hasStagedContinuation = Boolean(
		isActive && turn && turn.continuation.revision > (turn.continuation.consumedRevision ?? 0)
	);
	const canContinueWithoutDraft =
		canComposeContinuationInput &&
		(hasStagedContinuation ||
			hasUnconsumedToolResults ||
			calls.some(
				call => call.selectedResultID !== undefined && call.results?.some(result => result.id === call.selectedResultID)
			) ||
			turn?.continuationRequested === true);

	return {
		isActive,
		pendingWait,
		pendingExecutableToolCallIDs,
		hasStagedContinuation,
		canComposeContinuationInput,
		canStageContinuationInput,
		canContinueWithoutDraft,
		canRunPendingToolCalls: isWaiting && (!pendingWait || isManualToolWait) && pendingExecutableToolCallIDs.length > 0,
	};
}
