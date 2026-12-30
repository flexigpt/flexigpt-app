import type { ReactNode } from 'react';
import { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { LuPencil, LuPlus, LuX } from 'react-icons/lu';

import type { TabStore } from '@ariakit/react/tab';
import { Tab, TabList, useTabStore } from '@ariakit/react/tab';

import { BusyDot } from '@/appsdk/app/components/patterns/busy_dot';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

interface TabBarItem {
	tabId: string;
	title: string;

	isBusy?: boolean;

	/**
	 * Renaming is opt-in per tab and requires onRenameTab.
	 */
	renameEnabled?: boolean;

	/**
	 * Defaults to true when onCloseTab is supplied.
	 */
	closeEnabled?: boolean;

	/**
	 * Optional non-interactive content before the title.
	 */
	icon?: ReactNode;

	/**
	 * Optional application-owned status, such as an unsaved marker.
	 */
	status?: ReactNode;
}

interface TabBarLabels {
	list: string;
	newTab: string;
	close: string;
	rename: string;
	busy: string;
}

interface TabsBarProps {
	tabs: readonly TabBarItem[];
	selectedTabId: string;

	onSelectTab: (tabId: string) => void;
	onNewTab?: () => void;
	onCloseTab?: (tabId: string) => void;
	onRenameTab?: (tabId: string, title: string) => void;

	labels?: Partial<TabBarLabels>;

	newTabHint?: ReactNode;
	newTabDisabled?: boolean;

	busyIndicator?: ReactNode;

	/**
	 * Optional stable panel ID for aria-controls.
	 * TabsWorkspace supplies this automatically.
	 */
	panelId?: string;

	className?: string;
}

export interface TabsWorkspaceProps extends Omit<TabsBarProps, 'panelId'> {
	children: ReactNode;

	workspaceClassName?: string;
	panelClassName?: string;
}

const DEFAULT_LABELS: TabBarLabels = {
	list: 'Tabs',
	newTab: 'New tab',
	close: 'Close tab',
	rename: 'Rename tab',
	busy: 'Work in progress',
};

const TAB_SCROLL_PADDING = 12;

function tabDOMId(prefix: string, tabId: string): string {
	return `${prefix}-tab-${tabId}`;
}

function ensureTabVisible(tab: HTMLElement, viewport: HTMLElement): void {
	const viewportRect = viewport.getBoundingClientRect();
	const tabRect = tab.getBoundingClientRect();

	const leftEdge = viewportRect.left + TAB_SCROLL_PADDING;
	const rightEdge = viewportRect.right - TAB_SCROLL_PADDING;

	let nextScrollLeft = viewport.scrollLeft;

	if (tabRect.left < leftEdge) {
		nextScrollLeft -= leftEdge - tabRect.left;
	} else if (tabRect.right > rightEdge) {
		nextScrollLeft += tabRect.right - rightEdge;
	} else {
		return;
	}

	const maxScrollLeft = viewport.scrollWidth - viewport.clientWidth;

	viewport.scrollTo({
		left: Math.max(0, Math.min(maxScrollLeft, nextScrollLeft)),
		behavior: 'auto',
	});
}

interface RenameFieldProps {
	initialTitle: string;
	label: string;

	onFinish: (title: string | null, restoreFocus: boolean) => void;
}

function RenameField({ initialTitle, label, onFinish }: RenameFieldProps) {
	const inputRef = useRef<HTMLInputElement | null>(null);

	// Enter and Escape can also cause blur. Commit an edit only once.
	const finishedRef = useRef(false);

	useEffect(() => {
		const frame = window.requestAnimationFrame(() => {
			inputRef.current?.focus({ preventScroll: true });
		});

		return () => {
			window.cancelAnimationFrame(frame);
		};
	}, []);

	const finish = useCallback(
		(title: string | null, restoreFocus: boolean) => {
			if (finishedRef.current) {
				return;
			}

			finishedRef.current = true;
			onFinish(title, restoreFocus);
		},
		[onFinish]
	);

	return (
		<input
			ref={inputRef}
			type="text"
			aria-label={label}
			data-disable-app-shortcuts="true"
			data-local-shortcuts="true"
			defaultValue={initialTitle}
			onBlur={event => {
				finish(event.currentTarget.value, false);
			}}
			onKeyDown={event => {
				event.stopPropagation();

				if (event.nativeEvent.isComposing) {
					return;
				}

				if (event.key === 'Enter') {
					event.preventDefault();
					finish(event.currentTarget.value, true);
				} else if (event.key === 'Escape') {
					event.preventDefault();
					finish(null, true);
				}
			}}
			onClick={event => {
				event.stopPropagation();
			}}
			onMouseDown={event => {
				event.stopPropagation();
			}}
			className="input input-sm bg-base-100 absolute inset-0 z-10 size-full p-0"
		/>
	);
}

interface TabItemProps extends TabBarItem {
	store: TabStore;

	domId: string;
	panelId?: string;

	isActive: boolean;
	isEditing: boolean;

	closeLabel: string;
	renameLabel: string;
	busyLabel: string;

	busyIndicator?: ReactNode;

	onCloseTab?: (tabId: string) => void;
	onRenameTab?: (tabId: string, title: string) => void;

	onBeginRename: (tabId: string) => void;
	onEndRename: () => void;
}

const TabItem = memo(function TabItem({
	store,
	tabId,
	domId,
	panelId,
	title,
	isActive,
	isEditing,
	isBusy = false,
	renameEnabled = false,
	closeEnabled = true,
	icon,
	status,
	closeLabel,
	renameLabel,
	busyLabel,
	busyIndicator,
	onCloseTab,
	onRenameTab,
	onBeginRename,
	onEndRename,
}: TabItemProps) {
	const tabRef = useRef<HTMLButtonElement | null>(null);

	const canRename = isActive && renameEnabled && Boolean(onRenameTab);
	const editing = isEditing && canRename;

	const finishRename = useCallback(
		(raw: string | null, restoreFocus: boolean) => {
			onEndRename();

			const proposed = raw?.trim();

			if (proposed && proposed !== title) {
				onRenameTab?.(tabId, proposed);
			}

			if (restoreFocus) {
				window.requestAnimationFrame(() => {
					tabRef.current?.focus({ preventScroll: true });
				});
			}
		},
		[onEndRename, onRenameTab, tabId, title]
	);

	return (
		<div
			role="presentation"
			data-workspace-tab={tabId}
			className={[
				'relative flex w-44 shrink-0 items-center gap-2 p-1 transition-colors duration-30 select-none',
				isActive
					? 'border-base-content/20 text-base-content bg-base-200 z-20 h-9 rounded-t-xl border-x border-t'
					: 'border-base-content/10 bg-base-content/5 text-base-content/70 hover:border-base-content/20 hover:bg-base-content/10 hover:text-base-content/90 h-8 rounded-t-lg border-x border-t',
				isBusy ? 'cursor-progress' : 'cursor-pointer',
			].join(' ')}
		>
			<div className="relative h-full min-w-0 flex-1">
				<Tab
					ref={tabRef}
					store={store}
					id={domId}
					type="button"
					aria-label={title}
					aria-controls={isActive ? panelId : undefined}
					title={title}
					className={[
						'focus-visible:outline-primary flex size-full min-w-0 items-center gap-1 px-2 text-left text-sm',
						'focus-visible:z-30 focus-visible:outline focus-visible:outline-offset-2',
						isBusy ? 'cursor-progress' : 'cursor-pointer',
					].join(' ')}
					onKeyDown={event => {
						if (event.key === 'F2' && canRename && !editing) {
							event.preventDefault();
							event.stopPropagation();
							onBeginRename(tabId);
						}
					}}
				>
					{icon ? <span className="inline-flex shrink-0 items-center">{icon}</span> : null}

					<span className="min-w-0 flex-1 truncate">{title}</span>

					{status ? <span className="inline-flex shrink-0 items-center">{status}</span> : null}
				</Tab>

				{editing ? <RenameField initialTitle={title} label={renameLabel} onFinish={finishRename} /> : null}
			</div>

			<div className="flex shrink-0 items-center gap-1 pr-1">
				{isBusy ? (
					<HoverTip content={busyLabel} placement="bottom">
						<span className="inline-flex items-center" aria-label={busyLabel}>
							{busyIndicator ?? <span aria-hidden="true" className="loading loading-spinner loading-xs" />}
						</span>
					</HoverTip>
				) : null}

				{canRename && !editing ? (
					<HoverTip content={renameLabel} placement="bottom">
						<button
							type="button"
							className="btn btn-ghost btn-xs btn-circle p-0 opacity-70 hover:opacity-100"
							aria-label={renameLabel}
							onMouseDown={event => {
								event.stopPropagation();
							}}
							onClick={event => {
								event.stopPropagation();
								onBeginRename(tabId);
							}}
						>
							<LuPencil size={14} />
						</button>
					</HoverTip>
				) : null}

				{onCloseTab && closeEnabled ? (
					<HoverTip content={closeLabel} placement="bottom">
						<button
							type="button"
							className="btn btn-ghost btn-xs btn-circle shrink-0 p-0 opacity-80 hover:opacity-100"
							aria-label={closeLabel}
							onMouseDown={event => {
								event.stopPropagation();
							}}
							onClick={event => {
								event.stopPropagation();
								onCloseTab(tabId);
							}}
						>
							<LuX size={14} />
						</button>
					</HoverTip>
				) : null}
			</div>
		</div>
	);
});

/**
 * Controlled tab strip.
 *
 * Ariakit handles tab semantics and keyboard navigation. Selection is
 * forwarded to the workspace owner rather than maintained independently.
 */
const TabsBar = memo(function TabsBar({
	tabs,
	selectedTabId,
	onSelectTab,
	onNewTab,
	onCloseTab,
	onRenameTab,
	labels,
	newTabHint,
	newTabDisabled = false,
	busyIndicator = <BusyDot />,
	panelId,
	className = '',
}: TabsBarProps) {
	const generatedId = useId();
	const prefix = panelId ?? generatedId;
	const selectedDOMId = tabDOMId(prefix, selectedTabId);

	const viewportRef = useRef<HTMLDivElement | null>(null);

	const [editingTabId, setEditingTabId] = useState<string | null>(null);

	const endRename = useCallback(() => {
		setEditingTabId(null);
	}, []);

	const handleSelectedId = useCallback(
		(id: string | null | undefined) => {
			if (!id || id === selectedDOMId) {
				return;
			}

			const tab = tabs.find(candidate => tabDOMId(prefix, candidate.tabId) === id);

			if (tab) {
				onSelectTab(tab.tabId);
			}
		},
		[onSelectTab, prefix, selectedDOMId, tabs]
	);

	const store = useTabStore({
		selectedId: selectedDOMId,
		setSelectedId: handleSelectedId,
	});

	const editingAllowed = Boolean(
		editingTabId &&
		editingTabId === selectedTabId &&
		onRenameTab &&
		tabs.some(tab => tab.tabId === editingTabId && tab.renameEnabled)
	);

	// Discard an invalid edit so it cannot resume when the tab becomes active again.
	if (editingTabId !== null && !editingAllowed) {
		setEditingTabId(null);
	}

	// Structural changes can move a selected tab without changing its ID.
	// Streaming updates that only affect the tab's application state do not
	// need to re-run this effect.
	const tabOrder = JSON.stringify(tabs.map(tab => tab.tabId));

	useEffect(() => {
		const viewport = viewportRef.current;

		if (!viewport) {
			return;
		}

		let frame: number | undefined;

		const revealSelection = () => {
			if (frame !== undefined) {
				window.cancelAnimationFrame(frame);
			}

			frame = window.requestAnimationFrame(() => {
				frame = undefined;

				const tabButton = viewport.ownerDocument.querySelector(`#${selectedDOMId}`);

				if (!tabButton || !viewport.contains(tabButton)) {
					return;
				}

				const tabElement = tabButton.closest<HTMLElement>('[data-workspace-tab]');

				if (tabElement) {
					ensureTabVisible(tabElement, viewport);
				}
			});
		};

		revealSelection();

		const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(revealSelection);

		observer?.observe(viewport);

		return () => {
			observer?.disconnect();

			if (frame !== undefined) {
				window.cancelAnimationFrame(frame);
			}
		};
	}, [selectedDOMId, tabOrder]);

	const listLabel = labels?.list ?? DEFAULT_LABELS.list;
	const newLabel = labels?.newTab ?? DEFAULT_LABELS.newTab;
	const closeLabel = labels?.close ?? DEFAULT_LABELS.close;
	const renameLabel = labels?.rename ?? DEFAULT_LABELS.rename;
	const busyLabel = labels?.busy ?? DEFAULT_LABELS.busy;

	return (
		<div className={['relative flex h-10 w-full min-w-0 items-center gap-2 bg-inherit', className].join(' ')}>
			<span
				aria-hidden="true"
				className="bg-base-content/20 pointer-events-none absolute inset-x-0 bottom-0 z-10 h-px"
			/>

			<div
				className="app-scrollbar-thin flex min-w-0 flex-1 flex-nowrap items-center self-stretch overflow-hidden p-0"
				style={{ scrollbarGutter: 'stable' }}
			>
				<div
					ref={viewportRef}
					className="min-w-0 self-stretch overflow-x-auto overflow-y-hidden overscroll-contain px-1"
				>
					<TabList store={store} aria-label={listLabel} className="flex h-full w-max items-end gap-1 p-0">
						{tabs.map(tab => (
							<TabItem
								key={tab.tabId}
								{...tab}
								store={store}
								domId={tabDOMId(prefix, tab.tabId)}
								panelId={panelId}
								isActive={tab.tabId === selectedTabId}
								isEditing={editingAllowed && editingTabId === tab.tabId}
								closeLabel={closeLabel}
								renameLabel={renameLabel}
								busyLabel={busyLabel}
								busyIndicator={busyIndicator}
								onCloseTab={onCloseTab}
								onRenameTab={onRenameTab}
								onBeginRename={setEditingTabId}
								onEndRename={endRename}
							/>
						))}
					</TabList>
				</div>

				{onNewTab ? (
					<HoverTip content={newTabHint ?? newLabel} placement="left">
						<button
							type="button"
							className="btn btn-ghost btn-circle btn-xs mt-2 shrink-0 p-0 opacity-80 hover:opacity-100"
							onClick={onNewTab}
							disabled={newTabDisabled}
							aria-label={newLabel}
						>
							<LuPlus size={18} />
						</button>
					</HoverTip>
				) : null}
			</div>
		</div>
	);
});

/**
 * Standard full-height workspace.
 *
 * The content host is intentionally not keyed by selectedTabId.
 * The application controls panel mounting and retained state.
 */
export function TabsWorkspace({
	children,
	workspaceClassName = '',
	panelClassName = '',
	...barProps
}: TabsWorkspaceProps) {
	const panelId = useId();

	return (
		<div
			className={[
				'grid size-full min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden',
				workspaceClassName,
			].join(' ')}
		>
			<TabsBar {...barProps} panelId={panelId} />

			<div
				id={panelId}
				role="tabpanel"
				aria-labelledby={tabDOMId(panelId, barProps.selectedTabId)}
				className={[
					'grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden',
					panelClassName,
				].join(' ')}
			>
				{children}
			</div>
		</div>
	);
}
