import type { WorkflowExecutionPresentation } from '@/spec/session/workflow';

export interface MessageWorkflowActivity {
	executionID: string;
	workflowName?: string;
	state: string;
	startedAt?: string;
	completedAt?: string;
	outcomeKind?: string;
	outcomeMessage?: string;
	errorMessage?: string;
	completedWorkItems: number;
	failedWorkItems: number;
	waitingWorkItems: number;
}

function humanize(value: string | undefined): string {
	if (!value?.trim()) {
		return 'Pending';
	}

	return value
		.replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replaceAll(/[-_]/g, ' ')
		.replaceAll(/\b\w/g, character => character.toUpperCase());
}

export function messageWorkflowActivityFromExecution(
	execution: WorkflowExecutionPresentation
): MessageWorkflowActivity {
	return {
		executionID: execution.executionID,
		workflowName: execution.workflow?.workflowName,
		state: execution.state,
		startedAt: execution.createdAt,
		completedAt: execution.outcome?.completedAt,
		outcomeKind: execution.outcome?.kind,
		outcomeMessage: execution.outcome?.message,
		errorMessage: execution.outcome?.error?.message,
		completedWorkItems: execution.progress.completedWorkItems,
		failedWorkItems: execution.progress.failedWorkItems,
		waitingWorkItems: execution.progress.waitingWorkItems,
	};
}

export function messageWorkflowActivityLabel(activity: MessageWorkflowActivity): string {
	return [activity.workflowName || 'Workflow', humanize(activity.outcomeKind ?? activity.state)].join(' · ');
}

export function messageWorkflowActivityDescription(activity: MessageWorkflowActivity): string {
	const parts = [messageWorkflowActivityLabel(activity), activity.outcomeMessage, activity.errorMessage]
		.filter((value): value is string => Boolean(value?.trim()))
		.join('\n');

	return parts || 'Workflow activity is available.';
}
