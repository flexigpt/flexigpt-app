import type { WorkflowExecutionID, WorkflowWorkItemID } from '@/appsdk/sessions/workflow';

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
