import type { UIToolCall } from '@/spec/session/ui_tool';

import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import { SessionToolActivityChips } from '@/chats/composer/editor/session_tool_activity_chips';
import { WorkflowWorkItemChips } from '@/chats/workflowsession/workflow_work_item_chips';

interface ComposerRuntimeActionsProps {
	calls: UIToolCall[];
	workItems: WorkflowManualWorkItem[];
	showPendingToolControls: boolean;
	reviewItemCount: number;
	stagedAppContextUpdateCount: number;
	onRunCall: (call: UIToolCall) => void;
	onRetryCall: (call: UIToolCall) => void;
	onSkipCall: (call: UIToolCall) => void;
	onUseError: (call: UIToolCall) => void;
	onInspectCall: (call: UIToolCall) => void;
	onExecuteWorkItem: (item: WorkflowManualWorkItem) => void;
	onRetryWorkItem: (item: WorkflowManualWorkItem) => void;
	onExecutePendingTools: (continueTurn: boolean) => void;
	onOpenReview: () => void;
	onDiscardStagedAppContext: () => void;
}

export function ComposerRuntimeActions({
	calls,
	workItems,
	showPendingToolControls,
	reviewItemCount,
	stagedAppContextUpdateCount,
	onRunCall,
	onRetryCall,
	onSkipCall,
	onUseError,
	onInspectCall,
	onExecuteWorkItem,
	onRetryWorkItem,
	onExecutePendingTools,
	onOpenReview,
	onDiscardStagedAppContext,
}: ComposerRuntimeActionsProps) {
	const manualCalls = calls.filter(
		call =>
			call.sessionActions?.canExecute ||
			call.sessionActions?.canRetry ||
			call.sessionActions?.canSkip ||
			call.sessionActions?.canUseError
	);
	const manualItems = workItems.filter(item => item.canExecute || item.canRetry);

	if (
		manualCalls.length === 0 &&
		manualItems.length === 0 &&
		!showPendingToolControls &&
		reviewItemCount === 0 &&
		stagedAppContextUpdateCount === 0
	) {
		return null;
	}

	return (
		<section
			className="border-base-content/10 mx-2 my-1 space-y-2 rounded-xl border p-2 text-xs"
			aria-label="Actions for the current work"
		>
			<div className="flex flex-wrap items-center gap-2">
				{reviewItemCount > 0 ? (
					<button type="button" className="btn btn-info btn-xs rounded-lg" onClick={onOpenReview}>
						Review requests ({reviewItemCount})
					</button>
				) : null}
				{showPendingToolControls ? (
					<>
						<button
							type="button"
							className="btn btn-neutral btn-xs rounded-lg"
							onClick={() => {
								onExecutePendingTools(true);
							}}
						>
							Run tools and continue
						</button>
						<button
							type="button"
							className="btn btn-ghost btn-xs rounded-lg"
							onClick={() => {
								onExecutePendingTools(false);
							}}
						>
							Run tools only
						</button>
					</>
				) : null}
			</div>

			{manualCalls.length > 0 || manualItems.length > 0 ? (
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
					/>
					<WorkflowWorkItemChips items={manualItems} onExecute={onExecuteWorkItem} onRetry={onRetryWorkItem} />
				</div>
			) : null}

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
