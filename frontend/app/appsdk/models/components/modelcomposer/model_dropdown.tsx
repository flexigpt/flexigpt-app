import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuArrowRight, LuCheck, LuCircleAlert, LuRefreshCw } from 'react-icons/lu';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';
import { Link } from 'react-router';

import { modelAppAPI } from '@/appsdk/app/spec/appapi';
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
import { GroupedMenuSection } from '@/appsdk/app/components/patterns/grouped_menu_sections';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';
import {
	searchableMenuEmptyStateClasses,
	SearchableMenuInput,
} from '@/appsdk/app/components/searchmenu/searchable_menu';
import {
	focusFirstSearchableMenuItem,
	isSearchQueryActive,
	rankSearchableItems,
	useSearchableMenuState,
} from '@/appsdk/app/components/searchmenu/searchable_menu_utils';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { UIModelSelectionSource } from '@/appsdk/models/spec/ui_model';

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
	onUseApplicationModel: () => void;
	manageModelsHref?: string;
	triggerLabelPrefix?: string;
	manageModelsLabel?: string;
}

export function ModelDropdown({
	selectedModel,
	setSelectedModel,
	allOptions,
	modelSelectionSource,
	onUseApplicationModel,
	manageModelsHref,
	manageModelsLabel = 'Create/Manage',
	triggerLabelPrefix = 'Model',
}: ModelDropdownProps) {
	const currentKey = modelKey(selectedModel);
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const [refreshedOptions, setRefreshedOptions] = useState<UIModelOption[] | null>(null);
	const [isRefreshing, setIsRefreshing] = useState(false);
	const [refreshError, setRefreshError] = useState<string | null>(null);

	useEffect(() => {
		// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setRefreshedOptions(null);
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setRefreshError(null);
	}, [allOptions]);

	const effectiveOptions = refreshedOptions ?? allOptions;
	const providerGroups = useMemo(() => groupModelOptionsByProvider(effectiveOptions), [effectiveOptions]);
	const triggerLabel = selectedModel.modelDisplayName;

	const open = useStoreState(menu, 'open');
	const menuContentElement = useStoreState(menu, 'contentElement');
	const [searchQuery, setSearchQuery] = useSearchableMenuState(open);
	const isCurrent = useCallback((m: UIModelOption) => modelKey(m) === currentKey, [currentKey]);

	const displayedProviderGroups = useMemo(() => {
		if (!isSearchQueryActive(searchQuery)) {
			return providerGroups;
		}

		const rankedModels = rankSearchableItems(effectiveOptions, {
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
	}, [effectiveOptions, providerGroups, searchQuery]);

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
		: `${effectiveOptions.length} available`;
	const triggerTone = open
		? 'border-base-300 bg-base-300/60'
		: selectedModel.model
			? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15'
			: '';

	const selectModel = (model: UIModelOption) => {
		setSelectedModel(model);
		menu.hide();
	};

	const refreshModels = () => {
		if (isRefreshing) {
			return;
		}

		setIsRefreshing(true);
		setRefreshError(null);

		void modelAppAPI
			.refreshCatalog()
			.then(catalog => {
				setRefreshedOptions(catalog.options);
			})
			.catch((cause: unknown) => {
				setRefreshError(cause instanceof Error ? cause.message : 'Model catalog could not be refreshed.');
			})
			.finally(() => {
				setIsRefreshing(false);
			});
	};

	return (
		<div className="flex justify-center">
			<div className="relative">
				<HoverTip content="Choose a model" placement="top" wrapperElement="div">
					<MenuButton store={menu} className={`${actionTriggerChipButtonClasses} flex-1 justify-center ${triggerTone}`}>
						<ActionTriggerChipContent
							label={`${triggerLabelPrefix}: ${triggerLabel}`}
							open={open}
							suffix={selectedModel.model ? <LuCheck size={14} className="shrink-0" /> : undefined}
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
							<div className="flex shrink-0 items-center gap-2">
								<span className={actionTriggerMenuMetaClasses}>{isRefreshing ? 'Refreshing…' : modelHeaderMeta}</span>
								<div className="flex items-center gap-1">
									{manageModelsHref ? (
										<Link
											to={manageModelsHref}
											className="btn btn-ghost btn-xs rounded-lg"
											onClick={() => {
												menu.hide();
											}}
										>
											{manageModelsLabel}
											<LuArrowRight size={12} />
										</Link>
									) : null}
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										disabled={isRefreshing}
										onClick={refreshModels}
										title="Refresh model catalog"
									>
										<LuRefreshCw size={12} className={isRefreshing ? 'animate-spin' : undefined} />
										<span className="ml-1">Refresh</span>
									</button>
								</div>
							</div>
						</div>

						{refreshError ? (
							<div className="alert alert-warning rounded-xl text-xs">
								<LuCircleAlert size={14} />
								<span>{refreshError}</span>
							</div>
						) : null}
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
										{isCurrent(model) ? <LuCheck className="ml-2 shrink-0" /> : null}
									</MenuItem>
								))}
							</GroupedMenuSection>
						))}
					</ActionTriggerMenuBody>

					<ComposerDropdownSelectedPanel
						label="Current model"
						ariaLabel="Current model"
						summary={
							<span
								className={`badge badge-xs ${
									modelSelectionSource === UIModelSelectionSource.Application ? 'badge-ghost' : 'badge-secondary'
								}`}
							>
								{!selectedModel.model
									? 'No explicit Model selection'
									: modelSelectionSource === UIModelSelectionSource.Application
										? 'Application default'
										: 'Conversation choice'}
							</span>
						}
						actions={
							selectedModel.model && modelSelectionSource !== UIModelSelectionSource.Application ? (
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
							) : null
						}
					>
						<div className="bg-base-200 flex min-w-0 items-center gap-2 rounded-xl px-2 py-1">
							<span className="min-w-0 flex-1 truncate text-xs font-medium">{selectedModel.modelDisplayName}</span>
						</div>
					</ComposerDropdownSelectedPanel>
				</ActionTriggerMenu>
			</div>
		</div>
	);
}
