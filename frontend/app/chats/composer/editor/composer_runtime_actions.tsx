import type { UIToolCall } from '@/appsdk/tools/ui_tool';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { SessionToolActivityChips } from '@/chats/composer/editor/session_tool_activity_chips';
import { WorkflowWorkItemChips } from '@/chats/conversation/workflow_work_item_chips';
import { workflowToolApprovalKey } from '@/chats/workflowsession/manual_action_plan';
import { workflowManualWorkItemKey } from '@/chats/workflowsession/workflow_lifecycle';

interface ComposerRuntimeActionsProps {
	calls: UIToolCall[];
	workItems: WorkflowManualWorkItem[];
	stagedAppContextUpdateCount: number;
	onRunCall: (call: UIToolCall) => void;
	onRetryCall: (call: UIToolCall) => void;
	onSkipCall: (call: UIToolCall) => void;
	onUseError: (call: UIToolCall) => void;
	onInspectCall: (call: UIToolCall) => void;
	onExecuteWorkItem: (item: WorkflowManualWorkItem) => void;
	onRetryWorkItem: (item: WorkflowManualWorkItem) => void;
	onDiscardStagedAppContext: () => void;
	approvalToolCallKeys: ReadonlySet<string>;
	approvalWorkflowWorkItemKeys: ReadonlySet<string>;
	onRequestToolApproval: (call: UIToolCall) => void;
	onRequestWorkflowApproval: (item: WorkflowManualWorkItem) => void;
}

export function ComposerRuntimeActions({
	calls,
	workItems,
	stagedAppContextUpdateCount,
	onRunCall,
	onRetryCall,
	onSkipCall,
	onUseError,
	onInspectCall,
	onExecuteWorkItem,
	onRetryWorkItem,
	onDiscardStagedAppContext,
	approvalToolCallKeys,
	approvalWorkflowWorkItemKeys,
	onRequestToolApproval,
	onRequestWorkflowApproval,
}: ComposerRuntimeActionsProps) {
	const manualCalls = calls.filter(
		call =>
			(call.responseTarget !== undefined &&
				approvalToolCallKeys.has(workflowToolApprovalKey(call.responseTarget, call.id))) ||
			call.waitID ||
			call.sessionActions?.canExecute ||
			call.sessionActions?.canRetry ||
			call.sessionActions?.canSkip ||
			call.sessionActions?.canUseError
	);
	const manualItems = workItems.filter(
		item => approvalWorkflowWorkItemKeys.has(workflowManualWorkItemKey(item)) || item.canExecute || item.canRetry
	);

	if (manualCalls.length === 0 && manualItems.length === 0 && stagedAppContextUpdateCount === 0) {
		return null;
	}

	return (
		<section className="mx-2 my-1 space-y-2 p-1 text-xs" aria-label="Current tool and workflow actions">
			<div className="flex max-h-40 flex-wrap gap-2 overflow-auto">
				<SessionToolActivityChips
					runtimeCalls={manualCalls}
					runtimeOutputs={[]}
					draftOutputs={[]}
					onRunCall={onRunCall}
					onRetryCall={onRetryCall}
					onSkipCall={onSkipCall}
					onUseError={onUseError}
					onInspectCall={onInspectCall}
					onInspectOutput={() => {}}
					onRemoveDraftOutput={() => {}}
					approvalCallKeys={approvalToolCallKeys}
					onRequestApproval={onRequestToolApproval}
				/>
				<WorkflowWorkItemChips
					items={manualItems}
					onExecute={onExecuteWorkItem}
					onRetry={onRetryWorkItem}
					approvalWorkItemKeys={approvalWorkflowWorkItemKeys}
					onRequestApproval={onRequestWorkflowApproval}
				/>
			</div>
			{stagedAppContextUpdateCount > 0 ? (
				<details>
					<summary className="cursor-pointer">
						App context ready for the next response ({stagedAppContextUpdateCount})
					</summary>
					<button type="button" className="btn btn-ghost btn-xs mt-2 rounded-lg" onClick={onDiscardStagedAppContext}>
						Discard app context
					</button>
				</details>
			) : null}
		</section>
	);
}
