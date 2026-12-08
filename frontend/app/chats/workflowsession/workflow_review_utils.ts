import type { SessionSnapshot } from '@/spec/session';
import type { SessionWait } from '@/spec/session_base';
import type { WorkflowSessionSnapshot, WorkflowWait } from '@/spec/workflowsession';
import { SessionWaitKind, SessionWaitStatus } from '@/spec/session_base';
import { SessionV3WaitKind, SessionV3WaitStatus } from '@/spec/sessionv3';

import type { WorkflowSessionReviewItem } from '@/chats/workflowsession/workflow_review';

export enum WorkflowSessionReviewOwner {
	Turn = 'turn',
	Workflow = 'workflow',
}

function titleForTurnWait(wait: SessionWait): string {
	switch (wait.kind) {
		case SessionWaitKind.Approval:
			return 'Tool approval';
		case SessionWaitKind.ManualToolExecution:
			return 'Manual Tool execution';
		case SessionWaitKind.Authentication:
			return 'Authentication request';
		case SessionWaitKind.Configuration:
			return 'Configuration request';
		case SessionWaitKind.Recovery:
			return 'Recovery review';
		default:
			return 'Response request';
	}
}

function titleForWorkflowWait(wait: WorkflowWait): string {
	switch (wait.request.kind) {
		case SessionV3WaitKind.Human:
			return 'Workflow response';
		case SessionV3WaitKind.Manual:
			return 'Manual Workflow step';
		case SessionV3WaitKind.Approval:
			return 'Workflow approval';
		case SessionV3WaitKind.Recovery:
			return 'Workflow recovery review';
		case SessionV3WaitKind.Timer:
			return 'Workflow timer';
		case SessionV3WaitKind.Event:
			return 'Workflow event wait';
		case SessionV3WaitKind.Channel:
			return 'Workflow channel wait';
		default:
			return 'Workflow request';
	}
}

export function collectWorkflowSessionReviewItems(
	base: SessionSnapshot | undefined,
	workflow: WorkflowSessionSnapshot | undefined
): WorkflowSessionReviewItem[] {
	const output: WorkflowSessionReviewItem[] = [];

	for (const turn of base?.turns ?? []) {
		for (const wait of turn.waits ?? []) {
			if (wait.status !== SessionWaitStatus.Pending && wait.status !== SessionWaitStatus.Resolving) {
				continue;
			}
			output.push({
				key: `turn:${turn.id}:${wait.id}`,
				owner: WorkflowSessionReviewOwner.Turn,
				title: titleForTurnWait(wait),
				summary: wait.summary,
				inputSchema: wait.inputSchema,
				createdAt: wait.createdAt,
				turnID: turn.id,
				waitID: wait.id,
				baseWait: wait,
			});
		}
	}

	for (const execution of workflow?.workflow.executions ?? []) {
		for (const wait of execution.waits ?? []) {
			if (wait.status !== SessionV3WaitStatus.Pending && wait.status !== SessionV3WaitStatus.Resolving) {
				continue;
			}
			output.push({
				key: `workflow:${execution.id}:${wait.id}`,
				owner: WorkflowSessionReviewOwner.Workflow,
				title: titleForWorkflowWait(wait),
				summary: wait.request.summary,
				inputSchema: wait.request.inputSchema,
				createdAt: wait.createdAt,
				executionID: execution.id,
				waitID: wait.id,
				workflowWait: wait,
			});
		}
	}

	return output.toSorted((left, right) => {
		const leftTime = Date.parse(left.createdAt);
		const rightTime = Date.parse(right.createdAt);
		return leftTime - rightTime;
	});
}
