import type { TurnID } from '@/spec/session/base_core';
import type {
	UnifiedSessionSnapshot,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowExecutionPresentation,
	WorkflowWorkItem,
	WorkflowWorkItemID,
} from '@/spec/session/workflow';
import {
	WorkflowActionKind,
	WorkflowExecutionState,
	WorkflowSessionClosingPhase,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/spec/session/workflow';

export enum WorkflowManualWorkItemScope {
	Foreground = 'foreground',
	Background = 'background',
}

export interface WorkflowManualWorkItem {
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
	scope: WorkflowManualWorkItemScope;
	label: string;
	canExecute: boolean;
	canRetry: boolean;
	executeDisabledReason?: string;
	retryDisabledReason?: string;
}

export function workflowSessionIsClosing(snapshot: UnifiedSessionSnapshot | undefined): boolean {
	return snapshot?.closing !== undefined;
}

export function workItemLabel(item: WorkflowWorkItem): string {
	switch (item.type) {
		case WorkflowWorkItemType.Tool:
			return 'Workflow Tool';
		case WorkflowWorkItemType.BaseTurn:
			return 'Workflow response';
		case WorkflowWorkItemType.Transform:
			return 'Workflow transformation';
		case WorkflowWorkItemType.Condition:
			return 'Workflow decision';
		case WorkflowWorkItemType.Compensation:
			return 'Workflow compensation';
		case WorkflowWorkItemType.Reconciliation:
			return 'Workflow reconciliation';
		default:
			return 'Workflow step';
	}
}

export function workflowWorkItemTurnID(execution: WorkflowExecution, item: WorkflowWorkItem): TurnID | undefined {
	return (
		item.input.baseTurn?.reference?.turnID ??
		execution.attempts.findLast(attempt => attempt.workItemID === item.id && attempt.baseTurnID !== undefined)
			?.baseTurnID
	);
}

export function workflowExecutionIsActive(execution: Pick<WorkflowExecution, 'state'> | undefined): boolean {
	return Boolean(
		execution &&
		execution.state !== WorkflowExecutionState.Completed &&
		execution.state !== WorkflowExecutionState.Failed &&
		execution.state !== WorkflowExecutionState.Cancelled
	);
}

export function manualWorkflowWorkItems(
	execution: WorkflowExecution | undefined,
	scope: WorkflowManualWorkItemScope = WorkflowManualWorkItemScope.Foreground,
	presentation?: WorkflowExecutionPresentation
): WorkflowManualWorkItem[] {
	if (!execution || !workflowExecutionIsActive(execution)) {
		return [];
	}

	if (presentation) {
		const rawWorkItems = new Map(execution.workItems.map(item => [item.id, item]));

		return presentation.workItems.flatMap(item => {
			const execute = presentation.actions.find(
				action => action.kind === WorkflowActionKind.ExecuteWorkItem && action.workItemID === item.id
			);
			const retry = presentation.actions.find(
				action => action.kind === WorkflowActionKind.RetryWorkItem && action.workItemID === item.id
			);

			if (!execute && !retry) {
				return [];
			}

			const raw = rawWorkItems.get(item.id);

			return [
				{
					executionID: execution.id,
					workItemID: item.id,
					scope,
					label: item.displayName || (raw ? workItemLabel(raw) : 'Workflow step'),
					canExecute: execute?.available === true,
					canRetry: retry?.available === true,
					...(execute?.disabledReason ? { executeDisabledReason: execute.disabledReason } : {}),
					...(retry?.disabledReason ? { retryDisabledReason: retry.disabledReason } : {}),
				},
			];
		});
	}

	if (execution.controls.paused || execution.controls.cancellationRequested) {
		return [];
	}

	const itemsByID = new Map(execution.workItems.map(item => [item.id, item]));

	return execution.workItems.flatMap(item => {
		if (item.automatic || item.requested || item.consumedByWorkItemID) {
			return [];
		}

		const dependenciesComplete = (item.dependencies ?? []).every(
			id => itemsByID.get(id)?.state === WorkflowWorkItemState.Completed
		);
		const canExecute = item.state === WorkflowWorkItemState.Ready && dependenciesComplete && !item.waitID;
		const retryableType = item.type === WorkflowWorkItemType.Tool || item.type === WorkflowWorkItemType.BaseTurn;
		const canRetry =
			retryableType &&
			!item.waitID &&
			(item.state === WorkflowWorkItemState.Failed || item.state === WorkflowWorkItemState.Blocked);

		if (!canExecute && !canRetry) {
			return [];
		}

		return [
			{
				executionID: execution.id,
				workItemID: item.id,
				scope,
				label: workItemLabel(item),
				canExecute,
				canRetry,
			},
		];
	});
}

export function workflowSessionHasActiveForegroundExecution(snapshot: UnifiedSessionSnapshot | undefined): boolean {
	const executionID = snapshot?.foregroundExecutionID;
	return Boolean(
		executionID &&
		workflowExecutionIsActive(snapshot?.workflow.executions.find(execution => execution.id === executionID))
	);
}

export function workflowSessionCanAcceptSubmission(snapshot: UnifiedSessionSnapshot | undefined): boolean {
	return snapshot !== undefined && snapshot.ready && !workflowSessionIsClosing(snapshot);
}

export function workflowSessionClosingMessage(snapshot: UnifiedSessionSnapshot | undefined): string | undefined {
	const closing = snapshot?.closing;
	if (!closing) {
		return undefined;
	}

	const phase =
		closing.phase === WorkflowSessionClosingPhase.Cancelling
			? 'Cancellation is in progress.'
			: closing.phase === WorkflowSessionClosingPhase.Settling
				? 'Waiting for accepted work to settle.'
				: closing.phase === WorkflowSessionClosingPhase.Deleting
					? 'Committing deletion.'
					: 'Deletion needs attention.';
	const progress = closing.progress;
	const remaining = [
		progress.pendingSubmissions > 0
			? `${progress.pendingSubmissions} submission${progress.pendingSubmissions === 1 ? '' : 's'}`
			: undefined,
		progress.activeExecutions > 0
			? `${progress.activeExecutions} execution${progress.activeExecutions === 1 ? '' : 's'}`
			: undefined,
		progress.activeTurns > 0 ? `${progress.activeTurns} response${progress.activeTurns === 1 ? '' : 's'}` : undefined,
		progress.pendingPublications > 0
			? `${progress.pendingPublications} publication${progress.pendingPublications === 1 ? '' : 's'}`
			: undefined,
	]
		.filter((value): value is string => value !== undefined)
		.join(', ');

	return [
		phase,
		remaining ? `Still settling: ${remaining}.` : undefined,
		closing.failure?.message,
		closing.retryable ? 'You can retry deletion after the reported work settles.' : undefined,
	]
		.filter((value): value is string => Boolean(value))
		.join(' ');
}
