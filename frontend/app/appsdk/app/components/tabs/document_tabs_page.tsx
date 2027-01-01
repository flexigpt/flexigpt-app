import type { ComponentType, ReactNode, Ref, RefAttributes } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useHasTitleBar, useTitleBarContent } from '@/appsdk/app/hooks/use_title_bar';
import type { TabsPersistence } from '@/appsdk/app/components/tabs/tabs_persistence';
import type { TabPolicy } from '@/appsdk/app/components/tabs/tabs_runtime';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { PageFrame } from '@/appsdk/app/components/patterns/page_frame';
import { TabsWorkspace } from '@/appsdk/app/components/tabs/tabs_bar';
import { useWorkspaceTabs } from '@/appsdk/app/components/tabs/use_workspace_tabs';

import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/spec/attachment';
import { useAttachmentsDropTarget } from '@/appsdk/contexts/hooks/use_attachment_drop_target';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionSearchHandle, SessionSearchProps } from '@/appsdk/sessions/components/search/session_search_types';

export interface DocumentWorkspaceHandle {
	focusComposer(): void;
	openAttachments(): void;
	openTemplates?(): void;
	save(): void;
	stop(): void;
	applyDrop(payload: AttachmentsDroppedPayload): boolean;
}

export interface DocumentTabPresentation {
	tabId: string;
	title: string;
	sessionID: string;
	isPersisted: boolean;
	isBusy: boolean;
	dirty: boolean;
	composerDirty: boolean;
	recoveryCommandID?: string;
	changeVersion: number;
}

interface WorkspaceDocument {
	load(): Promise<void>;
	dispose(): void;
	rename(title: string): Promise<boolean>;
}

interface DocumentTab extends DocumentTabPresentation {
	document: WorkspaceDocument;
}

interface WorkspaceLabels {
	singular: string;
	newDocument: string;
	tabs: string;
	busy: string;
	discard: string;
}

type SearchComponent = ComponentType<Omit<SessionSearchProps, 'config'> & RefAttributes<SessionSearchHandle>>;

interface DocumentTabsPageProps<T extends DocumentTab> {
	owner: string;
	policy: TabPolicy<T>;
	persistence: TabsPersistence<T>;
	createExisting: (sessionID: string) => T;
	searchComponent: SearchComponent;
	labels: WorkspaceLabels;

	renderWorkspace: (
		tab: T,
		active: boolean,
		ref: Ref<DocumentWorkspaceHandle>,
		update: (project: (previous: T) => T) => void
	) => ReactNode;

	canRename?: (tab: T) => boolean;
	requiresConfirmation?: (tab: T) => boolean;
	onDispose?: () => void;
}

interface RetainedDocumentProps<T extends DocumentTab> {
	tab: T;
	active: boolean;
	register: (id: string, handle: DocumentWorkspaceHandle | null) => void;
	update: (id: string, project: (previous: T) => T) => void;
	renderWorkspace: DocumentTabsPageProps<T>['renderWorkspace'];
}

function RetainedDocument<T extends DocumentTab>({
	tab,
	active,
	register,
	update,
	renderWorkspace,
}: RetainedDocumentProps<T>) {
	const id = tab.tabId;

	const handle = useCallback(
		(value: DocumentWorkspaceHandle | null) => {
			register(id, value);
		},
		[id, register]
	);

	const report = useCallback(
		(project: (previous: T) => T) => {
			update(id, project);
		},
		[id, update]
	);

	return (
		<div
			className={active ? 'col-start-1 row-start-1 size-full min-h-0 min-w-0' : 'hidden'}
			aria-hidden={!active}
			inert={!active}
		>
			{renderWorkspace(tab, active, handle, report)}
		</div>
	);
}

