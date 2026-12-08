import { FiCheck, FiGitBranch } from 'react-icons/fi';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import type { WorkflowSessionSelection } from '@/spec/workflowsession';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
} from '@/components/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/components/composer_dropdown_selected_panel';
import { HoverTip } from '@/components/hover_tip';

import {
	workflowSessionDescription,
	workflowSessionDisplayName,
} from '@/chats/workflowsession/workflowsession_presentation';

interface WorkflowSelectorProps {
	selection?: WorkflowSessionSelection;
	disabled?: boolean;
}

/**
 * The selected Workflow is always visible. The generated bridge supplied to
 * this frontend does not yet expose Workflow discovery or entry descriptions,
 * so this component deliberately shows the effective Base fallback rather
 * than guessing an Artifact identifier.
 */
export function WorkflowSelector({ selection, disabled = false }: WorkflowSelectorProps) {
	const menu = useMenuStore({
		placement: 'top-start',
		focusLoop: true,
	});
	const open = useStoreState(menu, 'open');
	const hasExplicitSelection = selection !== undefined;
	const label = workflowSessionDisplayName(selection);
	const description = workflowSessionDescription(selection);

	return (
		<div className="relative w-full">
			<HoverTip
				content="Workflow is required. Base Workflow is used when no explicit workflow is selected."
				placement="top"
				wrapperElement="div"
				wrapperClassName="w-full"
			>
				<MenuButton
					store={menu}
					disabled={disabled}
					className={`${actionTriggerChipButtonClasses} w-full justify-center ${
						hasExplicitSelection
							? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15'
							: open
								? 'border-base-300 bg-base-300/60'
								: ''
					}`}
					aria-label={`Workflow: ${label}`}
				>
					<ActionTriggerChipContent
						icon={<FiGitBranch size={14} />}
						label={label}
						open={open}
						suffix={<FiCheck size={14} className="shrink-0" />}
						className="w-full justify-center"
						labelClassName="min-w-0 truncate text-center text-xs font-normal"
					/>
				</MenuButton>
			</HoverTip>

			<ActionTriggerMenu store={menu}>
				<ActionTriggerMenuHeader>
					<div className={actionTriggerMenuHeaderRowClasses}>
						<div className="min-w-0 flex-1 truncate text-xs font-semibold">Workflow</div>
						<span className="text-base-content/60 text-[11px]">Required</span>
					</div>
				</ActionTriggerMenuHeader>

				<ActionTriggerMenuBody>
					<MenuItem
						store={menu}
						disabled
						hideOnClick={false}
						className={`${actionTriggerMenuItemClasses} cursor-default justify-between opacity-100`}
					>
						<span>{label}</span>
						<FiCheck size={14} className="text-secondary" aria-label="Selected workflow" />
					</MenuItem>

					<div className="text-base-content/70 rounded-xl p-2 text-xs">
						{description
							? description
							: 'Workflow discovery is not exposed by this installed bridge yet. New conversations use Base Workflow, and existing conversations retain their accepted workflow selection.'}
					</div>
				</ActionTriggerMenuBody>

				<ComposerDropdownSelectedPanel
					label="Effective workflow"
					ariaLabel="Effective workflow"
					isEmpty={false}
					help="The workflow affects future submissions only. Existing executions keep their accepted workflow."
				>
					<div className="bg-base-200 flex min-w-0 items-center gap-2 rounded-xl px-2 py-1">
						<FiGitBranch size={13} className="shrink-0" />
						<span className="min-w-0 flex-1 truncate text-xs font-medium">{label}</span>
					</div>
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>
		</div>
	);
}
