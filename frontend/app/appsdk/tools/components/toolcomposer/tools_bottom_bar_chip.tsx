import type { Dispatch, MouseEvent, ReactNode, RefObject, SetStateAction, SyntheticEvent } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { LuCheck, LuGlobe, LuPencil, LuRefreshCw, LuTriangleAlert, LuWrench, LuX } from 'react-icons/lu';

import type { MenuStore } from '@ariakit/react';
import { MenuButton, MenuItem, useStoreState } from '@ariakit/react';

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
import { SearchableMenuInput } from '@/appsdk/app/components/searchmenu/searchable_menu';
import {
	focusFirstSearchableMenuItem,
	isSearchQueryActive,
	rankSearchableItems,
	useSearchableMenuState,
} from '@/appsdk/app/components/searchmenu/searchable_menu_utils';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { UIToolCatalogEntry } from '@/appsdk/tools/spec/ui_tool';
import { ToolImplType, ToolStoreChoiceType } from '@/appsdk/tools/spec/tool';
import { toolIdentityKey } from '@/appsdk/tools/lib/tool_identity';
import { computeToolUserArgsStatus } from '@/appsdk/tools/lib/tool_user_args';
import type { ToolComposerCatalogState } from '@/appsdk/tools/components/toolcomposer/hooks/use_composer_tool_catalog';
import type { ToolComposerStateEntry } from '@/appsdk/tools/components/toolcomposer/lib/tool_composer_state';
import type { WebSearchChoiceTemplate } from '@/appsdk/tools/components/toolcomposer/lib/web_search';
import type { ToolComposerAttachedEntry } from '@/appsdk/tools/components/toolcomposer/toolcomposer_types';
import { dispatchOpenToolArgs } from '@/appsdk/tools/components/toolcomposer/hooks/use_open_tool_args';
import {
	getWebSearchConfiguration,
	webSearchIdentityKey,
	webSearchTemplateFromToolListItem,
} from '@/appsdk/tools/components/toolcomposer/lib/web_search';
import { ToolMenuRow } from '@/appsdk/tools/components/toolcomposer/tool_menu_row';

function toolArtifactKey(ref: ArtifactRef): string {
	return JSON.stringify([ref.rootID, ref.artifactID]);
}
interface ToolsBottomBarChipProps {
	store: MenuStore;
	buttonRef: RefObject<HTMLButtonElement | null>;
	shortcut?: string;
	attachedToolEntries: ToolComposerAttachedEntry[];
	composerToolsState: ToolComposerStateEntry[];
	setComposerToolsState: Dispatch<SetStateAction<ToolComposerStateEntry[]>>;
	onAttachTool: (item: UIToolCatalogEntry, autoExecute: boolean) => void;
	onSetAttachedToolAutoExecute: (key: string, autoExecute: boolean) => void;
	onRemoveAttachedTool: (entry: ToolComposerAttachedEntry) => void;
	onRemoveAllAttachedTools: (entries: ToolComposerAttachedEntry[]) => void;
	onEditAttachedToolOptions: (entry: ToolComposerAttachedEntry) => void;
	onOpenAttachedToolDetails?: (entry: ToolComposerAttachedEntry) => void;
	onOpenComposerToolDetails?: (entry: ToolComposerStateEntry) => void;
	webSearchTemplates: WebSearchChoiceTemplate[];
	setWebSearchTemplates: Dispatch<SetStateAction<WebSearchChoiceTemplate[]>>;
	toolCatalog: ToolComposerCatalogState;
	toolArgsEventTarget?: EventTarget | null;
	isInputLocked?: boolean;
	manageAction?: ReactNode;
}

