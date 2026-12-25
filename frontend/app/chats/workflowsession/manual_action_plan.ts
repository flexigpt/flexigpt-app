import type { WorkflowResponseTarget } from '@/appsdk/sessions/workflow';
import type { UIToolCall } from '@/appsdk/tools/ui_tool';
import type {
	WorkflowSessionReviewAction,
	WorkflowSessionReviewItem,
} from '@/chats/conversation/workflow_review_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { SessionWaitKind, SessionWaitResolution, SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import { uiSessionResponseKey, uiSessionToolCallKey } from '@/appsdk/sessions/ui_workflow';
import {
	WorkflowActionKind,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWaitStatus,
} from '@/appsdk/sessions/workflow';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import { workflowReviewAllowedResolutions } from '@/chats/conversation/workflow_review_utils';
import { workflowManualWorkItemKey } from '@/chats/workflowsession/workflow_lifecycle';

export interface ManualActionPlan {
	tabID: string;
	responseBatches: Array<{ target: WorkflowResponseTarget; callIDs: string[] }>;
	workflowBatches: Array<{ sessionID: string; executionID: string; workItemIDs: string[] }>;
	approvalItems: WorkflowSessionReviewItem[];
	actionCount: number;
}

export interface ManualApprovalItems {
	toolByCallKey: ReadonlyMap<string, WorkflowSessionReviewItem>;
	workflowByWorkItemKey: ReadonlyMap<string, WorkflowSessionReviewItem>;
}

export function workflowToolApprovalKey(target: WorkflowResponseTarget, callID: string): string {
	return uiSessionToolCallKey(target.sessionID, target.executionID, target.workItemID, callID);
}

function pendingApproval(item: WorkflowSessionReviewItem): boolean {
	return item.owner === WorkflowSessionReviewOwner.Response
		? item.requestKind === SessionWaitKind.Approval && item.baseWait.status === SessionWaitStatus.Pending
		: item.requestKind === WorkflowWaitKind.Approval && item.workflowWait.status === WorkflowWaitStatus.Pending;
}

function canApproveOnce(item: WorkflowSessionReviewItem): boolean {
	const descriptor = item.actions?.find(action => action.kind === WorkflowActionKind.ResolveWait);
	return (
		descriptor?.available !== false &&
		(item.inputSchema === undefined || item.inputSchema === false) &&
		workflowReviewAllowedResolutions(item).includes(SessionWaitResolution.ApproveOnce)
	);
}

export function approvalResolutionWasAccepted(action: WorkflowSessionReviewAction): boolean {
	return action.owner === WorkflowSessionReviewOwner.Response
		? action.resolution === SessionWaitResolution.ApproveOnce ||
				action.resolution === SessionWaitResolution.ApproveAlways
		: action.resolution === WorkflowWaitResolution.ApproveOnce ||
				action.resolution === WorkflowWaitResolution.ApproveAlways;
}

export function approveOnceReviewAction(item: WorkflowSessionReviewItem): WorkflowSessionReviewAction {
	return item.owner === WorkflowSessionReviewOwner.Response
		? {
				owner: WorkflowSessionReviewOwner.Response,
				item,
				resolution: SessionWaitResolution.ApproveOnce,
			}
		: {
				owner: WorkflowSessionReviewOwner.Workflow,
				item,
				resolution: WorkflowWaitResolution.ApproveOnce,
			};
}

export function getManualApprovalItems(items: WorkflowSessionReviewItem[]): ManualApprovalItems {
	const toolByCallKey = new Map<string, WorkflowSessionReviewItem>();
	const workflowByWorkItemKey = new Map<string, WorkflowSessionReviewItem>();

	for (const item of items) {
		if (!pendingApproval(item)) {
			continue;
		}
		const target = item.toolTarget ?? (item.owner === WorkflowSessionReviewOwner.Response ? item.target : undefined);
		const ids =
			item.toolCallIDs ??
			(item.owner === WorkflowSessionReviewOwner.Response && item.baseWait.toolCallID
				? [item.baseWait.toolCallID]
				: []);
		if (target) {
			for (const id of ids) {
				toolByCallKey.set(workflowToolApprovalKey(target, id), item);
			}
		} else if (item.owner === WorkflowSessionReviewOwner.Workflow) {
			workflowByWorkItemKey.set(workflowManualWorkItemKey({ ...item, workItemID: item.workflowWait.workItemID }), item);
		}
	}

	return { toolByCallKey, workflowByWorkItemKey };
}

export function createManualActionPlan(args: {
	tabID: string;
	calls: UIToolCall[];
	workItems: WorkflowManualWorkItem[];
	approvalItems: ManualApprovalItems;
	includeApprovals?: boolean;
}): ManualActionPlan | undefined {
	const responses = new Map<string, { target: WorkflowResponseTarget; callIDs: string[] }>();
	const workflows = new Map<string, { sessionID: string; workItemIDs: string[] }>();
	const approvals = new Map<string, WorkflowSessionReviewItem>();

	for (const call of args.calls) {
		const target = call.responseTarget;
		const approval = target
			? args.approvalItems.toolByCallKey.get(workflowToolApprovalKey(target, call.id))
			: undefined;
		if (
			!target ||
			call.providerManaged ||
			call.consumedByOperationID ||
			(call.automatic && !approval) ||
			(approval ? args.includeApprovals === false || !canApproveOnce(approval) : !call.sessionActions?.canExecute)
		) {
			continue;
		}

		const key = uiSessionResponseKey(target.sessionID, target.executionID, target.workItemID);
		const batch = responses.get(key) ?? { target, callIDs: [] };
		if (!batch.callIDs.includes(call.id)) {
			batch.callIDs.push(call.id);
		}
		responses.set(key, batch);
		if (approval) {
			approvals.set(approval.key, approval);
		}
	}

	for (const item of args.workItems) {
		const approval = args.approvalItems.workflowByWorkItemKey.get(workflowManualWorkItemKey(item));
		if (approval ? args.includeApprovals === false || !canApproveOnce(approval) : !item.canExecute) {
			continue;
		}
		const batch = workflows.get(item.executionID) ?? { sessionID: item.sessionID, workItemIDs: [] };
		if (!batch.workItemIDs.includes(item.workItemID)) {
			batch.workItemIDs.push(item.workItemID);
		}
		workflows.set(item.executionID, batch);
		if (approval) {
			approvals.set(approval.key, approval);
		}
	}

	const responseBatches = [...responses.values()];
	const workflowBatches = [...workflows].map(([executionID, batch]) => ({
		sessionID: batch.sessionID,
		executionID,
		workItemIDs: batch.workItemIDs,
	}));
	const actionCount =
		responseBatches.reduce((count, batch) => count + batch.callIDs.length, 0) +
		workflowBatches.reduce((count, batch) => count + batch.workItemIDs.length, 0);

	return actionCount > 0
		? {
				tabID: args.tabID,
				responseBatches,
				workflowBatches,
				approvalItems: [...approvals.values()],
				actionCount,
			}
		: undefined;
}
