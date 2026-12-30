import { LuInfo } from 'react-icons/lu';

import { MenuButton, MenuItem, useMenuStore } from '@ariakit/react';

import {
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuItemClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { WorkflowExecutionPresentation } from '@/appsdk/sessions/spec/workflow';
import { conversationUtilityActionButtonClasses } from '@/appsdk/sessions/components/runtime/workflow_runtime_controls';

import { humanizeWorkflowState } from '@/chats/workflowsession/session_labels';

interface ConversationDetailsMenuProps {
	executions: WorkflowExecutionPresentation[];
	onInspectExecution: (executionID: string) => void;
}

export function ConversationDetailsMenu({ executions, onInspectExecution }: ConversationDetailsMenuProps) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const hasActions = executions.length > 0;

	return (
		<>
			<HoverTip content="Conversation details and actions" placement="top">
				<MenuButton
					store={menu}
					className={conversationUtilityActionButtonClasses}
					disabled={!hasActions}
					aria-label="Conversation details and actions"
				>
					<LuInfo size={20} />
				</MenuButton>
			</HoverTip>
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
				</ActionTriggerMenuBody>
			</ActionTriggerMenu>
		</>
	);
}