interface ToolPluginGroup {
	key: string;
	name: string;
	available: UIToolCatalogEntry[];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function stop(event: SyntheticEvent | MouseEvent) {
	event.preventDefault();
	event.stopPropagation();
}

function itemKey(item: UIToolCatalogEntry): string {
	return toolIdentityKey(item.target);
}

function itemLabel(item: UIToolCatalogEntry): string {
	return `${item.pluginName}/${item.toolDefinition.name}@${item.toolDefinition.version}`;
}

function compareItems(left: UIToolCatalogEntry, right: UIToolCatalogEntry): number {
	return collator.compare(itemLabel(left), itemLabel(right)) || collator.compare(itemKey(left), itemKey(right));
}

function itemSearchFields(item: UIToolCatalogEntry) {
	return [
		{ value: item.toolDefinition.displayName, weight: 7 },
		{ value: item.toolDefinition.name, weight: 6 },
		{ value: item.toolDefinition.version, weight: 4 },
		{ value: item.pluginName, weight: 3 },
		{ value: item.toolDefinition.description, weight: 2 },
		{ value: item.toolDefinition.tags, weight: 1 },
	];
}

export function ToolsBottomBarChip({
	store,
	buttonRef,
	shortcut,
	attachedToolEntries,
	composerToolsState,
	setComposerToolsState,
	onAttachTool,
	onSetAttachedToolAutoExecute,
	onRemoveAttachedTool,
	onRemoveAllAttachedTools,
	onEditAttachedToolOptions,
	onOpenAttachedToolDetails,
	onOpenComposerToolDetails,
	webSearchTemplates,
	setWebSearchTemplates,
	toolCatalog,
	toolArgsEventTarget,
	isInputLocked = false,
	manageAction,
}: ToolsBottomBarChipProps) {
	const open = useStoreState(store, 'open');
	const contentElement = useStoreState(store, 'contentElement');
	const [query, setQuery] = useSearchableMenuState(open);
	const [autoOverrides, setAutoOverrides] = useState<Record<string, boolean>>({});

	const {
		data: toolData,
		error: catalogError,
		loading: isLoading,
		isRefreshing,
		hasResolved,
		refresh: reloadOrThrow,
		ready: catalogReady,
	} = toolCatalog;

	useEffect(() => {
		if (isInputLocked) {
			store.hide();
		}
	}, [isInputLocked, store]);

	const attached = useMemo(
		() => attachedToolEntries.filter(entry => entry.toolType !== ToolStoreChoiceType.WebSearch),
		[attachedToolEntries]
	);
	const attachedByKey = useMemo(
		() => new Map(attached.map(entry => [toolIdentityKey(entry.target), entry])),
		[attached]
	);

	const {
		eligible: eligibleWebSearch,
		active: activeWebSearch,
		item: activeWebSearchItem,
		status: webSearchStatus,
		blocked: webSearchBlocked,
	} = useMemo(
		() => getWebSearchConfiguration(webSearchTemplates, toolData, catalogReady),
		[webSearchTemplates, toolData, catalogReady]
	);

	const available = useMemo(
		() =>
			catalogReady
				? toolData.filter(item => {
						const implementation = item.toolDefinition.implementation;
						return (
							implementation.kind === ToolImplType.Go ||
							(implementation.kind === ToolImplType.SDK && implementation.sdkToolType !== ToolStoreChoiceType.WebSearch)
						);
					})
				: [],
		[toolData, catalogReady]
	);

	const visibleAvailable = useMemo(
		() =>
			isSearchQueryActive(query)
				? rankSearchableItems(available, {
						query,
						getKey: itemKey,
						getFields: itemSearchFields,
						fallbackCompare: compareItems,
					})
				: available.toSorted(compareItems),
		[available, query]
	);
	const visibleWebSearch = useMemo(
		() =>
			isSearchQueryActive(query)
				? rankSearchableItems(eligibleWebSearch, {
						query,
						getKey: itemKey,
						getFields: itemSearchFields,
						fallbackCompare: compareItems,
					})
				: eligibleWebSearch.toSorted((left, right) => {
						const activeKey = activeWebSearch ? webSearchIdentityKey(activeWebSearch) : undefined;
						const leftActive = itemKey(left) === activeKey;
						const rightActive = itemKey(right) === activeKey;
						return leftActive !== rightActive ? (leftActive ? -1 : 1) : compareItems(left, right);
					}),
		[eligibleWebSearch, activeWebSearch, query]
	);
	const configuredToolKeys = useMemo(
		() =>
			new Set([
				...attached.map(entry => toolIdentityKey(entry.target)),
				...composerToolsState
					.filter(entry => entry.enabled)
					.map(entry => toolIdentityKey(entry.toolStoreChoice.target)),
			]),
		[attached, composerToolsState]
	);
	const visibleAvailableToAdd = useMemo(
		() => visibleAvailable.filter(item => !configuredToolKeys.has(itemKey(item))),
		[configuredToolKeys, visibleAvailable]
	);
	const visibleWebSearchToAdd = useMemo(
		() => visibleWebSearch.filter(item => !activeWebSearch || itemKey(item) !== webSearchIdentityKey(activeWebSearch)),
		[activeWebSearch, visibleWebSearch]
	);

	const groups = useMemo(() => {
		const result = new Map<string, ToolPluginGroup>();
		const ensure = (key: string, name: string) => {
			let group = result.get(key);
			if (!group) {
				group = { key, name, available: [] };
				result.set(key, group);
			}
			return group;
		};

		for (const item of visibleAvailableToAdd) {
			ensure(toolArtifactKey(item.pluginRef), item.pluginName).available.push(item);
		}
		return [...result.values()].toSorted((left, right) => collator.compare(left.name, right.name));
	}, [visibleAvailableToAdd]);

	const missingCount =
		attached.filter(entry => {
			if (!entry.toolSnapshot) {
				return true;
			}
			const status = computeToolUserArgsStatus(entry.toolSnapshot.userArgSchema, entry.userArgSchemaInstance);
			return status.hasSchema && !status.isSatisfied;
		}).length +
		composerToolsState.filter(entry => {
			if (!entry.enabled) {
				return false;
			}
			if (!entry.toolDefinition || entry.toolLoadError) {
				return true;
			}
			const status =
				entry.argStatus ??
				computeToolUserArgsStatus(entry.toolDefinition.userArgSchema, entry.toolStoreChoice.userArgSchemaInstance);
			return status.hasSchema && !status.isSatisfied;
		}).length +
		(webSearchBlocked ? 1 : 0);

	const visibleComposerTools = composerToolsState.filter(entry => entry.enabled && !attachedByKey.has(entry.key));
	const configuredCount = attached.length + visibleComposerTools.length + webSearchTemplates.length;
	const hasToolSessionChanges = configuredCount > 0;
	const resultCount = visibleAvailableToAdd.length + visibleWebSearchToAdd.length;
	const toolsHeaderMeta = isSearchQueryActive(query)
		? `${resultCount} match${resultCount === 1 ? '' : 'es'}`
		: `${resultCount} available · ${configuredCount} added`;

	const autoExecuteFor = (item: UIToolCatalogEntry) => {
		if (item.toolDefinition.implementation.kind !== ToolImplType.Go) {
			return false;
		}
		const key = itemKey(item);
		return attachedByKey.get(key)?.autoExecute ?? autoOverrides[key] ?? item.toolDefinition.autoExecute;
	};

	const selectWebSearch = (item: UIToolCatalogEntry) => {
		setWebSearchTemplates(previous => {
			const template = webSearchTemplateFromToolListItem(item);
			const existing = previous.find(value => webSearchIdentityKey(value) === webSearchIdentityKey(template));
			return [{ ...template, userArgSchemaInstance: existing?.userArgSchemaInstance }];
		});
	};

	const updateConversation = (key: string, update: (entry: ToolComposerStateEntry) => ToolComposerStateEntry) => {
		setComposerToolsState(previous => previous.map(entry => (entry.key === key ? update(entry) : entry)));
	};

	const refresh = () => {
		void reloadOrThrow().catch((error: unknown) => {
			console.error('Failed to refresh the Tool catalog:', error);
		});
	};

	const renderAvailable = (item: UIToolCatalogEntry) => {
		const key = itemKey(item);
		const toggle = () => {
			onAttachTool(item, autoExecuteFor(item));
		};

		return (
			<ToolMenuRow
				key={key}
				store={store}
				disabled={isInputLocked}
				display={item.toolDefinition.displayName || item.toolDefinition.name}
				slug={item.toolDefinition.description?.trim() || 'Available tool'}
				supportsAutoExecute={item.toolDefinition.implementation.kind === ToolImplType.Go}
				autoExecute={autoExecuteFor(item)}
				onAutoExecuteChange={value => {
					setAutoOverrides(previous => ({ ...previous, [key]: value }));
				}}
				onRowClick={toggle}
				primaryAction={{
					kind: 'attach',
					onClick: toggle,
					disabled: isInputLocked,
				}}
			/>
		);
	};

	const renderAttached = (entry: ToolComposerAttachedEntry) => {
		const status = computeToolUserArgsStatus(entry.toolSnapshot?.userArgSchema, entry.userArgSchemaInstance);
		return (
			<ToolMenuRow
				key={entry.selectionID}
				store={store}
				disabled={isInputLocked}
				dataAttachmentChip="bottom-bar-attached-tool"
				dataSelectionId={entry.selectionID}
				display={entry.displayName || entry.target.name}
				slug={entry.description?.trim() || 'Available for this message'}
				sourceBadge="Message"
				isSelected
				supportsAutoExecute={entry.implementationKind === ToolImplType.Go}
				autoExecute={entry.autoExecute}
				onAutoExecuteChange={value => {
					onSetAttachedToolAutoExecute(toolIdentityKey(entry.target), value);
				}}
				argsStatus={status}
				onEditOptions={
					status.hasSchema
						? () => {
								onEditAttachedToolOptions(entry);
							}
						: undefined
				}
				onShowDetails={
					onOpenAttachedToolDetails
						? () => {
								onOpenAttachedToolDetails(entry);
							}
						: undefined
				}
				primaryAction={{
					kind: 'remove',
					onClick: () => {
						onRemoveAttachedTool(entry);
					},
					title: 'Remove per-message tool',
					disabled: isInputLocked,
				}}
			/>
		);
	};

	const renderComposerTool = (entry: ToolComposerStateEntry) => {
		const choice = entry.toolStoreChoice;
		const status =
			entry.argStatus ??
			(entry.toolDefinition
				? computeToolUserArgsStatus(entry.toolDefinition.userArgSchema, choice.userArgSchemaInstance)
				: undefined);

		return (
			<ToolMenuRow
				key={entry.key}
				store={store}
				disabled={isInputLocked}
				dataAttachmentChip="bottom-bar-conversation-tool"
				title={entry.toolLoadError || (!entry.toolDefinition ? 'Tool definition is being resolved.' : undefined)}
				display={choice.displayName || choice.target.name}
				slug={choice.description?.trim() || 'Available for this Composer'}
				sourceBadge="Composer"
				isSelected={entry.enabled}
				selectedTitle={entry.enabled ? 'Enabled for next request' : 'Disabled'}
				supportsAutoExecute={choice.implementationKind === ToolImplType.Go}
				autoExecute={choice.autoExecute}
				onAutoExecuteChange={value => {
					updateConversation(entry.key, previous => ({
						...previous,
						toolStoreChoice: { ...previous.toolStoreChoice, autoExecute: value },
					}));
				}}
				argsStatus={status}
				onEditOptions={
					status?.hasSchema
						? () => {
								dispatchOpenToolArgs({ kind: 'composer', key: entry.key }, toolArgsEventTarget);
							}
						: undefined
				}
				onShowDetails={
					onOpenComposerToolDetails
						? () => {
								onOpenComposerToolDetails(entry);
							}
						: undefined
				}
				onRowClick={() => {
					updateConversation(entry.key, previous => ({ ...previous, enabled: !previous.enabled }));
				}}
				primaryAction={{
					kind: 'remove',
					onClick: () => {
						setComposerToolsState(previous => previous.filter(value => value.key !== entry.key));
					},
					title: 'Remove conversation tool',
					disabled: isInputLocked,
				}}
			/>
		);
	};

	const renderWebSearch = (item: UIToolCatalogEntry) => {
		const selected = activeWebSearch && itemKey(item) === webSearchIdentityKey(activeWebSearch);
		const hasSchema = item.toolDefinition.userArgSchema !== undefined;

		return (
			<MenuItem
				key={itemKey(item)}
				store={store}
				hideOnClick={false}
				disabled={isInputLocked}
				data-searchable-menu-item="true"
				className="data-active-item:bg-base-200 mb-1 rounded-xl"
				onClick={() => {
					selectWebSearch(item);
				}}
			>
				<div className="flex items-center gap-2 px-2 py-1">
					<LuGlobe size={14} />
					<div className="min-w-0 flex-1">
						<div className="truncate text-xs font-medium">
							{item.toolDefinition.displayName || item.toolDefinition.name}
						</div>
						<div className="text-base-content/70 truncate text-xs">
							{item.toolDefinition.description?.trim() || 'Provider web search'}
						</div>
					</div>
					{selected ? <LuCheck size={14} className="text-primary" /> : null}
					{selected && webSearchStatus?.hasSchema ? (
						<span className={`badge badge-xs ${webSearchStatus.isSatisfied ? 'badge-success' : 'badge-warning'}`}>
							{webSearchStatus.isSatisfied ? 'Args: OK' : 'Args: Invalid'}
						</span>
					) : null}
					{selected && hasSchema ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs"
							title="Edit web search options"
							aria-label="Edit web search options"
							onClick={event => {
								stop(event);
								dispatchOpenToolArgs({ kind: 'webSearch' }, toolArgsEventTarget);
							}}
						>
							<LuPencil size={12} />
						</button>
					) : null}
					{selected ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs text-error"
							title="Disable web search"
							aria-label="Disable web search"
							onClick={event => {
								stop(event);
								setWebSearchTemplates([]);
							}}
						>
							<LuX size={12} />
						</button>
					) : null}
				</div>
			</MenuItem>
		);
	};

	const hoverContent = shortcut ? `Attach tools (${shortcut})` : 'Attach tools';

	const selectedToolsPanel = hasToolSessionChanges ? (
		<>
			{activeWebSearchItem ? renderWebSearch(activeWebSearchItem) : null}
			{activeWebSearch && !activeWebSearchItem ? (
				<div className="alert alert-warning rounded-xl p-2 text-xs">
					<div className="min-w-0 flex-1">
						<div>{activeWebSearch.displayName || activeWebSearch.target.name}</div>
						<div>This web-search selection is unavailable for the current provider.</div>
					</div>
					<button
						type="button"
						className="btn btn-ghost btn-xs text-error"
						disabled={isInputLocked}
						onClick={() => {
							setWebSearchTemplates([]);
						}}
					>
						Remove
					</button>
				</div>
			) : null}

			{attached.map(a => {
				return renderAttached(a);
			})}
			{visibleComposerTools.map(a => {
				return renderComposerTool(a);
			})}
		</>
	) : undefined;

	return (
		<div className="relative shrink-0" data-bottom-bar-tools>
			<HoverTip content={hoverContent} placement="top" wrapperElement="div" wrapperClassName="inline-flex max-w-full">
				<MenuButton
					ref={buttonRef}
					store={store}
					disabled={isInputLocked}
					className={`${actionTriggerChipButtonClasses} ${
						missingCount
							? 'border-warning/70 bg-warning/10 hover:bg-warning/15'
							: hasToolSessionChanges
								? 'border-primary/50 bg-primary/10'
								: 'border-transparent'
					} ${isInputLocked ? 'opacity-60' : ''}`}
					aria-label={shortcut ? `Attach tools (${shortcut})` : 'Attach tools'}
				>
					<ActionTriggerChipContent
						icon={<LuWrench size={14} />}
						label="Tools"
						suffix={
							missingCount ? (
								<span className="badge badge-warning badge-xs">Check</span>
							) : hasToolSessionChanges ? (
								<LuCheck size={14} aria-hidden="true" />
							) : undefined
						}
						open={open}
					/>
				</MenuButton>
			</HoverTip>

			<ActionTriggerMenu store={store} data-menu-kind="tools">
				{open ? (
					<>
						<ActionTriggerMenuHeader>
							<SearchableMenuInput
								open={open}
								query={query}
								onQueryChange={setQuery}
								placeholder="Search tools..."
								disabled={isLoading && !hasResolved}
								onFocusFirstItem={() => focusFirstSearchableMenuItem(contentElement)}
								onEnterFirstResult={() => {
									if (isInputLocked) {
										return;
									}
									if (visibleWebSearch[0]) {
										selectWebSearch(visibleWebSearch[0]);
										return;
									}
									const first = visibleAvailable.find(item => !attachedByKey.has(itemKey(item)));
									if (first) {
										onAttachTool(first, autoExecuteFor(first));
									}
								}}
								onEscape={() => {
									store.hide();
								}}
							/>

							<div className={actionTriggerMenuHeaderRowClasses}>
								<span className="min-w-0 flex-1 truncate text-xs font-semibold">Tools</span>
								<div className="flex shrink-0 items-center gap-2">
									<span className={actionTriggerMenuMetaClasses}>
										{isLoading || isRefreshing ? 'Loading…' : toolsHeaderMeta}
									</span>
									{manageAction}
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										disabled={isLoading || isRefreshing || isInputLocked}
										onClick={refresh}
									>
										<LuRefreshCw size={12} />
										Refresh
									</button>
								</div>
							</div>

							{catalogError ? (
								<div className="alert alert-warning rounded-xl p-2 text-xs">
									The Tool catalog could not be loaded. Refresh to retry.
								</div>
							) : null}
						</ActionTriggerMenuHeader>

						<ActionTriggerMenuBody className="space-y-2">
							<GroupedMenuSection title="Web search" ariaLabel="Web search tools">
								{visibleWebSearchToAdd.length > 0 ? (
									<>
										{!activeWebSearch ? (
											<button
												type="button"
												className="btn btn-ghost btn-xs"
												disabled={isInputLocked}
												onClick={() => {
													selectWebSearch(visibleWebSearchToAdd[0]);
												}}
											>
												Enable web search
											</button>
										) : null}
										{visibleWebSearchToAdd.map(v => {
											return renderWebSearch(v);
										})}
									</>
								) : (
									<div className={actionTriggerMenuItemClasses}>
										{activeWebSearch
											? 'No additional web-search tool is available for this provider.'
											: 'No matching web-search tool is available for this provider.'}
									</div>
								)}
							</GroupedMenuSection>

							<GroupedMenuSection title="Available tools" ariaLabel="Available tools" separatorBefore>
								{groups.length > 0 ? (
									groups.map((group, index) => (
										<GroupedMenuSection
											key={group.key}
											title={group.name}
											ariaLabel={`${group.name} tools`}
											separatorBefore={index > 0}
											meta={
												<span className="text-base-content/60 text-[11px]">{group.available.length} available</span>
											}
										>
											{group.available.map(renderAvailable)}
										</GroupedMenuSection>
									))
								) : (
									<div className={actionTriggerMenuItemClasses}>No matching tools are available.</div>
								)}
							</GroupedMenuSection>

							{missingCount ? (
								<div className="alert alert-warning mt-2 rounded-xl p-2 text-xs">
									<LuTriangleAlert size={14} />
									<span>Resolve unavailable tools and invalid tool options before sending.</span>
								</div>
							) : null}
						</ActionTriggerMenuBody>

						<ComposerDropdownSelectedPanel
							label="Added tools"
							ariaLabel="Added tools"
							isEmpty={!hasToolSessionChanges}
							emptyLabel="Choose a tool or enable web search above to add it to this message."
							help="Added Tools are available for the next request."
							summary={
								hasToolSessionChanges ? (
									<>
										{configuredCount > 0 ? <span>{configuredCount} added</span> : null}
										{missingCount > 0 ? <span className="text-warning">{missingCount} need attention</span> : null}
									</>
								) : undefined
							}
							actions={
								hasToolSessionChanges ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs text-error rounded-lg"
										disabled={isInputLocked}
										onClick={() => {
											onRemoveAllAttachedTools(attached);
											setComposerToolsState([]);
											setWebSearchTemplates([]);
											setAutoOverrides({});
										}}
									>
										Remove all Composer Tools
									</button>
								) : undefined
							}
						>
							{selectedToolsPanel}
						</ComposerDropdownSelectedPanel>
					</>
				) : null}
			</ActionTriggerMenu>
		</div>
	);
}
