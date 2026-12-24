import type { SessionID } from '@/appsdk/sessions/base_core';
import type { WorkflowExecutionID, WorkflowWorkItemID } from '@/appsdk/sessions/workflow';

export enum WorkflowManualWorkItemScope {
	Foreground = 'foreground',
	Background = 'background',
}

export interface WorkflowManualWorkItem {
	sessionID: SessionID;
	executionID: WorkflowExecutionID;
	workItemID: WorkflowWorkItemID;
	scope: WorkflowManualWorkItemScope;
	label: string;
	canExecute: boolean;
	canRetry: boolean;
	executeDisabledReason?: string;
	retryDisabledReason?: string;
}

export function workflowManualWorkItemKey(
	item: Pick<WorkflowManualWorkItem, 'sessionID' | 'executionID' | 'workItemID'>
): string {
	return `${item.sessionID}\u0000${item.executionID}\u0000${item.workItemID}`;
}
