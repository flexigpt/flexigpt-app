import type { TurnID } from '@/spec/session/base_core';
import type {
	UnifiedSessionSnapshot,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowWorkItem,
	WorkflowWorkItemID,
} from '@/spec/session/workflow';
import { WorkflowExecutionState, WorkflowWorkItemState, WorkflowWorkItemType } from '@/spec/session/workflow';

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
	scope: WorkflowManualWorkItemScope = WorkflowManualWorkItemScope.Foreground
): WorkflowManualWorkItem[] {
	if (
		!execution ||
		!workflowExecutionIsActive(execution) ||
		execution.controls.paused ||
		execution.controls.cancellationRequested
	) {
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
	return workflowSessionIsClosing(snapshot)
		? 'This conversation is closing. New messages are unavailable while deletion is completed or retried.'
		: undefined;
}
