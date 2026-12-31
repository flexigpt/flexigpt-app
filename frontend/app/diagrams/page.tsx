import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useHasTitleBar, useTitleBarContent } from '@/appsdk/app/hooks/use_title_bar';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { PageFrame } from '@/appsdk/app/components/patterns/page_frame';
import { TabsWorkspace } from '@/appsdk/app/components/tabs/tabs_bar';
import { useWorkspaceTabs } from '@/appsdk/app/components/tabs/use_workspace_tabs';

import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/spec/attachment';
import { useAttachmentsDropTarget } from '@/appsdk/contexts/hooks/use_attachment_drop_target';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionSearchHandle } from '@/appsdk/sessions/components/search/session_search_types';

import type { DiagramWorkspaceHandle } from '@/diagrams/components/diagram_workspace';
import type { DiagramSessionSnapshot } from '@/diagrams/session/diagram_session';
import type { DiagramTab } from '@/diagrams/tabs/diagram_tabs';
import { clearDiagramRenderCache } from '@/diagrams/adapters/registry';
import { DiagramWorkspace } from '@/diagrams/components/diagram_workspace';
import { diagramSourceDirty } from '@/diagrams/session/diagram_session';
import { DIAGRAM_SESSION_OWNER } from '@/diagrams/spec';
import { DiagramSearch } from '@/diagrams/tabs/diagram_search';
import {
	createExistingDiagramTab,
	diagramTabsPersistence,
	diagramTabsPolicy,
	projectDiagramTab,
} from '@/diagrams/tabs/diagram_tabs';

interface RetainedWorkspaceProps {
	tab: DiagramTab;
	active: boolean;
	register: (tabId: string, handle: DiagramWorkspaceHandle | null) => void;
	update: (tabID: string, state: DiagramSessionSnapshot, hasAttachmentDraft: boolean) => void;
}

function RetainedWorkspace({ tab, active, register, update }: RetainedWorkspaceProps) {
	const tabID = tab.tabId;

	const setHandle = useCallback(
		(handle: DiagramWorkspaceHandle | null) => {
			register(tabID, handle);
		},
		[register, tabID]
	);

	const stateChanged = useCallback(
		(state: DiagramSessionSnapshot, hasAttachmentDraft: boolean) => {
			update(tabID, state, hasAttachmentDraft);
		},
		[tabID, update]
	);

	return (
		<div
			className={active ? 'col-start-1 row-start-1 size-full min-h-0 min-w-0' : 'hidden'}
			inert={!active}
			aria-hidden={!active}
		>
			<DiagramWorkspace ref={setHandle} document={tab.document} active={active} onStateChange={stateChanged} />
		</div>
	);
}

