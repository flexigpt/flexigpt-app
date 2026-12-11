import { FiPlay, FiRefreshCw, FiTool } from 'react-icons/fi';

import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import { WorkflowManualWorkItemScope } from '@/chats/workflowsession/workflowsession_lifecycle';

interface WorkflowWorkItemChipsProps {
	items: WorkflowManualWorkItem[];
	onExecute: (item: WorkflowManualWorkItem) => void;
	onRetry: (item: WorkflowManualWorkItem) => void;
}

export function WorkflowWorkItemChips({ items, onExecute, onRetry }: WorkflowWorkItemChipsProps) {
	if (items.length === 0) {
		return null;
	}

	return (
		<>
			{items.map(item => {
				const scopeLabel =
					item.scope === WorkflowManualWorkItemScope.Foreground ? 'Current execution' : 'Background execution';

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
						{item.canExecute || item.executeDisabledReason ? (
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
						{item.canRetry || item.retryDisabledReason ? (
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
