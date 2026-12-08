import type { WorkflowExecution, WorkflowSessionSnapshot } from '@/spec/workflowsession';

const TERMINAL_EXECUTION_STATES = new Set(['completed', 'failed', 'cancelled']);

export function workflowSessionIsClosing(snapshot: WorkflowSessionSnapshot | undefined): boolean {
	return snapshot?.closing !== undefined;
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