// oxlint-disable-next-line no-restricted-exports
export default function DiagramsPage() {
	const search = useRef<SessionSearchHandle>(null);

	const workspaces = useRef(new Map<string, DiagramWorkspaceHandle>());
	const pendingDrops = useRef(new Map<string, AttachmentsDroppedPayload[]>());

	const [closeTarget, setCloseTarget] = useState<string>();
	const [searchRefreshKey, setSearchRefreshKey] = useState(0);

	const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const focusRequest = useRef<string | undefined>(undefined);
	const teardown = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const hasTitleBar = useHasTitleBar();

	const removeRuntime = useCallback((id: string, tab: DiagramTab) => {
		workspaces.current.delete(id);
		pendingDrops.current.delete(id);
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
		selectTab,
		closeTab,
		cycleTab,
		updateTab,
	} = useWorkspaceTabs<DiagramTab>({
		policy: diagramTabsPolicy,
		persistence: diagramTabsPersistence,
		onRemove: removeRuntime,
	});

	const refreshSearch = useCallback(() => {
		clearTimeout(refreshTimer.current);

		refreshTimer.current = setTimeout(() => {
			setSearchRefreshKey(value => value + 1);
		}, 250);
	}, []);

	const tabExists = useCallback((id: string) => tabsRef.current.some(tab => tab.tabId === id), [tabsRef]);

	const flushPendingDrops = useCallback(() => {
		for (const [id, queue] of pendingDrops.current) {
			if (!tabExists(id)) {
				pendingDrops.current.delete(id);
				continue;
			}

			const workspace = workspaces.current.get(id);

			if (!workspace) {
				continue;
			}

			while (queue.length > 0 && workspace.applyDrop(queue[0])) {
				queue.shift();
			}

			if (queue.length === 0) {
				pendingDrops.current.delete(id);
			}
		}
	}, [tabExists]);

	const register = useCallback(
		(id: string, handle: DiagramWorkspaceHandle | null) => {
			if (!handle) {
				workspaces.current.delete(id);
				return;
			}

			workspaces.current.set(id, handle);

			queueMicrotask(() => {
				if (workspaces.current.get(id) !== handle) {
					return;
				}

				flushPendingDrops();

				if (focusRequest.current === id && selectedTabIdRef.current === id) {
					focusRequest.current = undefined;
					handle.focusComposer();
				}
			});
		},
		[flushPendingDrops, selectedTabIdRef]
	);

	const update = useCallback(
		(id: string, state: DiagramSessionSnapshot, hasAttachmentDraft: boolean) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === id);

			if (!tab || tab.sessionID !== state.sessionID) {
				return;
			}

			if (
				tab.changeVersion !== state.changeVersion ||
				tab.isPersisted !== state.persisted ||
				tab.title !== state.title
			) {
				refreshSearch();
			}

			updateTab(id, previous => projectDiagramTab(previous, state, hasAttachmentDraft));

			if (!state.busy && !state.modelBusy && !state.validating) {
				queueMicrotask(flushPendingDrops);
			}
		},
		[flushPendingDrops, refreshSearch, tabsRef, updateTab]
	);

	const create = useCallback(() => {
		const id = openNewTab();

		focusRequest.current = id;

		window.requestAnimationFrame(() => {
			if (selectedTabIdRef.current === id) {
				workspaces.current.get(id)?.focusComposer();
			}
		});
	}, [openNewTab, selectedTabIdRef]);

	const requestClose = useCallback(
		(id: string) => {
			const tab = tabsRef.current.find(item => item.tabId === id);

			if (!tab) {
				return;
			}

			const current = tab.document.getSnapshot();

			if (
				diagramSourceDirty(current) ||
				current.prompt.trim() ||
				current.recovery ||
				current.busy ||
				tab.composerDirty ||
				pendingDrops.current.has(id)
			) {
				setCloseTarget(id);
				return;
			}

			closeTab(id);
		},
		[closeTab, tabsRef]
	);

	const selectSession = useCallback(
		async (item: SessionListItem) => {
			if (item.owner !== DIAGRAM_SESSION_OWNER) {
				throw new Error('The Session belongs to another application.');
			}

			const existing = tabsRef.current.find(tab => tab.sessionID === item.id);

			if (existing) {
				selectTab(existing.tabId);
				await existing.document.load();

				const loaded = existing.document.getSnapshot();

				if (loaded.phase === 'unavailable' || loaded.phase === 'deleted') {
					throw new Error(loaded.error || 'The diagram is unavailable.');
				}

				return;
			}

			const next = createExistingDiagramTab(item.id);

			openTab(next);

			await next.document.load();

			if (!tabExists(next.tabId)) {
				return;
			}

			const loaded = next.document.getSnapshot();

			if (loaded.phase === 'unavailable' || loaded.phase === 'deleted') {
				throw new Error(loaded.error || 'The diagram is unavailable.');
			}
		},
		[openTab, selectTab, tabExists, tabsRef]
	);

	const openIDKey = JSON.stringify(
		tabs.flatMap(tab => (tab.isPersisted || tab.recoveryCommandID ? [tab.sessionID] : []))
	);

	const openSessionIDs = useMemo(() => JSON.parse(openIDKey) as string[], [openIDKey]);

	const searchElement = useMemo(
		() => (
			<div className="mx-auto flex w-4/5 items-center justify-center">
				<DiagramSearch
					ref={search}
					compact
					onSelectSession={selectSession}
					refreshKey={searchRefreshKey}
					openSessionIds={openSessionIDs}
				/>
			</div>
		),
		[openSessionIDs, searchRefreshKey, selectSession]
	);

	const titleBar = useMemo(() => ({ center: searchElement }), [searchElement]);

	useTitleBarContent(titleBar);

	const tryApplyDrop = useCallback(
		(id: string, payload: AttachmentsDroppedPayload) => workspaces.current.get(id)?.applyDrop(payload) ?? false,
		[]
	);

	const queueDrop = useCallback(
		(id: string, payload: AttachmentsDroppedPayload) => {
			if (!tabExists(id)) {
				return;
			}

			const existing = pendingDrops.current.get(id) ?? [];

			if (!existing.some(item => item.dropID === payload.dropID)) {
				pendingDrops.current.set(id, [...existing, payload]);
			}
		},
		[tabExists]
	);

	useAttachmentsDropTarget({
		selectedTabIdRef,
		tabExists,
		tryApplyDropToTab: tryApplyDrop,
		queuePendingDrop: queueDrop,
		flushPendingDrops,
	});

	useEffect(() => {
		const keyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) {
				return;
			}

			const target = event.target;

			if (
				target instanceof Element &&
				target.closest('dialog, [role="dialog"], [role="menu"], [role="listbox"], [data-disable-app-shortcuts="true"]')
			) {
				return;
			}

			const key = event.key.toLowerCase();
			const id = selectedTabIdRef.current;
			const workspace = workspaces.current.get(id);

			let action: (() => void) | undefined;

			if (!event.shiftKey) {
				switch (key) {
					case 't':
						action = create;
						break;
					case 'w':
						action = () => {
							requestClose(id);
						};
						break;
					case 'pageup':
						action = () => {
							cycleTab(-1);
						};
						break;
					case 'pagedown':
						action = () => {
							cycleTab(1);
						};
						break;
					case 's':
						action = () => workspace?.save();
						break;
					case '.':
						action = () => workspace?.stop();
						break;
					default:
						break;
				}
			} else {
				switch (key) {
					case 'f':
						action = () => search.current?.focusInput();
						break;
					case 'i':
						action = () => workspace?.focusComposer();
						break;
					case 'a':
						action = () => workspace?.openAttachments();
						break;
					default:
						break;
				}
			}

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
	}, [create, cycleTab, requestClose, selectedTabIdRef]);

	const snapshotTabs = useCallback(() => [...tabsRef.current], [tabsRef]);

	useLayoutEffect(() => {
		if (teardown.current !== undefined) {
			clearTimeout(teardown.current);
			teardown.current = undefined;
		}

		const handles = workspaces.current;
		const drops = pendingDrops.current;

		return () => {
			const remaining = snapshotTabs();

			// React Strict Mode can replay effects immediately.
			// Defer destruction for one task so the replay can retain ownership.
			teardown.current = setTimeout(() => {
				clearTimeout(refreshTimer.current);

				for (const tab of remaining) {
					tab.document.dispose();
				}

				handles.clear();
				drops.clear();
				clearDiagramRenderCache();
			}, 0);
		};
	}, [snapshotTabs]);

	useEffect(() => {
		const beforeUnload = (event: BeforeUnloadEvent) => {
			const dirty = tabsRef.current.some(tab => {
				const state = tab.document.getSnapshot();

				return (
					diagramSourceDirty(state) || Boolean(state.prompt.trim()) || tab.composerDirty || Boolean(state.recovery)
				);
			});

			if (dirty) {
				event.preventDefault();
			}
		};

		window.addEventListener('beforeunload', beforeUnload);

		return () => {
			window.removeEventListener('beforeunload', beforeUnload);
		};
	}, [tabsRef]);

	const closeTabState = tabs.find(tab => tab.tabId === closeTarget);

	const tabBarItems = tabs.map(tab => ({
		tabId: tab.tabId,
		title: tab.title,
		isBusy: tab.isBusy,
		renameEnabled:
			!tab.isBusy && !tab.recoveryCommandID && ['ready', 'draft'].includes(tab.document.getSnapshot().phase),

		status:
			tab.dirty || tab.composerDirty ? (
				<span className="bg-warning size-1.5 rounded-full" aria-label="Unsaved changes" title="Unsaved changes" />
			) : undefined,
	}));

	return (
		<PageFrame contentScrollable={false}>
			<div className="flex size-full min-h-0 min-w-0 flex-col overflow-hidden">
				{!hasTitleBar ? <div className="shrink-0 p-1">{searchElement}</div> : null}

				<div className="min-h-0 min-w-0 flex-1">
					<TabsWorkspace
						tabs={tabBarItems}
						selectedTabId={selectedTabId}
						labels={{
							list: 'Diagram tabs',
							newTab: 'New diagram',
							rename: 'Rename diagram',
							close: 'Close diagram',
							busy: 'Diagram work in progress',
						}}
						newTabHint="New diagram"
						onSelectTab={selectTab}
						onNewTab={create}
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
								<RetainedWorkspace
									key={tab.tabId}
									tab={tab}
									active={tab.tabId === selectedTabId}
									register={register}
									update={update}
								/>
							))}
					</TabsWorkspace>
				</div>
			</div>

			<ModalConfirmDialog
				isOpen={Boolean(closeTabState)}
				title="Close diagram?"
				message={
					closeTabState?.recoveryCommandID
						? 'The last command has an unknown outcome. Closing this tab discards its local recovery state. The backend command may still complete.'
						: closeTabState?.isBusy
							? 'This tab has work in progress. Closing it does not cancel an admitted backend request.'
							: 'Unsaved source and unsubmitted composer changes will be discarded. Saved Session history will remain available.'
				}
				confirmLabel="Close diagram"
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
