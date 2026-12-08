import type { WorkflowExecution, WorkflowSessionSnapshot, WorkflowWorkItem } from '@/spec/workflowsession';
import { WorkflowSessionWorkItemState, WorkflowSessionWorkItemType } from '@/spec/workflowsession';

const TERMINAL_EXECUTION_STATES = new Set(['completed', 'failed', 'cancelled']);

export function workflowSessionIsClosing(snapshot: WorkflowSessionSnapshot | undefined): boolean {
	return snapshot?.closing !== undefined;
}

export interface WorkflowManualWorkItem {
	executionID: string;
	workItemID: string;
	label: string;
	canExecute: boolean;
	canRetry: boolean;
}

function workItemLabel(item: WorkflowWorkItem): string {
	switch (item.type) {
		case WorkflowSessionWorkItemType.Tool:
			return 'Workflow Tool';
		case WorkflowSessionWorkItemType.BaseTurn:
			return 'Workflow response';
		case WorkflowSessionWorkItemType.Transform:
			return 'Workflow transformation';
		case WorkflowSessionWorkItemType.Condition:
			return 'Workflow decision';
		default:
			return 'Workflow step';
	}
}

export function manualWorkflowWorkItems(execution: WorkflowExecution | undefined): WorkflowManualWorkItem[] {
	if (!execution) {
		return [];
	}

	return execution.workItems.flatMap(item => {
		if (item.automatic) {
			return [];
		}

		const canExecute = item.state === WorkflowSessionWorkItemState.Ready;
		const canRetry =
			item.state === WorkflowSessionWorkItemState.Failed ||
			item.state === WorkflowSessionWorkItemState.Blocked ||
			item.state === WorkflowSessionWorkItemState.Uncertain;

		if (!canExecute && !canRetry) {
			return [];
		}

		return [
			{
				executionID: execution.id,
				workItemID: item.id,
				label: workItemLabel(item),
				canExecute,
				canRetry,
			},
		];
	});
}

function workflowSessionForegroundExecution(
	snapshot: WorkflowSessionSnapshot | undefined
): WorkflowExecution | undefined {
	const executionID = snapshot?.foregroundExecutionID;

	if (!executionID) {
		return undefined;
	}

	return snapshot.workflow.executions.find(execution => execution.id === executionID);
}

export function workflowExecutionIsActive(execution: Pick<WorkflowExecution, 'state'> | undefined): boolean {
	if (!execution) {
		return false;
	}

	return !TERMINAL_EXECUTION_STATES.has(execution.state);
}

export function workflowSessionHasActiveForegroundExecution(snapshot: WorkflowSessionSnapshot | undefined): boolean {
	return workflowExecutionIsActive(workflowSessionForegroundExecution(snapshot));
}

export function workflowSessionCanAcceptSubmission(snapshot: WorkflowSessionSnapshot | undefined): boolean {
	if (!snapshot) {
		return true;
	}

	return snapshot.ready && !workflowSessionIsClosing(snapshot);
}

export function workflowSessionClosingMessage(snapshot: WorkflowSessionSnapshot | undefined): string | undefined {
	if (!workflowSessionIsClosing(snapshot)) {
		return undefined;
	}

	return 'This conversation is closing. New messages are unavailable until deletion completes or is retried.';
}
