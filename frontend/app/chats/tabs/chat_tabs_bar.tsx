import type { ReactNode, RefObject } from 'react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { FiEdit2, FiPlus, FiX } from 'react-icons/fi';

import type { TabStore } from '@ariakit/react/tab';
import { Tab, TabList } from '@ariakit/react/tab';

import { BusyDot } from '@/components/busy_dot';
import { DownloadButton } from '@/components/download_button';
import { HoverTip } from '@/components/hover_tip';

import { sanitizeConversationTitle } from '@/chats/tabs/tabs_model';
import { workflowSessionLabels } from '@/chats/workflowsession/workflowsession_presentation';

interface ChatTabBarItem {
	tabId: string;
	title: string;
	isBusy: boolean;
	isEmpty: boolean;
	renameEnabled: boolean;
}

interface ChatTabsBarProps {
	store: TabStore;
	selectedTabId: string;
	tabs: ChatTabBarItem[];
	maxTabs: number;
	onSelectTab: (tabId: string) => void;
	onNewTab: () => void;
	onCloseTab: (tabId: string) => void;
	onRenameTab: (tabId: string, newTitle: string) => void;
	getConversationForExport: () => Promise<string>;
}

interface ChatTabsBarContentProps extends ChatTabsBarProps {
	onTabElementCommit: (id: string, element: HTMLElement | null) => void;
	tabsViewportRef: RefObject<HTMLDivElement | null>;
}

const TAB_SCROLL_PADDING = 12;

function ensureTabVisible(tabEl: HTMLElement, viewportEl: HTMLElement) {
	const viewportRect = viewportEl.getBoundingClientRect();
	const tabRect = tabEl.getBoundingClientRect();

	const leftEdge = viewportRect.left + TAB_SCROLL_PADDING;
	const rightEdge = viewportRect.right - TAB_SCROLL_PADDING;

	let nextScrollLeft = viewportEl.scrollLeft;

	if (tabRect.left < leftEdge) {
		nextScrollLeft -= leftEdge - tabRect.left;
	} else if (tabRect.right > rightEdge) {
		nextScrollLeft += tabRect.right - rightEdge;
	} else {
		return;
	}

	const maxScrollLeft = viewportEl.scrollWidth - viewportEl.clientWidth;
	viewportEl.scrollTo({ left: Math.max(0, Math.min(maxScrollLeft, nextScrollLeft)), behavior: 'auto' });
}

