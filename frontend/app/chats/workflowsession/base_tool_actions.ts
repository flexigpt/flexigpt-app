import type { Turn } from '@/spec/session/base';
import type { SessionToolCall } from '@/spec/session/base_tool';
import type { UISessionToolCallActions } from '@/spec/session/ui_tool';
import { SessionOperationState, SessionTurnState } from '@/spec/session/base';
import { SessionToolCallState } from '@/spec/session/base_tool';

export enum UISessionToolAction {
	Execute = 'execute',
	Retry = 'retry',
	Skip = 'skip',
	UseError = 'useError',
}

function unavailable(reason: string): UISessionToolCallActions {
	return {
		canExecute: false,
		canRetry: false,
		canSkip: false,
		canUseError: false,
		reason,
	};
}

export function sessionToolCallActions(call: SessionToolCall, turn: Turn | undefined): UISessionToolCallActions {
	if (!turn) {
		return unavailable('The owning response is unavailable.');
	}
	if (call.providerManaged) {
		return unavailable('This Tool is managed by the Model provider.');
	}
	if (call.consumedByOperationID) {
		return unavailable('This Tool result has already been consumed.');
	}
	if (
		turn.state === SessionTurnState.Completed ||
		turn.state === SessionTurnState.Failed ||
		turn.state === SessionTurnState.Cancelled
	) {
		return unavailable('The owning response has settled.');
	}
	if (turn.controls.cancellationRequested) {
		return unavailable('The owning response is being cancelled.');
	}
	if (turn.controls.paused) {
		return unavailable('Resume the response before changing its Tool work.');
	}

	const activeOperation = turn.modelOperations?.find(operation => operation.id === turn.activeModelOperationID);
	if (
		activeOperation?.state === SessionOperationState.Queued ||
		activeOperation?.state === SessionOperationState.Preparing ||
		activeOperation?.state === SessionOperationState.Running
	) {
		return unavailable('The current Model operation is still running.');
	}
	if (call.waitID) {
		return unavailable('Review the pending request for this Tool.');
	}
	if (call.state === SessionToolCallState.Uncertain) {
		return unavailable('The external outcome is unconfirmed. Use recovery review.');
	}
	if (call.state === SessionToolCallState.Blocked) {
		return unavailable('The Tool is blocked. Review its configuration or recovery request.');
	}
	if (call.state === SessionToolCallState.Cancelled) {
		return unavailable('This Tool call was cancelled.');
	}
	if (turn.state !== SessionTurnState.Waiting) {
		return unavailable('The response is not waiting for a manual Tool action.');
	}
	if (call.automatic && !turn.controls.automaticTools.enabled) {
		return unavailable('Automatic execution is controlled by the runtime.');
	}

	const executable =
		call.state === SessionToolCallState.Proposed ||
		call.state === SessionToolCallState.Pending ||
		call.state === SessionToolCallState.Ready;
	const failed = call.state === SessionToolCallState.Failed;

	return {
		canExecute: executable,
		canRetry: failed,
		canSkip: executable,
		canUseError: failed,
	};
}

export function sessionToolActionAllowed(actions: UISessionToolCallActions, action: UISessionToolAction): boolean {
	switch (action) {
		case UISessionToolAction.Execute:
			return actions.canExecute;
		case UISessionToolAction.Retry:
			return actions.canRetry;
		case UISessionToolAction.Skip:
			return actions.canSkip;
		case UISessionToolAction.UseError:
			return actions.canUseError;
	}
}
