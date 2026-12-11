import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useMemo } from 'react';
import { FiCheck } from 'react-icons/fi';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import type { ArtifactRef } from '@/spec/artifact';
import type { UIModelOption } from '@/spec/session/ui_model';
import { UIModelSelectionSource } from '@/spec/session/ui_model';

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
import { GroupedMenuSection } from '@/components/grouped_menu_sections';
import { HoverTip } from '@/components/hover_tip';
import { searchableMenuEmptyStateClasses, SearchableMenuInput } from '@/components/searchmenu/searchable_menu';
import {
	focusFirstSearchableMenuItem,
	isSearchQueryActive,
	rankSearchableItems,
	useSearchableMenuState,
} from '@/components/searchmenu/searchable_menu_utils';

interface ProviderModelGroup {
	providerName: string;
	providerDisplayName: string;
	options: UIModelOption[];
}

const modelKey = (model: UIModelOption) => {
	if (model.model) {
		return `${model.model.rootID}::${model.model.artifactID}`;
	}
	return `${model.providerName}::${model.logicalName}`;
};

const modelDropdownCollator = new Intl.Collator(undefined, {
	numeric: true,
	sensitivity: 'base',
});

const compareProviderGroups = (a: ProviderModelGroup, b: ProviderModelGroup) =>
	modelDropdownCollator.compare(a.providerDisplayName, b.providerDisplayName) ||
	modelDropdownCollator.compare(a.providerName, b.providerName);

const compareModelOptions = (a: UIModelOption, b: UIModelOption) =>
	modelDropdownCollator.compare(a.modelDisplayName, b.modelDisplayName) ||
	modelDropdownCollator.compare(a.name, b.name) ||
	modelDropdownCollator.compare(a.logicalName, b.logicalName);

const groupModelOptionsByProvider = (options: UIModelOption[]): ProviderModelGroup[] => {
	const groupsByProvider = new Map<string, ProviderModelGroup>();

	for (const option of options) {
		const group = groupsByProvider.get(option.providerName);
		if (group) {
			group.options.push(option);
			continue;
		}

		groupsByProvider.set(option.providerName, {
			providerName: option.providerName,
			providerDisplayName: option.providerDisplayName || option.providerName,
			options: [option],
		});
	}

	const providerGroups = [...groupsByProvider.values()];

	for (const group of providerGroups) {
		group.options = group.options.toSorted(compareModelOptions);
	}

	return providerGroups.toSorted(compareProviderGroups);
};

interface ModelDropdownProps {
	selectedModel: UIModelOption;
	setSelectedModel: Dispatch<SetStateAction<UIModelOption>>;
	allOptions: UIModelOption[];
	modelSelectionSource: UIModelSelectionSource;
	agentModelRef?: ArtifactRef;
	onUseAgentModel?: () => void;
	onUseApplicationModel: () => void;
}