const ChatTabItem = memo(function ChatTabItem({
	store,
	tab,
	isActive,
	isEditing,
	draftTitle,
	canRename,
	onTabElementCommit,
	onSelectTab,
	onCloseTab,
	onBeginRename,
	onDraftTitleChange,
	onFinishRename,
	onCancelRename,
}: {
	store: TabStore;
	tab: ChatTabBarItem;
	isActive: boolean;
	isEditing: boolean;
	draftTitle: string;
	canRename: boolean;
	onTabElementCommit: (id: string, element: HTMLElement | null) => void;
	onSelectTab: (tabID: string) => void;
	onCloseTab: (tabID: string) => void;
	onBeginRename: (tabID: string, title: string) => void;
	onDraftTitleChange: (title: string) => void;
	onFinishRename: () => void;
	onCancelRename: () => void;
}) {
	const renameInputRef = useRef<HTMLInputElement | null>(null);
	const tabRef = useCallback(
		(element: HTMLElement | null) => {
			onTabElementCommit(tab.tabId, element);
		},
		[onTabElementCommit, tab.tabId]
	);

	useEffect(() => {
		if (!isEditing) {
			return;
		}

		const frame = window.requestAnimationFrame(() => {
			renameInputRef.current?.focus({ preventScroll: true });
		});
		return () => {
			window.cancelAnimationFrame(frame);
		};
	}, [isEditing]);

	return (
		<Tab
			ref={tabRef}
			store={store}
			id={tab.tabId}
			render={<div />}
			className={[
				'focus-visible:outline-primary relative flex w-44 shrink-0 items-center p-0 transition-colors duration-30 select-none focus-visible:z-30 focus-visible:outline focus-visible:outline-offset-2',
				isActive
					? 'border-base-content/20 text-base-content bg-base-200 z-20 h-9 rounded-t-xl border-x border-t'
					: 'border-base-content/10 bg-base-content/5 text-base-content/70 hover:border-base-content/20 hover:bg-base-content/10 hover:text-base-content/90 h-8 rounded-t-lg border-x border-t',
				tab.isBusy ? 'cursor-progress' : 'cursor-pointer',
			].join(' ')}
			onClick={() => {
				if (!isEditing) {
					onSelectTab(tab.tabId);
				}
			}}
		>
			<div className="min-w-0 flex-1 px-2 text-sm">
				{isEditing ? (
					<input
						ref={renameInputRef}
						data-disable-chat-shortcuts="true"
						value={draftTitle}
						onChange={event => {
							onDraftTitleChange(event.target.value);
						}}
						onBlur={onFinishRename}
						onKeyDown={event => {
							event.stopPropagation();
							if (event.key === 'Enter') {
								event.preventDefault();
								onFinishRename();
							}
							if (event.key === 'Escape') {
								event.preventDefault();
								onCancelRename();
							}
						}}
						onMouseDown={event => {
							event.stopPropagation();
						}}
						className="input input-sm bg-base-100 w-full p-0"
					/>
				) : (
					<div className="flex min-w-0" title={tab.title}>
						<span className="truncate">{tab.title}</span>
					</div>
				)}
			</div>

			<div className="flex items-center gap-1 pr-1">
				{(tab.isBusy || canRename) && (
					<div className="flex w-6 shrink-0 items-center justify-center">
						{tab.isBusy ? (
							<HoverTip content="Execution activity in progress" placement="bottom">
								<span className="inline-flex">
									<BusyDot />
								</span>
							</HoverTip>
						) : null}
						{canRename ? (
							<HoverTip content={workflowSessionLabels.rename} placement="bottom">
								<button
									type="button"
									className="btn btn-ghost btn-xs btn-circle p-0 opacity-70 hover:opacity-100"
									aria-label={workflowSessionLabels.rename}
									onMouseDown={event => {
										event.stopPropagation();
									}}
									onClick={event => {
										event.stopPropagation();
										onBeginRename(tab.tabId, tab.title);
									}}
								>
									<FiEdit2 size={14} />
								</button>
							</HoverTip>
						) : null}
					</div>
				)}
				<HoverTip content="Close tab" placement="bottom">
					<button
						type="button"
						className="btn btn-ghost btn-xs btn-circle shrink-0 p-0 opacity-80 hover:opacity-100"
						aria-label="Close tab"
						onMouseDown={event => {
							event.stopPropagation();
						}}
						onClick={event => {
							event.stopPropagation();
							onCloseTab(tab.tabId);
						}}
					>
						<FiX size={14} />
					</button>
				</HoverTip>
			</div>
		</Tab>
	);
});

