import type { WorkflowSessionReviewItem } from '@/chats/conversation/workflow_review_types';
import type { SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import { uiSessionResponseKey } from '@/appsdk/sessions/ui_workflow';
import { WorkflowActionKind, WorkflowWaitStatus } from '@/appsdk/sessions/workflow';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import { runtimeResponseActions, runtimeResponseTarget } from '@/chats/workflowsession/runtime_presentation';

function title(value: string): string {
	return `${value.replaceAll(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase())} request`;
}

export function workflowReviewAllowedResolutions(item: WorkflowSessionReviewItem): readonly string[] {
	const descriptor = item.actions?.find(action => action.kind === WorkflowActionKind.ResolveWait);
	if (descriptor?.allowedResolutions !== undefined) {
		return descriptor.allowedResolutions;
	}
	return item.owner === WorkflowSessionReviewOwner.Response
		? (item.baseWait.allowedResolutions ?? [])
		: (item.workflowWait.allowedResolutions ?? []);
}

export function collectWorkflowSessionReviewItems(view: SessionRuntimeView): WorkflowSessionReviewItem[] {
	const output: WorkflowSessionReviewItem[] = [];

	for (const response of view.responses) {
		const execution = view.executions.find(candidate => candidate.executionID === response.executionID);
		const step = execution?.workItems.find(candidate => candidate.id === response.workItemID);
		const actions = runtimeResponseActions(view, response);

		for (const wait of response.waits ?? []) {
			const waitActions = actions.filter(
				action => action.kind === WorkflowActionKind.ResolveWait && action.waitID === wait.id
			);
			const resolutions = waitActions[0]?.allowedResolutions ?? wait.allowedResolutions;
			if (
				(wait.status !== SessionWaitStatus.Pending && wait.status !== SessionWaitStatus.Resolving) ||
				!resolutions?.length
			) {
				continue;
			}

			output.push({
				key: JSON.stringify([uiSessionResponseKey(view.sessionID, response.executionID, response.workItemID), wait.id]),
				sessionID: view.sessionID,
				owner: WorkflowSessionReviewOwner.Response,
				target: runtimeResponseTarget(view.sessionID, response),
				title: title(wait.kind),
				summary: wait.summary,
				inputSchema: wait.inputSchema,
				createdAt: wait.createdAt,
				waitID: wait.id,
				requestKind: wait.kind,
				workflowDisplayName: execution?.workflow?.workflowName,
				participantDisplayName: step?.displayName,
				baseWait: wait,
				actions: waitActions,
			});
		}
	}

	for (const execution of view.executions) {
		for (const wait of execution.waits ?? []) {
			const waitActions = execution.actions.filter(
				action => action.kind === WorkflowActionKind.ResolveWait && action.waitID === wait.id
			);
			const resolutions = waitActions[0]?.allowedResolutions ?? wait.allowedResolutions;
			if (
				(wait.status !== WorkflowWaitStatus.Pending && wait.status !== WorkflowWaitStatus.Resolving) ||
				!resolutions?.length
			) {
				continue;
			}

			const step = execution.workItems.find(candidate => candidate.id === wait.workItemID);
			output.push({
				key: JSON.stringify([view.sessionID, 'workflow', execution.executionID, wait.id]),
				sessionID: view.sessionID,
				owner: WorkflowSessionReviewOwner.Workflow,
				executionID: execution.executionID,
				title: title(wait.kind),
				summary: wait.summary,
				inputSchema: wait.inputSchema,
				createdAt: step?.createdAt ?? execution.createdAt,
				waitID: wait.id,
				requestKind: wait.kind,
				workflowDisplayName: execution.workflow?.workflowName,
				participantDisplayName: step?.displayName,
				assigneeUsers: wait.assignees?.users,
				assigneeRoles: wait.assignees?.roles,
				workflowWait: wait,
				actions: waitActions,
			});
		}
	}

	return output.toSorted((left, right) => {
		const leftTime = Date.parse(left.createdAt);
		const rightTime = Date.parse(right.createdAt);
		return (Number.isFinite(leftTime) ? leftTime : 0) - (Number.isFinite(rightTime) ? rightTime : 0);
	});
}
