import type { UIToolCall } from '@/appsdk/uispec/ui_tool';
import type {
	WorkflowSessionReviewAction,
	WorkflowSessionReviewItem,
} from '@/chats/conversation/workflow_review_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { SessionWaitKind, SessionWaitResolution, SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import { WorkflowWaitKind, WorkflowWaitResolution, WorkflowWaitStatus } from '@/appsdk/sessions/workflow';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import { workflowManualWorkItemKey } from '@/chats/workflowsession/workflow_lifecycle';

interface ManualToolBatch {
	turnID: string;
	callIDs: string[];
}

interface ManualWorkflowBatch {
	executionID: string;
	workItemIDs: string[];
}

export interface ManualActionPlan {
	tabID: string;
	toolBatches: ManualToolBatch[];
	workflowBatches: ManualWorkflowBatch[];
	approvalItems: WorkflowSessionReviewItem[];
	actionCount: number;
}

export interface ManualApprovalItems {
	toolByCallID: ReadonlyMap<string, WorkflowSessionReviewItem>;
	workflowByWorkItemKey: ReadonlyMap<string, WorkflowSessionReviewItem>;
}

function isPendingApproval(item: WorkflowSessionReviewItem): boolean {
	if (item.owner === WorkflowSessionReviewOwner.Turn) {
		return item.requestKind === SessionWaitKind.Approval && item.baseWait.status === SessionWaitStatus.Pending;
	}

	return item.requestKind === WorkflowWaitKind.Approval && item.workflowWait.status === WorkflowWaitStatus.Pending;
}

function canApproveOnce(item: WorkflowSessionReviewItem): boolean {
	if (item.owner === WorkflowSessionReviewOwner.Turn) {
		return item.baseWait.allowedResolutions?.includes(SessionWaitResolution.ApproveOnce) ?? false;
	}

	return item.workflowWait.request.allowedResolutions?.includes(WorkflowWaitResolution.ApproveOnce) ?? false;
}

export function approvalResolutionWasAccepted(action: WorkflowSessionReviewAction): boolean {
	if (action.owner === WorkflowSessionReviewOwner.Turn) {
		return (
			action.resolution === SessionWaitResolution.ApproveOnce ||
			action.resolution === SessionWaitResolution.ApproveAlways
		);
	}

	return (
		action.resolution === WorkflowWaitResolution.ApproveOnce ||
		action.resolution === WorkflowWaitResolution.ApproveAlways
	);
}

export function approveOnceReviewAction(item: WorkflowSessionReviewItem): WorkflowSessionReviewAction {
	if (item.owner === WorkflowSessionReviewOwner.Turn) {
		return {
			owner: WorkflowSessionReviewOwner.Turn,
			item,
			resolution: SessionWaitResolution.ApproveOnce,
		};
	}

	return {
		owner: WorkflowSessionReviewOwner.Workflow,
		item,
		resolution: WorkflowWaitResolution.ApproveOnce,
	};
}

export function getManualApprovalItems(items: WorkflowSessionReviewItem[]): ManualApprovalItems {
	const toolByCallID = new Map<string, WorkflowSessionReviewItem>();
	const workflowByWorkItemKey = new Map<string, WorkflowSessionReviewItem>();

	for (const item of items) {
		if (!isPendingApproval(item)) {
			continue;
		}

		if (item.owner === WorkflowSessionReviewOwner.Turn) {
			const callID = item.baseWait.toolCallID;
			if (callID && !toolByCallID.has(callID)) {
				toolByCallID.set(callID, item);
			}
			continue;
		}

		const workItemID = item.workflowWait.workItemID;
		if (!workItemID) {
			continue;
		}

		const key = `${item.executionID}:${workItemID}`;
		if (!workflowByWorkItemKey.has(key)) {
			workflowByWorkItemKey.set(key, item);
		}
	}

	return {
		toolByCallID,
		workflowByWorkItemKey,
	};
}

/**
 * Fast-forward intentionally includes only currently pending manual Tool,
 * MCP Tool, and manual Workflow work. Authentication, configuration repair,
 * recovery, human input, and unrelated approval requests remain review work.
 */
export function createManualActionPlan(args: {
	tabID: string;
	calls: UIToolCall[];
	workItems: WorkflowManualWorkItem[];
	approvalItems: ManualApprovalItems;
}): ManualActionPlan | undefined {
	const callIDsByTurn = new Map<string, string[]>();
	const workItemIDsByExecution = new Map<string, string[]>();
	const approvalByKey = new Map<string, WorkflowSessionReviewItem>();

	for (const call of args.calls) {
		if (call.providerManaged || call.automatic || !call.sessionOwner) {
			continue;
		}

		const approval = args.approvalItems.toolByCallID.get(call.id);
		const executable = call.sessionActions?.canExecute === true;
		const approvalCanRun = approval !== undefined && canApproveOnce(approval);

		if (!executable && !approvalCanRun) {
			continue;
		}

		const current = callIDsByTurn.get(call.sessionOwner.turnID) ?? [];
		if (!current.includes(call.id)) {
			callIDsByTurn.set(call.sessionOwner.turnID, [...current, call.id]);
		}

		if (!executable && approval) {
			approvalByKey.set(approval.key, approval);
		}
	}

	for (const item of args.workItems) {
		const approval = args.approvalItems.workflowByWorkItemKey.get(workflowManualWorkItemKey(item));
		const executable = item.canExecute;
		const approvalCanRun = approval !== undefined && canApproveOnce(approval);

		if (!executable && !approvalCanRun) {
			continue;
		}

		const current = workItemIDsByExecution.get(item.executionID) ?? [];
		if (!current.includes(item.workItemID)) {
			workItemIDsByExecution.set(item.executionID, [...current, item.workItemID]);
		}

		if (!executable && approval) {
			approvalByKey.set(approval.key, approval);
		}
	}

	const toolBatches = [...callIDsByTurn.entries()].map(([turnID, callIDs]) => ({
		turnID,
		callIDs,
	}));
	const workflowBatches = [...workItemIDsByExecution.entries()].map(([executionID, workItemIDs]) => ({
		executionID,
		workItemIDs,
	}));
	const actionCount =
		toolBatches.reduce((count, batch) => count + batch.callIDs.length, 0) +
		workflowBatches.reduce((count, batch) => count + batch.workItemIDs.length, 0);

	if (actionCount === 0) {
		return undefined;
	}

	return {
		tabID: args.tabID,
		toolBatches,
		workflowBatches,
		approvalItems: [...approvalByKey.values()],
		actionCount,
	};
}
