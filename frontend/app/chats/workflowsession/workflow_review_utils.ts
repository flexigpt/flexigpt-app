import type { SessionSnapshot } from '@/spec/session_base';
import type { TurnWait } from '@/spec/session_base_tool';
import type { UnifiedSessionSnapshot, WorkflowWait } from '@/spec/session_workflow';
import { SessionWaitKind, SessionWaitStatus } from '@/spec/session_base_tool';
import { WorkflowWaitKind, WorkflowWaitStatus } from '@/spec/session_workflow';

import type { WorkflowSessionReviewItem } from '@/chats/workflowsession/workflow_review_types';
import { WorkflowSessionReviewOwner } from '@/chats/workflowsession/workflow_review_types';

function titleForTurnWait(wait: TurnWait): string {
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
		case SessionWaitKind.ContinuationReview:
			return 'Continuation review';
		default:
			return 'Response request';
	}
}

function titleForWorkflowWait(wait: WorkflowWait): string {
	switch (wait.request.kind) {
		case WorkflowWaitKind.Human:
			return 'Workflow response';
		case WorkflowWaitKind.Manual:
			return 'Manual Workflow step';
		case WorkflowWaitKind.Approval:
			return 'Workflow approval';
		case WorkflowWaitKind.Recovery:
			return 'Workflow recovery review';
		case WorkflowWaitKind.Timer:
			return 'Workflow timer';
		case WorkflowWaitKind.Event:
			return 'Workflow event wait';
		case WorkflowWaitKind.Channel:
			return 'Workflow channel wait';
		case WorkflowWaitKind.Child:
			return 'Child execution wait';
		default:
			return 'Workflow request';
	}
}

function occurrenceTime(value: string): number {
	const time = Date.parse(value);
	return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

export function collectWorkflowSessionReviewItems(
	base: SessionSnapshot | undefined,
	workflow: UnifiedSessionSnapshot | undefined
): WorkflowSessionReviewItem[] {
	const output: WorkflowSessionReviewItem[] = [];

	for (const turn of base?.turns ?? []) {
		for (const wait of turn.waits ?? []) {
			if (wait.status !== SessionWaitStatus.Pending && wait.status !== SessionWaitStatus.Resolving) {
				continue;
			}
			output.push({
				key: JSON.stringify([turn.sessionID, WorkflowSessionReviewOwner.Turn, turn.id, wait.id]),
				sessionID: turn.sessionID,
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
			if (wait.status !== WorkflowWaitStatus.Pending && wait.status !== WorkflowWaitStatus.Resolving) {
				continue;
			}
			output.push({
				key: JSON.stringify([execution.sessionID, WorkflowSessionReviewOwner.Workflow, execution.id, wait.id]),
				sessionID: execution.sessionID,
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

	return output.toSorted((left, right) => occurrenceTime(left.createdAt) - occurrenceTime(right.createdAt));
}
