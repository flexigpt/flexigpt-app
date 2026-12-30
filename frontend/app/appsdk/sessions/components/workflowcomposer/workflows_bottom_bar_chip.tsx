import { useMemo } from 'react';
import { LuCheck, LuGitBranch, LuRefreshCw, LuTriangleAlert } from 'react-icons/lu';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
	actionTriggerMenuMetaClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';
import { SearchableMenuInput } from '@/appsdk/app/components/searchmenu/searchable_menu';
import {
	focusFirstSearchableMenuItem,
	isSearchQueryActive,
	rankSearchableItems,
	useSearchableMenuState,
} from '@/appsdk/app/components/searchmenu/searchable_menu_utils';

import type { WorkflowCatalogOption, WorkflowSelectionRequest } from '@/appsdk/sessions/spec/workflow_base';
import { WorkflowOptionAvailability } from '@/appsdk/sessions/spec/workflow_base';
import type { WorkflowSessionDraft } from '@/appsdk/sessions/components/workflowcomposer/hooks/use_workflow_draft';

interface WorkflowSelectorProps {
	draft: WorkflowSessionDraft;
	disabled?: boolean;
}

function optionKey(option: WorkflowCatalogOption): string {
	return `${option.workflow.rootID}:${option.workflow.artifactID}`;
}

export function WorkflowSelector({ draft, disabled = false }: WorkflowSelectorProps) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const open = useStoreState(menu, 'open');
	const contentElement = useStoreState(menu, 'contentElement');
	const [query, setQuery] = useSearchableMenuState(open);

	const visibleOptions = useMemo(() => {
		if (!isSearchQueryActive(query)) {
			return draft.options;
		}

		return rankSearchableItems(draft.options, {
			query,
			getKey: optionKey,
			getFields: option => [
				{ value: option.displayName, weight: 6 },
				{ value: option.description, weight: 3 },
				{ value: option.availabilityReason, weight: 1 },
			],
			fallbackCompare: (left, right) => left.displayName.localeCompare(right.displayName),
		});
	}, [draft.options, query]);

	const selected = draft.selectedOption;
	const label =
		selected?.displayName ??
		(draft.loading ? 'Loading workflows' : draft.selection ? 'Selected workflow is unavailable' : 'Choose a workflow');
	const firstAvailable = visibleOptions.find(option => option.availability === WorkflowOptionAvailability.Available);

	const chooseWorkflow = (selection: WorkflowSelectionRequest) => {
		if (disabled) {
			return;
		}

		draft.selectWorkflow(selection);
		menu.hide();
	};

	return (
		<div className="relative">
			<HoverTip
				content="Workflow selection applies to the next execution. Existing executions keep their accepted Workflow."
				placement="top"
				wrapperElement="div"
			>
				<MenuButton
					store={menu}
					disabled={disabled}
					className={`${actionTriggerChipButtonClasses} w-full justify-center ${
						selected ? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15' : ''
					}`}
					aria-label={`Workflow: ${label}`}
				>
					<ActionTriggerChipContent
						icon={<LuGitBranch size={14} />}
						label={label}
						open={open}
						suffix={selected ? <LuCheck size={14} className="shrink-0" /> : undefined}
						className="w-full justify-center"
						labelClassName="min-w-0 truncate text-center text-xs font-normal"
					/>
				</MenuButton>
			</HoverTip>

			<ActionTriggerMenu store={menu}>
				<ActionTriggerMenuHeader>
					<SearchableMenuInput
						open={open}
						query={query}
						onQueryChange={setQuery}
						placeholder="Search Workflows…"
						disabled={draft.loading}
						onFocusFirstItem={() => {
							focusFirstSearchableMenuItem(contentElement);
						}}
						onEnterFirstResult={() => {
							if (firstAvailable) {
								chooseWorkflow({
									workflow: firstAvailable.workflow,
								});
							}
						}}
						onEscape={() => {
							menu.hide();
						}}
					/>

					<div className={actionTriggerMenuHeaderRowClasses}>
						<span className="min-w-0 flex-1 truncate text-xs font-semibold">Workflows</span>
						<div className="flex shrink-0 items-center gap-2">
							<span className={actionTriggerMenuMetaClasses}>Choose one</span>
							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								disabled={draft.loading}
								onClick={() => {
									void draft.reloadOptions();
								}}
								title="Refresh Workflow choices"
							>
								<LuRefreshCw size={12} className={draft.loading ? 'animate-spin' : undefined} />
								<span className="ml-1">Refresh</span>
							</button>
						</div>
					</div>

					{draft.error ? (
						<div className="alert alert-warning rounded-xl text-xs">
							<LuTriangleAlert size={14} />
							<span>{draft.error}</span>
						</div>
					) : null}
				</ActionTriggerMenuHeader>

				<ActionTriggerMenuBody className="space-y-1">
					{draft.loading && visibleOptions.length === 0 ? (
						<div className={`${actionTriggerMenuItemClasses} text-base-content/60 cursor-default`}>
							Loading Workflows…
						</div>
					) : null}

					{visibleOptions.map(option => {
						const available = option.availability === WorkflowOptionAvailability.Available;
						const selectedOption = selected && optionKey(selected) === optionKey(option);

						return (
							<MenuItem
								key={optionKey(option)}
								store={menu}
								hideOnClick={available}
								disabled={!available || disabled}
								data-searchable-menu-item="true"
								className={`${actionTriggerMenuItemClasses} min-h-14 items-start`}
								onClick={() => {
									if (!available || disabled) {
										return;
									}
									chooseWorkflow({
										workflow: option.workflow,
									});
								}}
							>
								<LuGitBranch size={14} className="mt-0.5 shrink-0" />
								<div className="min-w-0 flex-1">
									<div className="truncate text-xs font-medium">{option.displayName}</div>
									{option.description ? (
										<div className="text-base-content/70 mt-1 line-clamp-2 text-xs">{option.description}</div>
									) : null}
									{!available ? (
										<div className="text-warning mt-1 text-xs">
											{option.availabilityReason || 'This Workflow is unavailable.'}
										</div>
									) : null}
								</div>
								{option.isDefault ? <span className="badge badge-ghost badge-xs">Current default</span> : null}
								{selectedOption ? <LuCheck size={14} className="text-secondary mt-0.5 shrink-0" /> : null}
							</MenuItem>
						);
					})}
				</ActionTriggerMenuBody>

				<ComposerDropdownSelectedPanel
					label="Current workflow"
					ariaLabel="Current workflow"
					isEmpty={!selected}
					help="This workflow is used for the next run. Earlier results do not change."
				>
					<div className="bg-base-200 flex min-w-0 items-center gap-2 rounded-xl px-2 py-1">
						<LuGitBranch size={13} className="shrink-0" />
						<span className="min-w-0 flex-1 truncate text-xs font-medium">{label}</span>
					</div>
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>
		</div>
	);
}
