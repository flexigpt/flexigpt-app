import type { UIToolCall } from '@/appsdk/tools/ui_tool';
import type { WorkflowSessionReviewItem } from '@/chats/conversation/workflow_review_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { workflowToolApprovalKey } from '@/chats/workflowsession/manual_action_plan';
import { workflowManualWorkItemKey } from '@/chats/workflowsession/workflow_lifecycle';

export function composerAttentionKey(
	calls: readonly UIToolCall[],
	approvalKeys: ReadonlySet<string>,
	reviews: readonly WorkflowSessionReviewItem[],
	workItems: readonly WorkflowManualWorkItem[]
): string {
	const keys: string[] = [];

	for (const call of calls) {
		if (!call.responseTarget) {
			continue;
		}

		const key = workflowToolApprovalKey(call.responseTarget, call.id);
		const approval = approvalKeys.has(key);
		const actions = call.sessionActions;
		if (
			!approval &&
			!call.waitID &&
			!actions?.canExecute &&
			!actions?.canRetry &&
			!actions?.canSkip &&
			!actions?.canUseError
		) {
			continue;
		}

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
