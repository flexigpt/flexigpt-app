import { FiCheck, FiPlay, FiRefreshCw, FiTool } from 'react-icons/fi';

import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { workflowManualWorkItemKey, WorkflowManualWorkItemScope } from '@/chats/workflowsession/workflow_lifecycle';

interface WorkflowWorkItemChipsProps {
	items: WorkflowManualWorkItem[];
	onExecute: (item: WorkflowManualWorkItem) => void;
	onRetry: (item: WorkflowManualWorkItem) => void;
	approvalWorkItemKeys?: ReadonlySet<string>;
	onRequestApproval?: (item: WorkflowManualWorkItem) => void;
}

export function WorkflowWorkItemChips({
	items,
	onExecute,
	onRetry,
	approvalWorkItemKeys,
	onRequestApproval,
}: WorkflowWorkItemChipsProps) {
	if (items.length === 0) {
		return null;
	}

	return (
		<>
			{items.map(item => {
				const scopeLabel =
					item.scope === WorkflowManualWorkItemScope.Foreground ? 'Current execution' : 'Background execution';
				const requiresApproval = approvalWorkItemKeys?.has(workflowManualWorkItemKey(item)) ?? false;

				return (
					<div
						key={`${item.executionID}:${item.workItemID}`}
						className="bg-base-200 flex h-7 shrink-0 items-center gap-2 rounded-2xl px-2 text-xs"
						data-editor-workflow-work-item
					>
						<FiTool size={14} className="shrink-0" />
						<span className="max-w-64 truncate">
							{scopeLabel} · Workflow step · {item.label}
						</span>
						{requiresApproval && onRequestApproval ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs text-warning gap-1 rounded-lg px-1 shadow-none"
								onClick={() => {
									onRequestApproval(item);
								}}
								aria-label={`Approve once and run ${scopeLabel.toLocaleLowerCase()} Workflow step: ${item.label}`}
							>
								<FiCheck size={13} />
								Approve once & run
							</button>
						) : null}
						{!requiresApproval && (item.canExecute || item.executeDisabledReason) ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs gap-1 rounded-lg px-1 shadow-none"
								disabled={!item.canExecute}
								onClick={() => {
									onExecute(item);
								}}
								aria-label={`Execute ${scopeLabel.toLocaleLowerCase()} Workflow step: ${item.label}`}
								title={item.executeDisabledReason}
							>
								<FiPlay size={13} />
								Execute
							</button>
						) : null}
						{!requiresApproval && (item.canRetry || item.retryDisabledReason) ? (
							<button
								type="button"
								className="btn btn-ghost btn-xs gap-1 rounded-lg px-1 shadow-none"
								disabled={!item.canRetry}
								onClick={() => {
									onRetry(item);
								}}
								aria-label={`Retry ${scopeLabel.toLocaleLowerCase()} Workflow step: ${item.label}`}
								title={item.retryDisabledReason}
							>
								<FiRefreshCw size={13} />
								Retry
							</button>
						) : null}
					</div>
				);
			})}
		</>
	);
}
