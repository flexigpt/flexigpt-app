import { useMemo, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiGitBranch, FiRefreshCw } from 'react-icons/fi';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import type { WorkflowCatalogOption, WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { WorkflowOptionAvailability } from '@/spec/session/workflow_base';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
	actionTriggerMenuMetaClasses,
} from '@/components/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/components/composer_dropdown_selected_panel';
import { HoverTip } from '@/components/hover_tip';
import { SearchableMenuInput } from '@/components/searchmenu/searchable_menu';
import {
	focusFirstSearchableMenuItem,
	isSearchQueryActive,
	rankSearchableItems,
	useSearchableMenuState,
} from '@/components/searchmenu/searchable_menu_utils';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { workflowSessionDisplayName } from '@/chats/workflowsession/workflowsession_presentation';

interface WorkflowSelectorProps {
	draft: WorkflowSessionDraft;
	disabled?: boolean;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
}

function optionKey(option: WorkflowCatalogOption): string {
	return `${option.workflow.rootID}:${option.workflow.artifactID}`;
}

export function WorkflowSelector({ draft, disabled = false, onSelectWorkflow }: WorkflowSelectorProps) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const open = useStoreState(menu, 'open');
	const contentElement = useStoreState(menu, 'contentElement');
	const [query, setQuery] = useSearchableMenuState(open);
	const [selecting, setSelecting] = useState(false);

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
		(draft.loading ? 'Loading Workflow' : draft.selection ? 'Unavailable Workflow' : workflowSessionDisplayName());
	const firstAvailable = visibleOptions.find(option => option.availability === WorkflowOptionAvailability.Available);

	const entryInputSummary =
		draft.entry?.input?.available === true
			? draft.entry.input.required
				? 'Additional business input is required.'
				: 'Additional business input is optional.'
			: 'No additional business input.';
	const participantNames =
		draft.entry?.participants
			.map(participant => participant.displayName.trim() || 'Participant')
			.filter((value, index, values) => values.indexOf(value) === index) ?? [];
	const attachmentDestination = draft.entry?.attachmentDestinations.find(
		destination => destination.default
	)?.displayName;

	const chooseWorkflow = (selection: WorkflowSelectionRequest) => {
		if (disabled || selecting) {
			return;
		}

		void (async () => {
			setSelecting(true);
			try {
				const accepted = onSelectWorkflow ? await onSelectWorkflow(selection) : true;
				if (!accepted) {
					return;
				}

				draft.selectWorkflow(selection, {
					committed: draft.selectionIsPersisted && onSelectWorkflow !== undefined,
				});
				menu.hide();
			} finally {
				setSelecting(false);
			}
		})();
	};

	return (
		<div className="relative w-full">
			<HoverTip
				content="Workflow selection applies to the next execution. Existing executions keep their accepted Workflow."
				placement="top"
				wrapperElement="div"
				wrapperClassName="w-full"
			>
				<MenuButton
					store={menu}
					disabled={disabled || selecting}
					className={`${actionTriggerChipButtonClasses} w-full justify-center ${
						selected ? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15' : ''
					}`}
					aria-label={`Workflow: ${label}`}
					aria-busy={selecting || undefined}
				>
					<ActionTriggerChipContent
						icon={<FiGitBranch size={14} />}
						label={label}
						open={open}
						suffix={
							selecting ? (
								<span className="loading loading-spinner loading-xs" aria-hidden="true" />
							) : selected ? (
								<FiCheck size={14} className="shrink-0" />
							) : undefined
						}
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
						disabled={draft.loading || selecting}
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
						<span className="min-w-0 flex-1 truncate text-xs font-semibold">Workflow</span>
						<div className="flex shrink-0 items-center gap-2">
							<span className={actionTriggerMenuMetaClasses}>Required</span>
							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								disabled={draft.loading || selecting}
								onClick={() => {
									void draft.reloadOptions();
								}}
								title="Refresh Workflow choices"
							>
								<FiRefreshCw size={13} />
							</button>
						</div>
					</div>

					{draft.error ? (
						<div className="alert alert-warning rounded-xl text-xs">
							<FiAlertTriangle size={14} />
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
								disabled={!available || selecting || disabled}
								data-searchable-menu-item="true"
								className={`${actionTriggerMenuItemClasses} min-h-14 items-start`}
								onClick={() => {
									if (!available || selecting || disabled) {
										return;
									}
									chooseWorkflow({
										workflow: option.workflow,
									});
								}}
							>
								<FiGitBranch size={14} className="mt-0.5 shrink-0" />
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
								{option.isDefault ? <span className="badge badge-ghost badge-xs">Default</span> : null}
								{selectedOption ? <FiCheck size={14} className="text-secondary mt-0.5 shrink-0" /> : null}
							</MenuItem>
						);
					})}
				</ActionTriggerMenuBody>

				<ComposerDropdownSelectedPanel
					label="Selected Workflow"
					ariaLabel="Selected Workflow"
					isEmpty={!selected}
					help="A Workflow controls future submission admission. The current conversation and historical executions remain unchanged."
				>
					{draft.entry ? (
						<section className="border-base-content/10 bg-base-100 space-y-1 rounded-xl border p-2 text-xs">
							<div className="font-medium">Entry requirements</div>
							<div className="text-base-content/70">{entryInputSummary}</div>
							{participantNames.length > 0 ? (
								<div className="text-base-content/70 wrap-break-word">Participants: {participantNames.join(', ')}</div>
							) : null}
							{attachmentDestination ? (
								<div className="text-base-content/70">Default attachment destination: {attachmentDestination}</div>
							) : null}
						</section>
					) : null}

					<div className="bg-base-200 flex min-w-0 items-center gap-2 rounded-xl px-2 py-1">
						<FiGitBranch size={13} className="shrink-0" />
						<span className="min-w-0 flex-1 truncate text-xs font-medium">{label}</span>
					</div>
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>
		</div>
	);
}
