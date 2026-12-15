import type { Turn } from '@/appsdk/sessions/base';
import type { WorkflowActionDescriptor } from '@/appsdk/sessions/workflow';
import { SessionTurnState } from '@/appsdk/sessions/base';
import { SessionToolCallState, SessionWaitKind, SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import { WorkflowActionKind, WorkflowActionOwner } from '@/appsdk/sessions/workflow';
import { sessionToolCallActions } from '@/chats/workflowsession/tool_actions';

export function getSessionTurnComposerState(
	turn: Turn | undefined,
	hasUnconsumedToolResults = false,
	actions: readonly WorkflowActionDescriptor[] = []
) {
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
		.filter(call => sessionToolCallActions(call, actions).canExecute)
		.map(call => call.id);

	const hasUnresolvedToolCalls = calls.some(
		call => call.state !== SessionToolCallState.Resolved && call.state !== SessionToolCallState.Observed
	);
	const controlsPermitWork = turn?.controls.paused !== true && turn?.controls.cancellationRequested !== true;
	const isWaiting = turn?.state === SessionTurnState.Waiting && controlsPermitWork;
	const isManualToolWait =
		pendingWait?.status === SessionWaitStatus.Pending && pendingWait.kind === SessionWaitKind.ManualToolExecution;
	const canStageContinuationInput = isWaiting && (!pendingWait || isManualToolWait);
	const canComposeContinuationInput = canStageContinuationInput && !hasUnresolvedToolCalls && !pendingWait;
	const hasStagedContinuation = Boolean(
		isActive && turn && turn.continuation.revision > (turn.continuation.consumedRevision ?? 0)
	);
	const continueAction = actions.find(
		action =>
			action.owner === WorkflowActionOwner.Turn &&
			action.turnID === turn?.id &&
			action.kind === WorkflowActionKind.ContinueTurn
	);
	const hasAcceptedContinuationContent =
		hasStagedContinuation ||
		hasUnconsumedToolResults ||
		calls.some(
			call => call.selectedResultID !== undefined && call.results?.some(result => result.id === call.selectedResultID)
		) ||
		turn?.continuationRequested === true;

	return {
		isActive,
		pendingWait,
		pendingExecutableToolCallIDs,
		hasStagedContinuation,
		canComposeContinuationInput,
		canStageContinuationInput,
		canContinueWithoutDraft: hasAcceptedContinuationContent && continueAction?.available === true,
		canRunPendingToolCalls: pendingExecutableToolCallIDs.length > 0,
	};
}