export function ModelDropdown({
	selectedModel,
	setSelectedModel,
	allOptions,
	modelSelectionSource,
	agentModelRef,
	onUseAgentModel,
	onUseApplicationModel,
}: ModelDropdownProps) {
	const currentKey = modelKey(selectedModel);
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const providerGroups = useMemo(() => groupModelOptionsByProvider(allOptions), [allOptions]);
	const agentOwnsModel = modelSelectionSource === UIModelSelectionSource.Agent;
	const isAgentOwnedModel = (model: UIModelOption) =>
		agentOwnsModel &&
		agentModelRef?.rootID === model.model?.rootID &&
		agentModelRef?.artifactID === model.model?.artifactID;
	const agentPreviewMatchesSelected = isAgentOwnedModel(selectedModel);
	const agentModelMissingFromCatalog =
		agentOwnsModel &&
		!!agentModelRef &&
		!allOptions.some(
			option => option.model?.rootID === agentModelRef.rootID && option.model?.artifactID === agentModelRef.artifactID
		);
	const triggerLabel =
		agentOwnsModel && !agentPreviewMatchesSelected && agentModelRef ? 'Agent model' : selectedModel.modelDisplayName;

	const open = useStoreState(menu, 'open');
	const menuContentElement = useStoreState(menu, 'contentElement');
	const [searchQuery, setSearchQuery] = useSearchableMenuState(open);
	const isCurrent = useCallback((m: UIModelOption) => modelKey(m) === currentKey, [currentKey]);

	const displayedProviderGroups = useMemo(() => {
		if (!isSearchQueryActive(searchQuery)) {
			return providerGroups;
		}

		const rankedModels = rankSearchableItems(allOptions, {
			query: searchQuery,
			getKey: modelKey,
			getFields: model => [
				{ value: model.modelDisplayName, weight: 5 },
				{ value: model.name, weight: 4 },
				{ value: model.logicalName, weight: 3 },
				{ value: model.providerDisplayName, weight: 2 },
				{ value: model.providerName, weight: 2 },
			],
			fallbackCompare: compareModelOptions,
		});
		const rankByKey = new Map(rankedModels.map((model, index) => [modelKey(model), index] as const));

		return providerGroups
			.map(group => ({
				...group,
				options: group.options
					.filter(model => rankByKey.has(modelKey(model)))
					.toSorted((a, b) => (rankByKey.get(modelKey(a)) ?? 0) - (rankByKey.get(modelKey(b)) ?? 0)),
			}))
			.filter(group => group.options.length > 0);
	}, [allOptions, providerGroups, searchQuery]);

	const selectableProviderGroups = useMemo(
		() =>
			displayedProviderGroups
				.map(group => ({
					...group,
					options: group.options.filter(model => !isCurrent(model)),
				}))
				.filter(group => group.options.length > 0),
		[displayedProviderGroups, isCurrent]
	);

	const displayedModelCount = selectableProviderGroups.reduce((sum, group) => sum + group.options.length, 0);
	const firstVisibleModel = selectableProviderGroups[0]?.options[0] ?? null;
	const modelHeaderMeta = isSearchQueryActive(searchQuery)
		? `${displayedModelCount} match${displayedModelCount === 1 ? '' : 'es'}`
		: `${allOptions.length} available`;

	const selectModel = (model: UIModelOption) => {
		setSelectedModel(model);
		menu.hide();
	};

	return (
		<div className="flex w-full justify-center">
			<div className="relative w-full">
				<HoverTip
					content={agentOwnsModel ? 'Choose a session Model override' : 'Choose a model'}
					placement="top"
					wrapperElement="div"
					wrapperClassName="w-full"
				>
					<MenuButton
						store={menu}
						className={`${actionTriggerChipButtonClasses} w-full flex-1 justify-center ${
							open
								? 'border-base-300 bg-base-300/60'
								: agentOwnsModel
									? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15'
									: ''
						}`}
					>
						<ActionTriggerChipContent
							label={triggerLabel}
							open={open}
							suffix={selectedModel.model ? <FiCheck size={14} className="shrink-0" /> : undefined}
							labelClassName="min-w-0 truncate text-center text-xs font-normal"
							className="w-full justify-center"
						/>
					</MenuButton>
				</HoverTip>

				<ActionTriggerMenu store={menu}>
					<ActionTriggerMenuHeader>
						<SearchableMenuInput
							open={open}
							query={searchQuery}
							onQueryChange={setSearchQuery}
							placeholder="Search models…"
							onFocusFirstItem={() => {
								focusFirstSearchableMenuItem(menuContentElement);
							}}
							onEnterFirstResult={() => {
								if (firstVisibleModel) {
									selectModel(firstVisibleModel);
								}
							}}
							onEscape={() => {
								menu.hide();
							}}
						/>

						<div className={actionTriggerMenuHeaderRowClasses}>
							<div className="min-w-0 flex-1 truncate text-xs font-semibold">Models</div>
							<span className={actionTriggerMenuMetaClasses}>{modelHeaderMeta}</span>
						</div>
					</ActionTriggerMenuHeader>

					<ActionTriggerMenuBody>
						{selectableProviderGroups.length === 0 ? (
							<div className={searchableMenuEmptyStateClasses}>No other models match your search.</div>
						) : null}

						{selectableProviderGroups.map((group, groupIndex) => (
							<GroupedMenuSection
								key={group.providerName}
								title={group.providerDisplayName}
								ariaLabel={`${group.providerDisplayName} models`}
								separatorBefore={groupIndex > 0}
							>
								{group.options.map(model => (
									<MenuItem
										key={modelKey(model)}
										data-searchable-menu-item="true"
										className={`${actionTriggerMenuItemClasses} justify-between`}
										onClick={() => {
											selectModel(model);
										}}
									>
										<span className="min-w-0 truncate">{model.modelDisplayName}</span>
										{isCurrent(model) && isAgentOwnedModel(model) ? (
											<span className="badge badge-secondary badge-xs ml-auto">Agent</span>
										) : null}
										{isCurrent(model) ? <FiCheck className="ml-2 shrink-0" /> : null}
									</MenuItem>
								))}
							</GroupedMenuSection>
						))}
					</ActionTriggerMenuBody>

					<ComposerDropdownSelectedPanel
						label="Current model"
						ariaLabel="Current model"
						// Do NOT show anything for standalone session things. It is understood that normally model is for session.
						// Only agent overrides need proper mention and help.
						help={
							agentOwnsModel
								? 'This model is inherited from the selected Agent.'
								: agentModelRef
									? 'Choosing a model above creates a Session model override.'
									: ''
						}
						summary={
							<span>
								{agentOwnsModel
									? 'Agent source'
									: modelSelectionSource === UIModelSelectionSource.Application
										? 'Application default'
										: 'Explicit shared override'}
							</span>
						}
						actions={
							<>
								{!agentOwnsModel && agentModelRef && onUseAgentModel ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											onUseAgentModel();
											menu.hide();
										}}
									>
										Use Agent model
									</button>
								) : null}
								{modelSelectionSource !== UIModelSelectionSource.Application ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											onUseApplicationModel();
											menu.hide();
										}}
									>
										Use application default
									</button>
								) : null}
							</>
						}
					>
						{agentModelMissingFromCatalog ? (
							<div className="alert alert-warning rounded-xl p-2 text-xs">
								The Agent-selected Model is not in the runnable catalog. Its selection is retained. Choose an explicit
								Model override or restore the application default.
							</div>
						) : null}
						<div className="bg-base-200 flex min-w-0 items-center gap-2 rounded-xl px-2 py-1">
							<span className="min-w-0 flex-1 truncate text-xs font-medium">{selectedModel.modelDisplayName}</span>
						</div>
					</ComposerDropdownSelectedPanel>
				</ActionTriggerMenu>
			</div>
		</div>
	);
}
