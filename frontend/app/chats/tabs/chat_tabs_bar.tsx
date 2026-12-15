import type { ReactNode, RefObject } from 'react';
import { memo, useCallback, useEffect, useRef } from 'react';
import { FiPlus, FiX } from 'react-icons/fi';

import type { TabStore } from '@ariakit/react/tab';
import { Tab, TabList } from '@ariakit/react/tab';

import { BusyDot } from '@/components/busy_dot';
import { HoverTip } from '@/components/hover_tip';

import { workflowSessionLabels } from '@/chats/workflowsession/conversation_labels';

interface ChatTabBarItem {
	tabId: string;
	title: string;
	isBusy: boolean;
	isEmpty: boolean;
}

interface ChatTabsBarProps {
	store: TabStore;
	selectedTabId: string;
	tabs: ChatTabBarItem[];
	maxTabs: number;
	onSelectTab: (tabId: string) => void;
	onNewTab: () => void;
	onCloseTab: (tabId: string) => void;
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
	onTabElementCommit,
	onSelectTab,
	onCloseTab,
}: {
	store: TabStore;
	tab: ChatTabBarItem;
	isActive: boolean;
	onTabElementCommit: (id: string, element: HTMLElement | null) => void;
	onSelectTab: (tabID: string) => void;
	onCloseTab: (tabID: string) => void;
}) {
	const tabRef = useCallback(
		(element: HTMLElement | null) => {
			onTabElementCommit(tab.tabId, element);
		},
		[onTabElementCommit, tab.tabId]
	);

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
				onSelectTab(tab.tabId);
			}}
		>
			<div className="min-w-0 flex-1 px-2 text-sm">
				<div className="flex min-w-0" title={tab.title}>
					<span className="truncate">{tab.title}</span>
				</div>
			</div>

			<div className="flex items-center gap-1 pr-1">
				{tab.isBusy && (
					<div className="flex w-6 shrink-0 items-center justify-center">
						<HoverTip content="Work in progress" placement="bottom">
							<span className="inline-flex">
								<BusyDot />
							</span>
						</HoverTip>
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
	onTabElementCommit,
	tabsViewportRef,
}: ChatTabsBarContentProps) {
	const elements: ReactNode[] = [];

	for (const tab of tabs) {
		const isActive = tab.tabId === selectedTabId;

		elements.push(
			<ChatTabItem
				key={tab.tabId}
				store={store}
				tab={tab}
				isActive={isActive}
				onTabElementCommit={onTabElementCommit}
				onSelectTab={onSelectTab}
				onCloseTab={onCloseTab}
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