export function DocumentTabsPage<T extends DocumentTab>({
	owner,
	policy,
	persistence,
	createExisting,
	searchComponent: Search,
	labels,
	renderWorkspace,
	canRename,
	requiresConfirmation,
	onDispose,
}: DocumentTabsPageProps<T>) {
	const hasTitleBar = useHasTitleBar();
	const searchRef = useRef<SessionSearchHandle>(null);
	const handles = useRef(new Map<string, DocumentWorkspaceHandle>());
	const drops = useRef(new Map<string, AttachmentsDroppedPayload[]>());
	const [closeTarget, setCloseTarget] = useState<string>();
	const [refreshKey, setRefreshKey] = useState(0);

	const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const teardown = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const remove = useCallback((id: string, tab: T) => {
		handles.current.delete(id);
		drops.current.delete(id);
		tab.document.dispose();
	}, []);

	const {
		tabs,
		tabsRef,
		selectedTabId,
		selectedTabIdRef,
		visitedTabIds,
		openNewTab,
		openTab,
		closeTab,
		selectTab,
		cycleTab,
		updateTab,
	} = useWorkspaceTabs<T>({
		policy,
		persistence,
		onRemove: remove,
	});

	const tabExists = useCallback((id: string) => tabsRef.current.some(tab => tab.tabId === id), [tabsRef]);

	const refresh = useCallback(() => {
		clearTimeout(refreshTimer.current);

		refreshTimer.current = setTimeout(() => {
			setRefreshKey(value => value + 1);
		}, 250);
	}, []);

	const flushPendingDrops = useCallback(() => {
		for (const [id, queue] of drops.current) {
			if (!tabExists(id)) {
				drops.current.delete(id);
				continue;
			}

			const handle = handles.current.get(id);

			if (!handle) {
				continue;
			}

			while (queue.length > 0 && handle.applyDrop(queue[0])) {
				queue.shift();
			}

			if (queue.length === 0) {
				drops.current.delete(id);
			}
		}
	}, [tabExists]);

	const register = useCallback(
		(id: string, handle: DocumentWorkspaceHandle | null) => {
			if (!handle) {
				handles.current.delete(id);
				return;
			}

			handles.current.set(id, handle);
			queueMicrotask(flushPendingDrops);
		},
		[flushPendingDrops]
	);

	const update = useCallback(
		(id: string, project: (previous: T) => T) => {
			const previous = tabsRef.current.find(tab => tab.tabId === id);

			if (!previous) {
				return;
			}

			const next = project(previous);

			if (next === previous) {
				return;
			}

			if (
				previous.title !== next.title ||
				previous.isPersisted !== next.isPersisted ||
				previous.changeVersion !== next.changeVersion ||
				previous.isBusy !== next.isBusy
			) {
				refresh();
			}

			updateTab(id, current => (current === previous ? next : project(current)));

			if (!next.isBusy) {
				queueMicrotask(flushPendingDrops);
			}
		},
		[flushPendingDrops, refresh, tabsRef, updateTab]
	);

	const queueDrop = useCallback(
		(id: string, payload: AttachmentsDroppedPayload) => {
			if (!tabExists(id)) {
				return;
			}

			const queue = drops.current.get(id) ?? [];

			if (!queue.some(item => item.dropID === payload.dropID)) {
				drops.current.set(id, [...queue, payload]);
			}
		},
		[tabExists]
	);

	const applyDrop = useCallback((id: string, payload: AttachmentsDroppedPayload) => {
		if (drops.current.has(id)) {
			return false;
		}

		return handles.current.get(id)?.applyDrop(payload) ?? false;
	}, []);

	useAttachmentsDropTarget({
		selectedTabIdRef,
		tabExists,
		tryApplyDropToTab: applyDrop,
		queuePendingDrop: queueDrop,
		flushPendingDrops,
	});

	const requestClose = useCallback(
		(id: string) => {
			const tab = tabsRef.current.find(item => item.tabId === id);

			if (!tab) {
				return;
			}

			if (
				tab.dirty ||
				tab.composerDirty ||
				tab.isBusy ||
				tab.recoveryCommandID ||
				drops.current.has(id) ||
				requiresConfirmation?.(tab)
			) {
				setCloseTarget(id);
			} else {
				closeTab(id);
			}
		},
		[closeTab, requiresConfirmation, tabsRef]
	);

	const selectSession = useCallback(
		async (item: SessionListItem) => {
			if (item.owner !== owner) {
				throw new Error('This Session belongs to another application.');
			}

			const existing = tabsRef.current.find(tab => tab.sessionID === item.id);

			if (existing) {
				selectTab(existing.tabId);
				await existing.document.load();
				return;
			}

			const tab = createExisting(item.id);

			openTab(tab);
			await tab.document.load();
		},
		[createExisting, openTab, owner, selectTab, tabsRef]
	);

	const openKey = JSON.stringify(
		tabs.flatMap(tab => (tab.isPersisted || tab.recoveryCommandID ? [tab.sessionID] : []))
	);

	const openIDs = useMemo(() => JSON.parse(openKey) as string[], [openKey]);

	const searchElement = useMemo(
		() => (
			<div className="mx-auto flex w-4/5 items-center justify-center">
				<Search
					ref={searchRef}
					compact
					openSessionIds={openIDs}
					refreshKey={refreshKey}
					onSelectSession={selectSession}
				/>
			</div>
		),
		[Search, openIDs, refreshKey, selectSession]
	);

	const titleBar = useMemo(() => ({ center: searchElement }), [searchElement]);

	useTitleBarContent(titleBar);

	useEffect(() => {
		const keyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) {
				return;
			}

			if (
				event.target instanceof Element &&
				event.target.closest(
					'dialog,[role="dialog"],[role="menu"],[role="listbox"],[data-disable-app-shortcuts="true"]'
				)
			) {
				return;
			}

			const id = selectedTabIdRef.current;
			const workspace = handles.current.get(id);
			const key = event.key.toLowerCase();

			const shortcuts: Record<string, (() => void) | undefined> = event.shiftKey
				? {
						f: () => searchRef.current?.focusInput(),
						i: () => workspace?.focusComposer(),
						a: () => workspace?.openAttachments(),
						p: workspace?.openTemplates ? () => workspace.openTemplates?.() : undefined,
					}
				: {
						t: () => {
							openNewTab();
						},
						w: () => {
							requestClose(id);
						},
						pageup: () => {
							cycleTab(-1);
						},
						pagedown: () => {
							cycleTab(1);
						},
						s: () => workspace?.save(),
						'.': () => workspace?.stop(),
					};

			const action = Object.hasOwn(shortcuts, key) ? shortcuts[key] : undefined;

			if (action) {
				event.preventDefault();
				event.stopPropagation();

				if (!event.repeat) {
					action();
				}
			}
		};

		window.addEventListener('keydown', keyDown, true);

		return () => {
			window.removeEventListener('keydown', keyDown, true);
		};
	}, [cycleTab, openNewTab, requestClose, selectedTabIdRef]);

	useEffect(() => {
		const beforeUnload = (event: BeforeUnloadEvent) => {
			if (
				drops.current.size > 0 ||
				tabsRef.current.some(
					tab => tab.dirty || tab.composerDirty || tab.recoveryCommandID || requiresConfirmation?.(tab)
				)
			) {
				event.preventDefault();
			}
		};

		window.addEventListener('beforeunload', beforeUnload);

		return () => {
			window.removeEventListener('beforeunload', beforeUnload);
		};
	}, [requiresConfirmation, tabsRef]);

	useLayoutEffect(() => {
		clearTimeout(teardown.current);

		const mountedHandles = handles.current;
		const pending = drops.current;

		return () => {
			// oxlint-disable-next-line react-hooks/exhaustive-deps
			const remaining = [...tabsRef.current];

			teardown.current = setTimeout(() => {
				clearTimeout(refreshTimer.current);

				for (const tab of remaining) {
					tab.document.dispose();
				}

				mountedHandles.clear();
				pending.clear();
				onDispose?.();
			}, 0);
		};
	}, [onDispose, tabsRef]);

	const closeTabState = tabs.find(tab => tab.tabId === closeTarget);

	const barItems = tabs.map(tab => ({
		tabId: tab.tabId,
		title: tab.title,
		isBusy: tab.isBusy,
		renameEnabled: !tab.isBusy && !tab.recoveryCommandID && (canRename?.(tab) ?? true),
		status:
			tab.dirty || tab.composerDirty ? (
				<span className="bg-warning size-1.5 rounded-full" title="Unsaved changes" />
			) : undefined,
	}));

	return (
		<PageFrame contentScrollable={false}>
			<div className="flex size-full min-h-0 min-w-0 flex-col overflow-hidden">
				{!hasTitleBar ? <div className="shrink-0 p-1">{searchElement}</div> : null}

				<div className="min-h-0 min-w-0 flex-1">
					<TabsWorkspace
						tabs={barItems}
						selectedTabId={selectedTabId}
						labels={{
							list: labels.tabs,
							newTab: labels.newDocument,
							close: `Close ${labels.singular}`,
							rename: `Rename ${labels.singular}`,
							busy: labels.busy,
						}}
						newTabHint={labels.newDocument}
						onSelectTab={selectTab}
						onNewTab={() => {
							openNewTab();
						}}
						onCloseTab={requestClose}
						onRenameTab={(id, title) => {
							const tab = tabsRef.current.find(item => item.tabId === id);

							if (tab) {
								void tab.document.rename(title);
							}
						}}
					>
						{tabs
							.filter(
								tab => visitedTabIds.has(tab.tabId) || tab.tabId === selectedTabId || Boolean(tab.recoveryCommandID)
							)
							.map(tab => (
								<RetainedDocument
									key={tab.tabId}
									tab={tab}
									active={tab.tabId === selectedTabId}
									register={register}
									update={update}
									renderWorkspace={renderWorkspace}
								/>
							))}
					</TabsWorkspace>
				</div>
			</div>

			<ModalConfirmDialog
				isOpen={Boolean(closeTabState)}
				title={`Close ${labels.singular}?`}
				message={
					closeTabState?.recoveryCommandID
						? 'Delivery is not confirmed. The backend command may still complete.'
						: closeTabState?.isBusy
							? 'Work is in progress. Closing this tab does not cancel admitted backend work.'
							: labels.discard
				}
				confirmLabel={`Close ${labels.singular}`}
				confirmTone="warning"
				onClose={() => {
					setCloseTarget(undefined);
				}}
				onConfirm={() => {
					if (closeTarget) {
						closeTab(closeTarget);
					}
				}}
			/>
		</PageFrame>
	);
}
