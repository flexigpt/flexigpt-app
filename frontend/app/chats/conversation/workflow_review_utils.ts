import { SessionWaitStatus } from '@/appsdk/sessions/spec/base_tool';
import { uiSessionResponseKey } from '@/appsdk/sessions/spec/ui_workflow';
import { WorkflowActionKind, WorkflowWaitKind, WorkflowWaitStatus } from '@/appsdk/sessions/spec/workflow';

import type { WorkflowSessionReviewItem } from '@/chats/conversation/workflow_review_types';
import type { SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import { scopedRuntimeActions } from '@/chats/workflowsession/runtime_action_scope';
import { runtimeResponseActions, runtimeResponseTarget } from '@/chats/workflowsession/runtime_presentation';
import { linksCall, needsActionInput } from '@/chats/workflowsession/tool_actions';

function title(value: string): string {
	if (value === 'recovery') {
		return 'Review Tool options';
	}
	if (value === 'manualToolExecution') {
		return 'Run Tool';
	}
	return `${value.replaceAll(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase())} request`;
}

export function workflowReviewAllowedResolutions(item: WorkflowSessionReviewItem): readonly string[] {
	const pending =
		item.owner === WorkflowSessionReviewOwner.Response
			? item.baseWait.status === SessionWaitStatus.Pending
			: item.workflowWait.status === WorkflowWaitStatus.Pending;
	const descriptor = item.actions?.find(
		action => action.kind === WorkflowActionKind.ResolveWait && action.waitID === item.waitID
	);
	if (!pending || descriptor?.available === false) {
		return [];
	}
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
			if (wait.status !== SessionWaitStatus.Pending && wait.status !== SessionWaitStatus.Resolving) {
				continue;
			}
			const toolCallIDs = (response.toolCalls ?? []).filter(call => linksCall(wait, call)).map(call => call.id);
			if (wait.toolCallID && !toolCallIDs.includes(wait.toolCallID)) {
				toolCallIDs.push(wait.toolCallID);
			}
			const target = runtimeResponseTarget(view.sessionID, response);

			for (const descriptor of actions) {
				if (descriptor.waitID !== wait.id || !descriptor.toolCallID) {
					continue;
				}
				if (
					descriptor.kind !== WorkflowActionKind.ResolveWait &&
					descriptor.kind !== WorkflowActionKind.ExecuteToolCall
				) {
					continue;
				}
				if (!toolCallIDs.includes(descriptor.toolCallID)) {
					toolCallIDs.push(descriptor.toolCallID);
				}
			}

			output.push({
				key: JSON.stringify([uiSessionResponseKey(view.sessionID, response.executionID, response.workItemID), wait.id]),
				sessionID: view.sessionID,
				owner: WorkflowSessionReviewOwner.Response,
				target,
				toolTarget: target,
				toolCallIDs,
				title: title(wait.kind),
				summary: wait.summary,
				inputSchema: needsActionInput(wait.inputSchema) ? wait.inputSchema : waitActions[0]?.inputSchema,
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
		const actions = scopedRuntimeActions(view, execution.executionID);
		for (const wait of execution.waits ?? []) {
			const waitActions = actions.filter(
				action => action.kind === WorkflowActionKind.ResolveWait && action.waitID === wait.id
			);
			const resolutions = waitActions[0]?.allowedResolutions ?? wait.allowedResolutions;
			const humanRequest = [
				WorkflowWaitKind.Approval,
				WorkflowWaitKind.Human,
				WorkflowWaitKind.Manual,
				WorkflowWaitKind.Recovery,
			].includes(wait.kind);
			if (
				(wait.status !== WorkflowWaitStatus.Pending && wait.status !== WorkflowWaitStatus.Resolving) ||
				(!humanRequest && !resolutions?.length)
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
				inputSchema: needsActionInput(wait.inputSchema) ? wait.inputSchema : waitActions[0]?.inputSchema,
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

	// A published relation identifies two presentations of one dependency.
	// Never infer this relationship from equal IDs in different namespaces.
	const hidden = new Set<string>();
	for (const relation of view.waitRelations ?? []) {
		const base = output.find(
			item =>
				item.owner === WorkflowSessionReviewOwner.Response &&
				item.target.executionID === relation.executionID &&
				item.target.workItemID === relation.workItemID &&
				item.waitID === relation.baseWaitID
		);
		const workflow = output.find(
			item =>
				item.owner === WorkflowSessionReviewOwner.Workflow &&
				item.executionID === relation.executionID &&
				item.workflowWait.workItemID === relation.workItemID &&
				item.waitID === relation.workflowWaitID
		);
		if (!base || !workflow) {
			continue;
		}
		const baseCanResolve =
			workflowReviewAllowedResolutions(base).length > 0 && !base.actions?.some(action => !action.available);
		const workflowCanResolve =
			workflowReviewAllowedResolutions(workflow).length > 0 && !workflow.actions?.some(action => !action.available);
		if (baseCanResolve || !workflowCanResolve) {
			if (needsActionInput(workflow.inputSchema)) {
				base.inputSchema = workflow.inputSchema;
			}
			hidden.add(workflow.key);
		} else {
			workflow.toolTarget = base.toolTarget;
			workflow.toolCallIDs = base.toolCallIDs;
			if (needsActionInput(base.inputSchema)) {
				workflow.inputSchema = base.inputSchema;
			}
			hidden.add(base.key);
		}
	}

	return output
		.filter(item => !hidden.has(item.key))
		.toSorted((left, right) => {
			const leftTime = Date.parse(left.createdAt);
			const rightTime = Date.parse(right.createdAt);
			return (Number.isFinite(leftTime) ? leftTime : 0) - (Number.isFinite(rightTime) ? rightTime : 0);
		});
}