function ChatTabsBarContent({
	store,
	selectedTabId,
	tabs,
	maxTabs,
	onSelectTab,
	onNewTab,
	onCloseTab,
	onRenameTab,
	getConversationForExport,
	onTabElementCommit,
	tabsViewportRef,
}: ChatTabsBarContentProps) {
	const [editingTabId, setEditingTabId] = useState<string | null>(null);
	const [draftTitle, setDraftTitle] = useState('');
	const finishingRenameTabIdRef = useRef<string | null>(null);

	const finishRename = useCallback(() => {
		const tabId = editingTabId;
		if (!tabId || finishingRenameTabIdRef.current === tabId) {
			return;
		}
		finishingRenameTabIdRef.current = tabId;

		const currentTitle = tabs.find(tab => tab.tabId === tabId)?.title ?? '';
		const cleaned = sanitizeConversationTitle(draftTitle.trim());

		if (cleaned && cleaned !== currentTitle) {
			onRenameTab(tabId, cleaned);
		}

		setEditingTabId(null);
	}, [draftTitle, editingTabId, onRenameTab, tabs]);

	const cancelRename = useCallback(() => {
		if (editingTabId) {
			// The input blur fired by unmounting must not commit the discarded
			// draft after Escape was pressed.
			finishingRenameTabIdRef.current = editingTabId;
		}
		setEditingTabId(null);
	}, [editingTabId]);

	const elements: ReactNode[] = [];

	for (const tab of tabs) {
		const isActive = tab.tabId === selectedTabId;
		const canRename = isActive && tab.renameEnabled;
		const isEditing = isActive && editingTabId === tab.tabId;

		elements.push(
			<ChatTabItem
				key={tab.tabId}
				store={store}
				tab={tab}
				isActive={isActive}
				isEditing={isEditing}
				draftTitle={draftTitle}
				canRename={canRename}
				onTabElementCommit={onTabElementCommit}
				onSelectTab={onSelectTab}
				onCloseTab={onCloseTab}
				onDraftTitleChange={setDraftTitle}
				onFinishRename={finishRename}
				onCancelRename={cancelRename}
				onBeginRename={(tabID, title) => {
					finishingRenameTabIdRef.current = null;
					setEditingTabId(tabID);
					setDraftTitle(title);
				}}
			/>
		);
	}

	return (
		<div className="relative flex h-10 w-full items-center gap-2 bg-inherit">
			<span
				aria-hidden="true"
				className="bg-base-content/20 pointer-events-none absolute inset-x-0 bottom-0 z-10 h-px"
			/>
			<div
				className="app-scrollbar-thin flex min-w-0 flex-1 flex-nowrap items-center self-stretch overflow-hidden p-0"
				style={{ scrollbarGutter: 'stable' }}
			>
				<div
					ref={tabsViewportRef}
					className="min-w-0 self-stretch overflow-x-auto overflow-y-hidden overscroll-contain px-1"
				>
					<TabList
						store={store}
						aria-label={workflowSessionLabels.tabList}
						className="flex h-full w-max items-end gap-1 p-0"
					>
						{elements}
					</TabList>
				</div>

				<HoverTip
					content={
						tabs.length >= maxTabs
							? `${workflowSessionLabels.new} (reuses the scratch tab at the ${maxTabs}-tab limit)`
							: workflowSessionLabels.new
					}
					placement="left"
				>
					<button
						type="button"
						className="btn btn-ghost btn-circle btn-xs mt-2 shrink-0 p-0 opacity-80 hover:opacity-100"
						onClick={onNewTab}
						aria-label={workflowSessionLabels.new}
					>
						<FiPlus size={18} />
					</button>
				</HoverTip>
			</div>

			<HoverTip content={`${workflowSessionLabels.export} as JSON`} placement="left">
				<DownloadButton
					language="json"
					valueFetcher={getConversationForExport}
					size={18}
					fileprefix="conversation"
					className="btn btn-ghost btn-circle btn-xs mr-2 shrink-0 p-0 opacity-80 hover:opacity-100"
					aria-label={workflowSessionLabels.export}
					title={workflowSessionLabels.export}
				/>
			</HoverTip>
		</div>
	);
}

export const ChatTabsBar = memo(function ChatTabsBar(props: ChatTabsBarProps) {
	const { selectedTabId } = props;

	const tabElById = useRef(new Map<string, HTMLElement | null>());
	const tabsViewportRef = useRef<HTMLDivElement | null>(null);

	const onTabElementCommit = useCallback((id: string, element: HTMLElement | null) => {
		if (element) {
			tabElById.current.set(id, element);
			return;
		}

		tabElById.current.delete(id);
	}, []);

	useEffect(() => {
		const frame = window.requestAnimationFrame(() => {
			const tabEl = tabElById.current.get(selectedTabId);
			const viewportEl = tabsViewportRef.current;
			if (!tabEl || !viewportEl) {
				return;
			}

			ensureTabVisible(tabEl, viewportEl);
		});
		return () => {
			window.cancelAnimationFrame(frame);
		};
	}, [selectedTabId]);

	return <ChatTabsBarContent {...props} onTabElementCommit={onTabElementCommit} tabsViewportRef={tabsViewportRef} />;
});
