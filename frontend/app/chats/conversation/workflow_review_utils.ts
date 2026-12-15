import type { SessionSnapshot } from '@/appsdk/sessions/base';
import type { TurnWait } from '@/appsdk/sessions/base_tool';
import type { UnifiedSessionSnapshot, WorkflowWait } from '@/appsdk/sessions/workflow';
import type { WorkflowSessionReviewItem } from '@/chats/conversation/workflow_review_types';
import { SessionWaitKind, SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import { WorkflowActionOwner, WorkflowWaitKind, WorkflowWaitStatus } from '@/appsdk/sessions/workflow';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';

function hasExplicitReviewResolution(resolutions: readonly unknown[] | undefined): boolean {
	return (resolutions?.length ?? 0) > 0;
}

// Timer, event, channel, and child waits are runtime dependencies. They are
// not human review work unless the Workflow declares a resolution.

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

function actionsForWait(args: {
	workflow: UnifiedSessionSnapshot | undefined;
	waitID: string;
	turnID?: string;
	executionID?: string;
}) {
	const actions = [
		...(args.workflow?.presentation.actions ?? []),
		...(args.workflow?.presentation.executions.flatMap(execution => execution.actions) ?? []),
	];

	return actions.filter(
		action =>
			action.owner === WorkflowActionOwner.Wait &&
			action.waitID === args.waitID &&
			(args.turnID === undefined || action.turnID === args.turnID) &&
			(args.executionID === undefined || action.executionID === args.executionID)
	);
}

export function collectWorkflowSessionReviewItems(
	base: SessionSnapshot | undefined,
	workflow: UnifiedSessionSnapshot | undefined
): WorkflowSessionReviewItem[] {
	const output: WorkflowSessionReviewItem[] = [];
	const linkedWorkflowWaitIDs = new Set(
		workflow?.presentation.waitRelations.flatMap(relation => (relation.workflowWaitID ? [relation.workflowWaitID] : []))
	);
	const presentationForExecution = (executionID: string | undefined) =>
		executionID
			? workflow?.presentation.executions.find(presentation => presentation.executionID === executionID)
			: undefined;
	const workItemDisplayName = (executionID: string | undefined, workItemID: string | undefined) =>
		presentationForExecution(executionID)?.workItems.find(workItem => workItem.id === workItemID)?.displayName;
	const workflowDisplayName = (executionID: string | undefined) =>
		presentationForExecution(executionID)?.workflow?.workflowName;

	for (const turn of base?.turns ?? []) {
		for (const wait of turn.waits ?? []) {
			if (wait.status !== SessionWaitStatus.Pending && wait.status !== SessionWaitStatus.Resolving) {
				continue;
			}
			if (!hasExplicitReviewResolution(wait.allowedResolutions)) {
				continue;
			}
			const relation = workflow?.presentation.waitRelations.find(
				candidate => candidate.baseTurnID === turn.id && candidate.baseWaitID === wait.id
			);

			output.push({
				key: JSON.stringify([turn.sessionID, WorkflowSessionReviewOwner.Turn, turn.id, wait.id]),
				sessionID: turn.sessionID,
				owner: WorkflowSessionReviewOwner.Turn,
				title: titleForTurnWait(wait),
				summary: wait.summary,
				inputSchema: wait.inputSchema,
				createdAt: wait.createdAt,
				requestKind: wait.kind,
				workflowDisplayName: workflowDisplayName(relation?.executionID),
				participantDisplayName: workItemDisplayName(relation?.executionID, relation?.workItemID),
				turnID: turn.id,
				waitID: wait.id,
				actions: actionsForWait({
					workflow,
					waitID: wait.id,
					turnID: turn.id,
				}),
				baseWait: wait,
			});
		}
	}

	for (const execution of workflow?.workflow.executions ?? []) {
		for (const wait of execution.waits ?? []) {
			if (wait.status !== WorkflowWaitStatus.Pending && wait.status !== WorkflowWaitStatus.Resolving) {
				continue;
			}
			if (!hasExplicitReviewResolution(wait.request.allowedResolutions)) {
				continue;
			}
			if (linkedWorkflowWaitIDs.has(wait.id)) {
				continue;
			}
			const presentation = presentationForExecution(execution.id);

			output.push({
				key: JSON.stringify([execution.sessionID, WorkflowSessionReviewOwner.Workflow, execution.id, wait.id]),
				sessionID: execution.sessionID,
				owner: WorkflowSessionReviewOwner.Workflow,
				title: titleForWorkflowWait(wait),
				summary: wait.request.summary,
				inputSchema: wait.request.inputSchema,
				createdAt: wait.createdAt,
				requestKind: wait.request.kind,
				workflowDisplayName: presentation?.workflow?.workflowName,
				participantDisplayName: presentation?.workItems.find(item => item.id === wait.workItemID)?.displayName,
				assigneeUsers: wait.request.assignees?.users,
				assigneeRoles: wait.request.assignees?.roles,
				executionID: execution.id,
				waitID: wait.id,
				actions: actionsForWait({
					workflow,
					waitID: wait.id,
					executionID: execution.id,
				}),
				workflowWait: wait,
			});
		}
	}

	return output.toSorted((left, right) => occurrenceTime(left.createdAt) - occurrenceTime(right.createdAt));
}
