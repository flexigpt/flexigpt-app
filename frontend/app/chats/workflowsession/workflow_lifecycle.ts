import type { TurnID } from '@/appsdk/sessions/base_core';
import type {
	UnifiedSessionSnapshot,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowExecutionPresentation,
	WorkflowWorkItem,
	WorkflowWorkItemID,
} from '@/appsdk/sessions/workflow';
import {
	WorkflowActionKind,
	WorkflowExecutionState,
	WorkflowSessionClosingPhase,
	WorkflowWorkItemType,
} from '@/appsdk/sessions/workflow';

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

export function workflowManualWorkItemKey(item: Pick<WorkflowManualWorkItem, 'executionID' | 'workItemID'>): string {
	return `${item.executionID}:${item.workItemID}`;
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
		execution.attempts.findLast(attempt => attempt.workItemID === item.id && attempt.baseTurnID !== undefined)
			?.baseTurnID ?? item.input.baseTurn?.reference?.turnID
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
	if (!execution || !presentation) {
		return [];
	}

	{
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
}

/**
 * A foreground run can remain open while it waits for a person or an external
 * dependency. That state needs attention, but it is not active processing.
 */
export function workflowSessionHasLiveForegroundWork(snapshot: UnifiedSessionSnapshot | undefined): boolean {
	const executionID = snapshot?.foregroundExecutionID;
	const presentation = executionID
		? snapshot?.presentation.executions.find(execution => execution.executionID === executionID)
		: undefined;

	return (presentation?.progress.runningWorkItems ?? 0) > 0;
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
