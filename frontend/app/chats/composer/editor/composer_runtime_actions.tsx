import type { UIToolCall } from '@/appsdk/tools/ui_tool';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { SessionToolActivityChips } from '@/chats/composer/editor/session_tool_activity_chips';
import { composerCallIsAwaitingAction, composerCallNeedsAttention } from '@/chats/conversation/composer_attention';
import { WorkflowWorkItemChips } from '@/chats/conversation/workflow_work_item_chips';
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
		call => composerCallNeedsAttention(call, approvalToolCallKeys) || composerCallIsAwaitingAction(call)
	);
	const manualItems = workItems.filter(
		item => approvalWorkflowWorkItemKeys.has(workflowManualWorkItemKey(item)) || item.canExecute || item.canRetry
	);

	if (manualCalls.length === 0 && manualItems.length === 0 && stagedAppContextUpdateCount === 0) {
		return null;
	}

	return (
		<section
			className="border-base-content/10 mt-1 border-t pt-1 text-xs"
			aria-label="Current tool and workflow actions"
		>
			<div className="app-scrollbar-thin flex min-w-max items-center gap-2 overflow-x-auto overscroll-contain p-1">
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
				<div className="flex items-center gap-2 px-2 pb-1">
					<span>App context ready ({stagedAppContextUpdateCount})</span>
					<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onDiscardStagedAppContext}>
						Discard app context
					</button>
				</div>
			) : null}
		</section>
	);
}
