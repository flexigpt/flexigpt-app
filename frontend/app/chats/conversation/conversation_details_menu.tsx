import { MenuButton, MenuItem, useMenuStore } from '@ariakit/react';

import type { WorkflowExecutionPresentation } from '@/spec/session/workflow';

import {
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuItemClasses,
} from '@/components/action_trigger_chip';

import { humanizeWorkflowState } from '@/chats/workflowsession/workflowsession_presentation';

interface ConversationDetailsMenuProps {
	executions: WorkflowExecutionPresentation[];
	onInspectExecution: (executionID: string) => void;
	onOpenTriggers?: () => void;
}

export function ConversationDetailsMenu({
	executions,
	onInspectExecution,
	onOpenTriggers,
}: ConversationDetailsMenuProps) {
	const menu = useMenuStore({ placement: 'top-end', focusLoop: true });

	if (executions.length === 0 && !onOpenTriggers) {
		return null;
	}

	return (
		<div>
			<MenuButton store={menu} className="btn btn-ghost btn-sm rounded-xl">
				Details
			</MenuButton>
			<ActionTriggerMenu store={menu}>
				<ActionTriggerMenuHeader>
					<div className="text-xs font-semibold">Conversation details</div>
				</ActionTriggerMenuHeader>
				<ActionTriggerMenuBody className="space-y-1">
					{[...executions].toReversed().map(execution => (
						<MenuItem
							key={execution.executionID}
							store={menu}
							className={`${actionTriggerMenuItemClasses} items-start`}
							onClick={() => {
								menu.hide();
								onInspectExecution(execution.executionID);
							}}
						>
							<div className="min-w-0 flex-1">
								<div className="truncate text-xs font-medium">{execution.workflow?.workflowName || 'Workflow run'}</div>
								<div className="text-base-content/60 mt-1 text-xs">
									{humanizeWorkflowState(execution.outcome?.kind ?? execution.state)}
									{' · '}
									{new Date(execution.createdAt).toLocaleString()}
								</div>
							</div>
						</MenuItem>
					))}
					{onOpenTriggers ? (
						<MenuItem
							store={menu}
							className={actionTriggerMenuItemClasses}
							onClick={() => {
								menu.hide();
								onOpenTriggers();
							}}
						>
							Automatic starts
						</MenuItem>
					) : null}
				</ActionTriggerMenuBody>
			</ActionTriggerMenu>
		</div>
	);
}
