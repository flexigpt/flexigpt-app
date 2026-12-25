import type { UIToolCall } from '@/appsdk/tools/ui_tool';
import type { WorkflowSessionReviewItem } from '@/chats/conversation/workflow_review_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { SessionToolCallState } from '@/appsdk/sessions/base_tool';
import { workflowToolApprovalKey } from '@/chats/workflowsession/manual_action_plan';
import { workflowManualWorkItemKey } from '@/chats/workflowsession/workflow_lifecycle';

const unsettledManualStates = new Set([
	SessionToolCallState.Proposed,
	SessionToolCallState.Pending,
	SessionToolCallState.Ready,
	SessionToolCallState.Waiting,
	SessionToolCallState.Blocked,
	SessionToolCallState.Failed,
	SessionToolCallState.Uncertain,
]);

export function composerCallNeedsAttention(call: UIToolCall, approvals: ReadonlySet<string>): boolean {
	if (!call.responseTarget || call.providerManaged || call.consumedByOperationID) {
		return false;
	}
	const a = call.sessionActions;
	return Boolean(
		approvals.has(workflowToolApprovalKey(call.responseTarget, call.id)) ||
		call.waitID ||
		a?.canExecute ||
		a?.canRetry ||
		a?.canSkip ||
		a?.canUseError ||
		(call.sessionState &&
			unsettledManualStates.has(call.sessionState) &&
			(!call.automatic ||
				call.sessionState === SessionToolCallState.Blocked ||
				call.sessionState === SessionToolCallState.Uncertain ||
				call.sessionState === SessionToolCallState.Failed))
	);
}

export function composerAttentionKey(
	calls: readonly UIToolCall[],
	approvalKeys: ReadonlySet<string>,
	reviews: readonly WorkflowSessionReviewItem[],
	workItems: readonly WorkflowManualWorkItem[],
	continuations: readonly string[] = []
): string {
	const keys = continuations.map(key => JSON.stringify(['continue', key]));

	for (const call of calls) {
		if (!call.responseTarget || !composerCallNeedsAttention(call, approvalKeys)) {
			continue;
		}

		const key = workflowToolApprovalKey(call.responseTarget, call.id);
		const approval = approvalKeys.has(key);
		const actions = call.sessionActions;

		keys.push(
			JSON.stringify([
				'tool',
				key,
				call.sessionState ?? call.status,
				call.waitID,
				approval,
				actions?.canExecute === true,
				actions?.canRetry === true,
				actions?.canSkip === true,
				actions?.canUseError === true,
			])
		);
	}

	for (const review of reviews) {
		keys.push(JSON.stringify(['review', review.key]));
	}
	for (const item of workItems) {
		if (item.canExecute || item.canRetry) {
			keys.push(JSON.stringify(['workflow', workflowManualWorkItemKey(item), item.canExecute, item.canRetry]));
		}
	}

	return keys.length > 0 ? JSON.stringify([...new Set(keys)].toSorted()) : '';
}

export class ComposerAttentionTracker {
	private readonly seen = new Map<string, string>();

	observe(tabID: string, key: string, ready: boolean): boolean {
		if (!tabID || !ready) {
			return false;
		}

		const previous = this.seen.get(tabID);
		this.seen.set(tabID, key);
		return key.length > 0 && previous !== key;
	}

	delete(tabID: string): void {
		this.seen.delete(tabID);
	}
}
