import type { RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useStoreState } from '@ariakit/react';
import { useTabStore } from '@ariakit/react/tab';

import type { SessionListItem, SessionSnapshot } from '@/spec/session/base';
import type { UIConversation } from '@/spec/session/ui_conversation';
import type { UnifiedSessionReadResult, UnifiedSessionSnapshot } from '@/spec/session/workflow';
import { RoleEnum } from '@/spec/inference';
import { UIWorkflowSessionSnapshotObservationKind, UIWorkflowSessionViewLifecycle } from '@/spec/session/ui_workflow';
import { UnifiedSessionReadState } from '@/spec/session/workflow';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';
import { defaultShortcutConfig, useChatShortcuts } from '@/lib/keyboard_shortcuts';
import { omitManyKeys } from '@/lib/obj_utils';
import { generateTitle } from '@/lib/title_utils';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import type { ConversationAreaHandle } from '@/chats/conversation/conversation_area';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type { ConversationSearchHandle } from '@/chats/search/conversation_search';
import type { ChatTabState } from '@/chats/tabs/tabs_model';
import type { InitialChatsModel } from '@/chats/tabs/tabs_persistence';
import {
	createEmptyTab,
	isScratchTab,
	MAX_TABS,
	normalizeTabsForInvariants,
	sanitizeConversationTitle,
	toTimestampMap,
} from '@/chats/tabs/tabs_model';
import { buildInitialChatsModel, writePersistedChatsPageState } from '@/chats/tabs/tabs_persistence';
import { selectedSessionTurn } from '@/chats/workflowsession/base_commands';
import { projectSessionSnapshotToConversation, sessionTurnIsActive } from '@/chats/workflowsession/base_projection';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowSessionBaseCommandMeta,
} from '@/chats/workflowsession/workflowsession_commands';
import {
	workflowExecutionIsActive,
	workflowSessionHasActiveForegroundExecution,
	workflowSessionIsClosing,
} from '@/chats/workflowsession/workflowsession_lifecycle';
import { workflowSessionLabels, workflowSessionTitle } from '@/chats/workflowsession/workflowsession_presentation';
import { removeWorkflowSessionComposerViewDraftsForSession } from '@/chats/workflowsession/workflowsession_view_state';

interface UseChatsControllerArgs {
	conversationAreaRef: RefObject<ConversationAreaHandle | null>;
	searchRef: RefObject<ConversationSearchHandle | null>;
}

function scheduleIdleWork(work: () => void, timeout = 1500): () => void {
	if (typeof window.requestIdleCallback === 'function') {
		const requestId = window.requestIdleCallback(
			() => {
				work();
			},
			{ timeout }
		);
		return () => {
			window.cancelIdleCallback(requestId);
		};
	}

	const timer = window.setTimeout(work, Math.min(timeout, 250));
	return () => {
		window.clearTimeout(timer);
	};
}

async function yieldUntilAfterNextPaint(): Promise<void> {
	if (typeof window === 'undefined' || typeof document === 'undefined' || document.visibilityState === 'hidden') {
		return;
	}

	await new Promise<void>(resolve => {
		window.requestAnimationFrame(() => {
			window.setTimeout(resolve, 0);
		});
	});
}

function workflowSnapshotHasActiveWork(snapshot: UnifiedSessionSnapshot): boolean {
	return (
		sessionTurnIsActive(selectedSessionTurn(snapshot.base)) || workflowSessionHasActiveForegroundExecution(snapshot)
	);
}

function lifecycleFromSnapshot(snapshot: UnifiedSessionSnapshot): ChatTabState['sessionLifecycle'] {
	if (workflowSessionIsClosing(snapshot)) {
		return UIWorkflowSessionViewLifecycle.Closing;
	}

	return snapshot.ready ? UIWorkflowSessionViewLifecycle.Ready : UIWorkflowSessionViewLifecycle.Initializing;
}

function lifecycleFromReadState(state: UnifiedSessionReadState): ChatTabState['sessionLifecycle'] {
	switch (state) {
		case UnifiedSessionReadState.Initializing:
			return UIWorkflowSessionViewLifecycle.Initializing;
		case UnifiedSessionReadState.Closing:
			return UIWorkflowSessionViewLifecycle.Closing;
		case UnifiedSessionReadState.Deleted:
			return UIWorkflowSessionViewLifecycle.Deleted;
		default:
			return UIWorkflowSessionViewLifecycle.Unavailable;
	}
}

function sessionReadMessage(read: UnifiedSessionReadResult): string {
	if (read.message?.trim()) {
		return read.message;
	}

	switch (read.state) {
		case UnifiedSessionReadState.Initializing:
			return 'This conversation is still being initialized.';
		case UnifiedSessionReadState.Closing:
			return 'This conversation is closing.';
		case UnifiedSessionReadState.Deleted:
			return 'This conversation was deleted.';
		default:
			return 'This conversation is unavailable.';
	}
}

function buildNormalizedInitialModel(): InitialChatsModel {
	const built = buildInitialChatsModel();

	const createdFallbackTab = built.tabs.length === 0 ? createEmptyTab() : null;
	const baseTabs = built.tabs.length > 0 ? built.tabs : createdFallbackTab ? [createdFallbackTab] : [];
	const baseSelectedTabId = baseTabs.some(tab => tab.tabId === built.selectedTabId)
		? built.selectedTabId
		: (baseTabs[0]?.tabId ?? '');

	const lastActivatedAt = toTimestampMap(built.lastActivatedAtByTab);
	const normalized = normalizeTabsForInvariants(baseTabs, baseSelectedTabId, lastActivatedAt);

	for (const removedTabId of normalized.removedTabIds) {
		lastActivatedAt.delete(removedTabId);
	}

	if (createdFallbackTab) {
		lastActivatedAt.set(createdFallbackTab.tabId, Date.now());
	}

	if (normalized.addedScratchTabId) {
		lastActivatedAt.set(normalized.addedScratchTabId, Date.now());
	}

	const existingTabIds = new Set(normalized.tabs.map(tab => tab.tabId));
	const selectedTabId = normalized.tabs.some(tab => tab.tabId === baseSelectedTabId)
		? baseSelectedTabId
		: (normalized.tabs[0]?.tabId ?? '');

	const scrollTopByTab: Record<string, number> = {};
	for (const [tabId, scrollTop] of Object.entries(built.scrollTopByTab ?? {})) {
		if (existingTabIds.has(tabId) && typeof scrollTop === 'number') {
			scrollTopByTab[tabId] = scrollTop;
		}
	}
	if (createdFallbackTab) {
		scrollTopByTab[createdFallbackTab.tabId] = 0;
	}
	if (normalized.addedScratchTabId) {
		scrollTopByTab[normalized.addedScratchTabId] = 0;
	}

	const lastActivatedAtByTab: Record<string, number> = {};
	for (const [tabId, ts] of lastActivatedAt.entries()) {
		if (existingTabIds.has(tabId)) {
			lastActivatedAtByTab[tabId] = ts;
		}
	}

	return {
		...built,
		tabs: normalized.tabs,
		selectedTabId,
		scrollTopByTab,
		lastActivatedAtByTab,
	};
}

export function useChatsController({ conversationAreaRef, searchRef }: UseChatsControllerArgs) {
	const [initialModel] = useState<InitialChatsModel>(() => buildNormalizedInitialModel());
	const initialSelectedTabId = initialModel.selectedTabId;

	const controllerAliveRef = useRef(true);
	useEffect(() => {
		controllerAliveRef.current = true;
		return () => {
			controllerAliveRef.current = false;
		};
	}, []);

	const lastActivatedAtRef = useRef(toTimestampMap(initialModel.lastActivatedAtByTab));
	const touchTab = useCallback((tabId: string) => {
		lastActivatedAtRef.current.set(tabId, Date.now());
	}, []);

	const [tabs, setTabs] = useState<ChatTabState[]>(() => initialModel.tabs);
	const tabsRef = useRef(initialModel.tabs);
	const [searchRefreshKey, setSearchRefreshKey] = useState(0);
	const searchRefreshTimerRef = useRef<number | null>(null);

	const scheduleSearchRefresh = useCallback(() => {
		if (searchRefreshTimerRef.current !== null) {
			window.clearTimeout(searchRefreshTimerRef.current);
		}

		searchRefreshTimerRef.current = window.setTimeout(() => {
			searchRefreshTimerRef.current = null;
			setSearchRefreshKey(current => current + 1);
		}, 250);
	}, []);

	useEffect(() => {
		const unsubscribe = workflowSessionManagementAPI.subscribeRuntimeEvents(() => {
			scheduleSearchRefresh();
		});

		return () => {
			unsubscribe();
			if (searchRefreshTimerRef.current !== null) {
				window.clearTimeout(searchRefreshTimerRef.current);
				searchRefreshTimerRef.current = null;
			}
		};
	}, [scheduleSearchRefresh]);

	const [mountedInputTabIds, setMountedInputTabIds] = useState<Set<string>>(
		() => new Set(initialSelectedTabId ? [initialSelectedTabId] : [])
	);

	const markInputMounted = useCallback((tabId: string) => {
		if (!tabId) {
			return;
		}

		setMountedInputTabIds(prev => {
			if (prev.has(tabId)) {
				return prev;
			}
			return new Set([...prev, tabId]);
		});
	}, []);

	const tabStore = useTabStore({
		defaultSelectedId: initialSelectedTabId,
	});
	const storeSelectedTabId = useStoreState(tabStore, 'selectedId') ?? initialSelectedTabId;
	const selectedTabId = useMemo(() => {
		if (tabs.some(tab => tab.tabId === storeSelectedTabId)) {
			return storeSelectedTabId;
		}
		return tabs[0]?.tabId ?? initialSelectedTabId;
	}, [initialSelectedTabId, storeSelectedTabId, tabs]);

	const selectedTabIdRef = useRef(selectedTabId);
	useEffect(() => {
		selectedTabIdRef.current = selectedTabId;
	}, [selectedTabId]);

	const pruneMountedInputTabIds = useCallback((existingTabIds: Set<string>) => {
		setMountedInputTabIds(prev => {
			const next = new Set([...prev].filter(tabId => existingTabIds.has(tabId)));
			return next.size === prev.size ? prev : next;
		});
	}, []);

	const selectTab = useCallback(
		(nextTabId: string) => {
			if (!nextTabId) {
				return;
			}

			selectedTabIdRef.current = nextTabId;
			markInputMounted(nextTabId);
			tabStore.setSelectedId(nextTabId);
		},
		[markInputMounted, tabStore]
	);

	const openConversationIds = useMemo(() => tabs.flatMap(tab => (tab.sessionID ? [tab.sessionID] : [])), [tabs]);

	const scrollTopSnapshotRef = useRef(initialModel.scrollTopByTab ?? {});
	const persistNowRef = useRef<() => void>(() => {});
	const schedulePersistRef = useRef<() => void>(() => {});
	const sessionObserverByTabRef = useRef(
		new Map<
			string,
			{
				sessionID: string;
				unsubscribe: () => void;
			}
		>()
	);
	const hydratePromiseByTabRef = useRef(new Map<string, Promise<void>>());
	const tabLoadVersionRef = useRef(new Map<string, number>());
	const autoTitleAttemptBySessionIDRef = useRef(new Map<string, string>());

	const beginTabLoad = useCallback((tabId: string): number => {
		const nextVersion = (tabLoadVersionRef.current.get(tabId) ?? 0) + 1;
		tabLoadVersionRef.current.set(tabId, nextVersion);
		return nextVersion;
	}, []);

	const isTabLoadCurrent = useCallback((tabId: string, version: number): boolean => {
		return (
			controllerAliveRef.current &&
			tabLoadVersionRef.current.get(tabId) === version &&
			tabsRef.current.some(tab => tab.tabId === tabId)
		);
	}, []);

	const disposeTabRuntime = useCallback(
		(tabId: string) => {
			const observer = sessionObserverByTabRef.current.get(tabId);
			if (observer) {
				observer.unsubscribe();
				sessionObserverByTabRef.current.delete(tabId);
			}

			conversationAreaRef.current?.disposeTabRuntime(tabId);
			lastActivatedAtRef.current.delete(tabId);
			hydratePromiseByTabRef.current.delete(tabId);
			tabLoadVersionRef.current.delete(tabId);
		},
		[conversationAreaRef]
	);

	const commitTabs = useCallback((nextTabs: ChatTabState[]) => {
		tabsRef.current = nextTabs;
		setTabs(nextTabs);
		schedulePersistRef.current();
	}, []);

	const normalizeAndCommitTabs = useCallback(
		(nextTabs: ChatTabState[], preferredSelectedTabId?: string) => {
			const {
				tabs: normalizedTabs,
				removedTabIds,
				addedScratchTabId,
			} = normalizeTabsForInvariants(nextTabs, selectedTabIdRef.current, lastActivatedAtRef.current);

			if (removedTabIds.length > 0 || addedScratchTabId) {
				let nextScrollSnapshot = { ...scrollTopSnapshotRef.current };

				for (const removedTabId of removedTabIds) {
					disposeTabRuntime(removedTabId);
					nextScrollSnapshot = omitManyKeys(nextScrollSnapshot, [removedTabId]);
				}

				if (addedScratchTabId) {
					touchTab(addedScratchTabId);
					conversationAreaRef.current?.setScrollTopForTab(addedScratchTabId, 0);
					nextScrollSnapshot[addedScratchTabId] = 0;
				}

				scrollTopSnapshotRef.current = nextScrollSnapshot;
			}

			const existingTabIds = new Set(normalizedTabs.map(tab => tab.tabId));
			pruneMountedInputTabIds(existingTabIds);

			commitTabs(normalizedTabs);

			const finalSelectedTabId =
				(preferredSelectedTabId && existingTabIds.has(preferredSelectedTabId) ? preferredSelectedTabId : '') ||
				(existingTabIds.has(selectedTabIdRef.current) ? selectedTabIdRef.current : '') ||
				normalizedTabs[0]?.tabId ||
				'';

			if (finalSelectedTabId && finalSelectedTabId !== selectedTabIdRef.current) {
				selectTab(finalSelectedTabId);
			}

			return normalizedTabs;
		},
		[commitTabs, conversationAreaRef, disposeTabRuntime, pruneMountedInputTabIds, selectTab, touchTab]
	);

	const updateTab = useCallback(
		(tabId: string, updater: (tab: ChatTabState) => ChatTabState) => {
			const current = tabsRef.current;
			const idx = current.findIndex(tab => tab.tabId === tabId);
			if (idx === -1) {
				return;
			}

			const updated = updater(current[idx]);
			if (updated === current[idx]) {
				return;
			}
			const next = [...current];
			next[idx] = updated;
			normalizeAndCommitTabs(next);
		},
		[normalizeAndCommitTabs]
	);

	const maybeAutomaticallyRenameSession = useCallback(
		(tabId: string, snapshot: SessionSnapshot, conversation: UIConversation, workflowDisplayName?: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);

			if (!tab || tab.sessionID !== snapshot.session.id || tab.manualTitleLocked) {
				return;
			}

			const userMessages = conversation.messages.filter(message => message.role === RoleEnum.User);
			if (userMessages.length > 2 || (userMessages.length === 0 && !workflowDisplayName)) {
				return;
			}

			const first = generateTitle(
				userMessages[0]?.uiContent || workflowDisplayName || snapshot.session.title || workflowSessionLabels.new
			);
			const proposed =
				userMessages.length <= 1
					? first.title
					: (() => {
							const second = generateTitle(userMessages[1].uiContent);
							return second.score > first.score ? second.title : first.title;
						})();
			const nextTitle = sanitizeConversationTitle(proposed);
			const currentTitle = workflowSessionTitle(snapshot.session.title);

			if (!nextTitle || nextTitle === currentTitle) {
				return;
			}

			const attemptKey = `${snapshot.session.revision}:${nextTitle}`;
			if (autoTitleAttemptBySessionIDRef.current.get(snapshot.session.id) === attemptKey) {
				return;
			}

			autoTitleAttemptBySessionIDRef.current.set(snapshot.session.id, attemptKey);

			void workflowSessionManagementAPI
				.renameSession({
					meta: workflowSessionBaseCommandMeta(snapshot.session.revision),
					sessionID: snapshot.session.id,
					title: nextTitle,
				})
				.then(receipt => {
					requireAcceptedWorkflowSessionCommand(receipt, 'Rename conversation');
				})
				.catch((error: unknown) => {
					console.error('Failed to refine Session title:', error);
				});
		},
		[]
	);

	const applySessionSnapshot = useCallback(
		(tabId: string, snapshot: UnifiedSessionSnapshot) => {
			const baseSnapshot = snapshot.base;
			const activeTurn = selectedSessionTurn(baseSnapshot);
			const projectedConversation = projectSessionSnapshotToConversation(baseSnapshot);
			const foregroundExecution = snapshot.foregroundExecutionID
				? snapshot.workflow.executions.find(execution => execution.id === snapshot.foregroundExecutionID)
				: undefined;
			const foregroundExecutionIsActive = workflowExecutionIsActive(foregroundExecution);

			updateTab(tabId, previous => {
				if (previous.sessionID !== baseSnapshot.session.id) {
					return previous;
				}

				const pendingTitle = previous.pendingTitle;
				const pendingTitleAcknowledged = pendingTitle?.title === projectedConversation.title;
				const conversation =
					pendingTitle && !pendingTitleAcknowledged
						? {
								...projectedConversation,
								title: pendingTitle.title,
							}
						: projectedConversation;

				const composerConfigurationRestored =
					previous.sessionID === baseSnapshot.session.id && previous.composerConfigurationRestored;
				const acknowledgedTurnNowVisible =
					previous.pendingTurnID !== undefined && baseSnapshot.turns.some(turn => turn.id === previous.pendingTurnID);
				const acknowledgedExecutionNowVisible =
					previous.pendingExecutionID !== undefined &&
					snapshot.workflow.executions.some(execution => execution.id === previous.pendingExecutionID);

				return {
					...previous,
					sessionSnapshot: baseSnapshot,
					workflowSessionSnapshot: snapshot,
					activeTurnID: activeTurn?.id,
					activeExecutionID: snapshot.foregroundExecutionID,
					sessionLifecycle: lifecycleFromSnapshot(snapshot),
					conversation,
					isLoaded: true,
					isHydrating: composerConfigurationRestored ? previous.isHydrating : true,
					composerConfigurationRestored,
					isPersisted: true,
					isBusy:
						Boolean(previous.pendingAdmission) ||
						(previous.pendingExecutionID !== undefined && !acknowledgedExecutionNowVisible) ||
						sessionTurnIsActive(activeTurn) ||
						foregroundExecutionIsActive,
					pendingTurnID: acknowledgedTurnNowVisible ? undefined : previous.pendingTurnID,
					pendingExecutionID: acknowledgedExecutionNowVisible ? undefined : previous.pendingExecutionID,
					pendingTitle: pendingTitleAcknowledged ? undefined : pendingTitle,
					runtimeError: undefined,
				};
			});

			maybeAutomaticallyRenameSession(
				tabId,
				baseSnapshot,
				projectedConversation,
				snapshot.presentation.executions[0]?.workflow?.workflowName
			);
		},
		[maybeAutomaticallyRenameSession, updateTab]
	);

	const applyUnavailableSessionRead = useCallback(
		(tabId: string, sessionID: string, read: UnifiedSessionReadResult) => {
			const lifecycle = lifecycleFromReadState(read.state);
			const message = sessionReadMessage(read);
			const closingOrInitializing =
				read.state === UnifiedSessionReadState.Closing || read.state === UnifiedSessionReadState.Initializing;

			if (read.state === UnifiedSessionReadState.Deleted) {
				removeWorkflowSessionComposerViewDraftsForSession(sessionID);
			}

			updateTab(tabId, previous => {
				if (previous.sessionID !== sessionID) {
					return previous;
				}

				return {
					...previous,
					sessionLifecycle: lifecycle,
					isLoaded: true,
					isHydrating: false,
					isBusy: closingOrInitializing,
					composerConfigurationRestored: false,
					runtimeError: closingOrInitializing ? undefined : message,
					runtimeNotice: closingOrInitializing ? message : undefined,
					...(read.state === UnifiedSessionReadState.Deleted || read.state === UnifiedSessionReadState.Unavailable
						? {
								pendingAdmission: undefined,
								pendingExecutionID: undefined,
								pendingTurnID: undefined,
							}
						: {}),
				};
			});
		},
		[updateTab]
	);

	const ensureSessionObserver = useCallback(
		(tabId: string, sessionID: string) => {
			const existing = sessionObserverByTabRef.current.get(tabId);
			if (existing?.sessionID === sessionID) {
				return;
			}
			if (existing) {
				existing.unsubscribe();
				sessionObserverByTabRef.current.delete(tabId);
			}

			const unsubscribe = workflowSessionManagementAPI.observeSession(sessionID, observation => {
				if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Snapshot && observation.snapshot) {
					applySessionSnapshot(tabId, observation.snapshot);
				} else if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Error) {
					updateTab(tabId, tab => ({
						...tab,
						runtimeError:
							observation.error instanceof Error ? observation.error.message : 'Session snapshot refresh failed.',
					}));
				} else if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Deleted) {
					removeWorkflowSessionComposerViewDraftsForSession(sessionID);
					updateTab(tabId, tab => ({
						...tab,
						sessionLifecycle: UIWorkflowSessionViewLifecycle.Deleted,
						isBusy: false,
						isHydrating: false,
						runtimeError: 'This conversation was deleted.',
					}));
				} else if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Unavailable) {
					updateTab(tabId, tab => ({
						...tab,
						sessionLifecycle: UIWorkflowSessionViewLifecycle.Unavailable,
						isBusy: false,
						isHydrating: false,
						runtimeError: 'This conversation is unavailable.',
					}));
				} else if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Initializing) {
					updateTab(tabId, tab => ({
						...tab,
						sessionLifecycle: UIWorkflowSessionViewLifecycle.Initializing,
						isBusy: true,
						isHydrating: false,
						runtimeNotice: observation.message ?? 'This conversation is still being initialized.',
					}));
				} else if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Closing) {
					updateTab(tabId, tab => ({
						...tab,
						sessionLifecycle: UIWorkflowSessionViewLifecycle.Closing,
						isBusy: true,
						isHydrating: false,
						runtimeNotice: observation.message ?? 'This conversation is closing.',
					}));
				}
			});

			sessionObserverByTabRef.current.set(tabId, {
				sessionID,
				unsubscribe,
			});
		},
		[applySessionSnapshot, updateTab]
	);

	const ensureTabLoaded = useCallback(
		(tabId: string): Promise<void> => {
			const tab = tabsRef.current.find(current => current.tabId === tabId);
			if (!tab?.sessionID) {
				return Promise.resolve();
			}
			if (tab.isLoaded && tab.sessionSnapshot && tab.composerConfigurationRestored) {
				return Promise.resolve();
			}

			const existing = hydratePromiseByTabRef.current.get(tabId);
			if (existing) {
				return existing;
			}

			ensureSessionObserver(tabId, tab.sessionID);
			updateTab(tabId, previous => ({
				...previous,
				isHydrating: true,
			}));

			const sessionID = tab.sessionID;
			const loadVersion = beginTabLoad(tabId);
			const load = (async () => {
				try {
					const currentTab = tabsRef.current.find(candidate => candidate.tabId === tabId);
					const cachedSnapshot = currentTab?.sessionID === sessionID ? currentTab.workflowSessionSnapshot : undefined;
					let snapshot = cachedSnapshot;

					if (!snapshot) {
						const read = await workflowSessionManagementAPI.getSessionReadResult(sessionID);
						if (!read.snapshot) {
							if (isTabLoadCurrent(tabId, loadVersion)) {
								applyUnavailableSessionRead(tabId, sessionID, read);
							}
							return;
						}
						snapshot = read.snapshot;
					}

					if (!isTabLoadCurrent(tabId, loadVersion)) {
						return;
					}

					applySessionSnapshot(tabId, snapshot);

					const area = conversationAreaRef.current;
					if (!area) {
						return;
					}

					await area.restoreComposerFromSessionConfiguration(tabId, snapshot.base.session.defaults);

					if (!isTabLoadCurrent(tabId, loadVersion)) {
						return;
					}

					updateTab(tabId, previous => {
						if (previous.sessionID !== snapshot.base.session.id) {
							return previous;
						}

						return {
							...previous,
							isLoaded: true,
							isHydrating: false,
							composerConfigurationRestored: true,
							isBusy: workflowSnapshotHasActiveWork(snapshot),
						};
					});
				} catch (tabError) {
					if (!isTabLoadCurrent(tabId, loadVersion)) {
						return;
					}
					updateTab(tabId, previous => ({
						...previous,
						isLoaded: true,
						isHydrating: false,
						composerConfigurationRestored: false,
						runtimeError: tabError instanceof Error ? tabError.message : 'Failed to load Session snapshot.',
					}));
				}
			})().finally(() => {
				if (hydratePromiseByTabRef.current.get(tabId) === load) {
					hydratePromiseByTabRef.current.delete(tabId);
				}
			});

			hydratePromiseByTabRef.current.set(tabId, load);
			return load;
		},
		[
			applySessionSnapshot,
			applyUnavailableSessionRead,
			beginTabLoad,
			conversationAreaRef,
			ensureSessionObserver,
			isTabLoadCurrent,
			updateTab,
		]
	);

	useEffect(() => {
		for (const tab of tabs) {
			if (tab.sessionID) {
				// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
				ensureSessionObserver(tab.tabId, tab.sessionID);
			}
		}

		for (const [tabId, observer] of sessionObserverByTabRef.current.entries()) {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			if (tab?.sessionID === observer.sessionID) {
				continue;
			}
			observer.unsubscribe();
			sessionObserverByTabRef.current.delete(tabId);
		}
	}, [ensureSessionObserver, tabs]);

	useEffect(() => {
		const sessionObservers = sessionObserverByTabRef.current;

		return () => {
			for (const unsubscribe of sessionObservers.values()) {
				unsubscribe.unsubscribe();
			}
			sessionObservers.clear();
		};
	}, []);

	useEffect(() => {
		const refreshAttachedSessions = () => {
			if (document.visibilityState === 'hidden') {
				return;
			}

			for (const tab of tabsRef.current) {
				if (!tab.sessionID || tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Deleted) {
					continue;
				}

				void workflowSessionManagementAPI
					.getSessionReadResult(tab.sessionID)
					.then(read => {
						if (read.snapshot) {
							applySessionSnapshot(tab.tabId, read.snapshot);
							return;
						}

						applyUnavailableSessionRead(tab.tabId, tab.sessionID ?? '', read);
					})
					.catch(() => {
						// Observation failures retain the last readable state.
					});
			}
		};

		window.addEventListener('focus', refreshAttachedSessions);
		document.addEventListener('visibilitychange', refreshAttachedSessions);

		return () => {
			window.removeEventListener('focus', refreshAttachedSessions);
			document.removeEventListener('visibilitychange', refreshAttachedSessions);
		};
	}, [applySessionSnapshot, applyUnavailableSessionRead]);

	useEffect(() => {
		const active = tabs.find(tab => tab.tabId === selectedTabId);
		if (!active || active.isBusy || active.isHydrating || !active.isLoaded) {
			return;
		}

		const scratch = tabs.find(t => {
			return isScratchTab(t);
		});
		if (!scratch || mountedInputTabIds.has(scratch.tabId)) {
			return;
		}

		return scheduleIdleWork(() => {
			if (!controllerAliveRef.current) {
				return;
			}
			const latestScratch = tabsRef.current.find(isScratchTab);
			if (!latestScratch || latestScratch.tabId !== scratch.tabId) {
				return;
			}
			const latestActive = tabsRef.current.find(tab => tab.tabId === selectedTabIdRef.current);
			if (!latestActive || latestActive.isBusy || latestActive.isHydrating || !latestActive.isLoaded) {
				return;
			}
			markInputMounted(scratch.tabId);
		});
	}, [markInputMounted, mountedInputTabIds, selectedTabId, tabs]);

	useEffect(() => {
		touchTab(selectedTabId);
	}, [selectedTabId, touchTab]);

	const persistNow = useCallback(() => {
		const tabsSnapshot = tabsRef.current.slice(0, MAX_TABS);

		const scrollObj: Record<string, number> = {
			...scrollTopSnapshotRef.current,
			...conversationAreaRef.current?.getScrollTopByTabSnapshot(),
		};
		scrollTopSnapshotRef.current = scrollObj;

		const lruObj: Record<string, number> = {};
		for (const [key, value] of lastActivatedAtRef.current.entries()) {
			lruObj[key] = value;
		}

		writePersistedChatsPageState({
			v: 1,
			selectedTabId: selectedTabIdRef.current,
			tabs: tabsSnapshot.map(tab => ({
				tabId: tab.tabId,
				sessionID: tab.sessionID,
				title: tab.conversation.title,
				manualTitleLocked: tab.manualTitleLocked,
			})),
			scrollTopByTab: scrollObj,
			lastActivatedAtByTab: lruObj,
		});
	}, [conversationAreaRef]);

	useEffect(() => {
		persistNowRef.current = persistNow;
	}, [persistNow]);

	const persistTimerRef = useRef<number | null>(null);

	const schedulePersist = useCallback(() => {
		if (persistTimerRef.current !== null) {
			window.clearTimeout(persistTimerRef.current);
		}

		persistTimerRef.current = window.setTimeout(() => {
			persistTimerRef.current = null;
			persistNow();
		}, 250);
	}, [persistNow]);

	useEffect(() => {
		schedulePersistRef.current = schedulePersist;
	}, [schedulePersist]);

	useEffect(() => {
		schedulePersist();
	}, [schedulePersist, selectedTabId]);

	useEffect(() => {
		return () => {
			if (persistTimerRef.current !== null) {
				window.clearTimeout(persistTimerRef.current);
			}
		};
	}, []);

	useEffect(() => {
		const onPageHide = () => {
			persistNow();
		};

		const onVisibilityChange = () => {
			if (document.visibilityState === 'hidden') {
				persistNow();
			}
		};

		window.addEventListener('pagehide', onPageHide);
		document.addEventListener('visibilitychange', onVisibilityChange);

		return () => {
			window.removeEventListener('pagehide', onPageHide);
			document.removeEventListener('visibilitychange', onVisibilityChange);
		};
	}, [persistNow]);

	useEffect(() => {
		return () => {
			persistNow();
		};
	}, [persistNow]);

	const getOrCreateScratchTabForStarter = useCallback((): string => {
		const scratch = tabsRef.current.find(isScratchTab);
		if (scratch) {
			return scratch.tabId;
		}

		const nextScratch = createEmptyTab();
		touchTab(nextScratch.tabId);
		const normalizedTabs = normalizeAndCommitTabs([...tabsRef.current, nextScratch], nextScratch.tabId);

		return normalizedTabs.some(tab => tab.tabId === nextScratch.tabId)
			? nextScratch.tabId
			: (normalizedTabs.find(t => isScratchTab(t))?.tabId ?? '');
	}, [normalizeAndCommitTabs, touchTab]);

	const preloadWorkflowStarter = useCallback(
		async (starter: ChatWorkflowStarter): Promise<boolean> => {
			const targetId = getOrCreateScratchTabForStarter();
			if (!targetId) {
				return false;
			}

			selectTab(targetId);

			await new Promise<void>(resolve => {
				requestAnimationFrame(() => {
					resolve();
				});
			});
			if (!controllerAliveRef.current) {
				return false;
			}

			const applied = await conversationAreaRef.current?.applyWorkflowStarter(targetId, starter);
			if (applied) {
				conversationAreaRef.current?.focusInput(targetId);
			}
			return Boolean(applied);
		},
		[conversationAreaRef, getOrCreateScratchTabForStarter, selectTab]
	);

	const openNewTab = useCallback(() => {
		const scratch = tabsRef.current.find(isScratchTab) ?? null;
		const targetId = scratch?.tabId ?? selectedTabIdRef.current;
		if (!targetId) {
			return;
		}

		selectTab(targetId);

		requestAnimationFrame(() => {
			const area = conversationAreaRef.current;
			if (!area) {
				return;
			}

			const resetPromise = area.resetComposerForNewConversation(targetId);
			area.focusInput(targetId);
			void resetPromise.catch((error: unknown) => {
				console.error('Failed to reset composer for new conversation:', error);
			});
		});
	}, [conversationAreaRef, selectTab]);

	const closeTab = useCallback(
		(tabId: string) => {
			const current = tabsRef.current;
			const idx = current.findIndex(tab => tab.tabId === tabId);
			if (idx === -1) {
				return;
			}

			const wasActive = tabId === selectedTabIdRef.current;

			disposeTabRuntime(tabId);
			scrollTopSnapshotRef.current = omitManyKeys({ ...scrollTopSnapshotRef.current }, [tabId]);

			const baseNextTabs = current.filter(tab => tab.tabId !== tabId);

			const right = current[idx + 1];
			const left = idx > 0 ? current[idx - 1] : undefined;
			const preferredNextSelectedId = wasActive
				? (left && left.tabId !== tabId ? left.tabId : right && right.tabId !== tabId ? right.tabId : '') ||
					baseNextTabs[0]?.tabId ||
					''
				: undefined;

			normalizeAndCommitTabs(baseNextTabs, preferredNextSelectedId);
		},
		[disposeTabRuntime, normalizeAndCommitTabs]
	);

	const cycleTabBy = useCallback(
		(delta: number) => {
			const current = tabsRef.current;
			if (current.length < 2) {
				return;
			}

			const activeId = selectedTabIdRef.current;
			const idx = current.findIndex(tab => tab.tabId === activeId);
			const from = Math.max(idx, 0);
			const nextIndex = (from + delta + current.length) % current.length;
			const nextId = current[nextIndex]?.tabId;
			if (!nextId) {
				return;
			}

			selectTab(nextId);
		},
		[selectTab]
	);

	const selectNextTab = useCallback(() => {
		cycleTabBy(1);
	}, [cycleTabBy]);

	const selectPrevTab = useCallback(() => {
		cycleTabBy(-1);
	}, [cycleTabBy]);

	const renameTabTitle = useCallback(
		(tabId: string, newTitle: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			if (!tab?.sessionID) {
				return;
			}

			const sanitized = sanitizeConversationTitle(newTitle.trim());
			if (!sanitized || sanitized === tab.conversation.title) {
				return;
			}

			const sessionID = tab.sessionID;
			updateTab(tabId, current => ({
				...current,
				conversation: {
					...current.conversation,
					title: sanitized,
					updatedAt: new Date().toISOString(),
				},
				manualTitleLocked: true,
				pendingTitle: {
					title: sanitized,
					previousTitle: current.pendingTitle?.previousTitle ?? current.conversation.title,
				},
				runtimeError: undefined,
			}));

			void workflowSessionManagementAPI
				.renameSession({
					meta: workflowSessionBaseCommandMeta(),
					sessionID,
					title: sanitized,
				})
				.then(receipt => {
					requireAcceptedWorkflowSessionCommand(receipt, 'Rename conversation');
					scheduleSearchRefresh();
				})
				.catch((error: unknown) => {
					const message = error instanceof Error ? error.message : 'The Session title could not be renamed.';

					updateTab(tabId, current => {
						if (current.sessionID !== sessionID || current.pendingTitle?.title !== sanitized) {
							return current;
						}

						return {
							...current,
							conversation: {
								...current.conversation,
								title: current.pendingTitle.previousTitle,
							},
							pendingTitle: undefined,
							runtimeError: `Rename failed: ${message}`,
						};
					});
				});
		},
		[scheduleSearchRefresh, updateTab]
	);

	const loadConversationIntoTab = useCallback(
		async (tabId: string, item: SessionListItem) => {
			const loadVersion = beginTabLoad(tabId);
			conversationAreaRef.current?.hideComposer(tabId);

			updateTab(tabId, tab => ({
				...tab,
				sessionID: item.id,
				conversation: {
					...tab.conversation,
					id: item.id,
					title: workflowSessionTitle(item.title),
				},
				sessionSnapshot: undefined,
				workflowSessionSnapshot: undefined,
				activeTurnID: undefined,
				activeExecutionID: undefined,
				pendingTurnID: undefined,
				pendingExecutionID: undefined,
				sessionLifecycle: UIWorkflowSessionViewLifecycle.Initializing,
				isPersisted: true,
				manualTitleLocked: false,
				pendingTitle: undefined,
				isHydrating: true,
				isBusy: false,
				editingMessageId: null,
				isLoaded: false,
				composerConfigurationRestored: false,
				runtimeError: undefined,
				runtimeNotice: undefined,
			}));
			ensureSessionObserver(tabId, item.id);

			try {
				const read = await workflowSessionManagementAPI.getSessionReadResult(item.id);
				if (!isTabLoadCurrent(tabId, loadVersion)) {
					return;
				}

				if (!read.snapshot) {
					applyUnavailableSessionRead(tabId, item.id, read);
					return;
				}

				const selectedChat = read.snapshot;
				const baseSnapshot = selectedChat.base;
				conversationAreaRef.current?.resetScrollToTop(tabId);
				applySessionSnapshot(tabId, selectedChat);

				await yieldUntilAfterNextPaint();
				if (!isTabLoadCurrent(tabId, loadVersion)) {
					return;
				}

				await conversationAreaRef.current?.restoreComposerFromSessionConfiguration(
					tabId,
					baseSnapshot.session.defaults
				);

				updateTab(tabId, tab => ({
					...tab,
					isPersisted: true,
					editingMessageId: null,
					isBusy: workflowSnapshotHasActiveWork(selectedChat),
					isLoaded: true,
					isHydrating: false,
					composerConfigurationRestored: true,
				}));
			} catch (error) {
				if (!isTabLoadCurrent(tabId, loadVersion)) {
					return;
				}

				console.error(error);
				updateTab(tabId, tab => ({
					...tab,
					isLoaded: true,
					isHydrating: false,
					isBusy: false,
					composerConfigurationRestored: false,
					runtimeError: error instanceof Error ? error.message : 'Failed to load the conversation.',
				}));
			}
		},
		[
			applySessionSnapshot,
			applyUnavailableSessionRead,
			beginTabLoad,
			conversationAreaRef,
			ensureSessionObserver,
			isTabLoadCurrent,
			updateTab,
		]
	);

	const handleSelectSession = useCallback(
		async (item: SessionListItem) => {
			const alreadyOpen = tabsRef.current.find(tab => tab.sessionID === item.id);
			if (alreadyOpen) {
				selectTab(alreadyOpen.tabId);
				void ensureTabLoaded(alreadyOpen.tabId);
				return;
			}

			const scratch = tabsRef.current.find(isScratchTab);
			const targetId = scratch?.tabId ?? selectedTabIdRef.current;
			if (!targetId) {
				return;
			}

			selectTab(targetId);
			await loadConversationIntoTab(targetId, item);
		},
		[ensureTabLoaded, loadConversationIntoTab, selectTab]
	);

	const openSessionForMCPAppMessage = useCallback(
		async (sessionID: string): Promise<string | null> => {
			if (!sessionID.trim()) {
				return null;
			}

			const existing = tabsRef.current.find(tab => tab.sessionID === sessionID);
			if (existing) {
				selectTab(existing.tabId);
				await ensureTabLoaded(existing.tabId);
				requestAnimationFrame(() => {
					conversationAreaRef.current?.focusInput(existing.tabId);
				});
				return existing.tabId;
			}

			try {
				const read = await workflowSessionManagementAPI.getSessionReadResult(sessionID);
				if (!read.snapshot) {
					return null;
				}
				const snapshot = read.snapshot;
				const baseSnapshot = snapshot.base;
				const targetId = getOrCreateScratchTabForStarter();

				if (!targetId) {
					return null;
				}

				selectTab(targetId);
				await loadConversationIntoTab(targetId, {
					id: baseSnapshot.session.id,
					title: baseSnapshot.session.title || workflowSessionLabels.singular,
					updatedAt: baseSnapshot.session.updatedAt,
					createdAt: baseSnapshot.session.createdAt,
					revision: baseSnapshot.session.revision,
					turnCount: baseSnapshot.turns.length,
				});

				const loaded = tabsRef.current.find(tab => tab.tabId === targetId && tab.sessionID === baseSnapshot.session.id);
				if (!loaded) {
					return null;
				}

				requestAnimationFrame(() => {
					conversationAreaRef.current?.focusInput(targetId);
				});
				return targetId;
			} catch (error) {
				console.error('Failed to open owning Session for MCP App draft:', error);
				return null;
			}
		},
		[conversationAreaRef, ensureTabLoaded, getOrCreateScratchTabForStarter, loadConversationIntoTab, selectTab]
	);

	useEffect(() => {
		void ensureTabLoaded(selectedTabId);
	}, [ensureTabLoaded, selectedTabId]);

	const [shortcutConfig] = useState<ShortcutConfig>(defaultShortcutConfig);

	useChatShortcuts({
		config: shortcutConfig,
		isBusy: false,
		handlers: {
			newChat: () => {
				openNewTab();
			},
			closeChat: () => {
				closeTab(selectedTabIdRef.current);
			},
			nextChat: () => {
				selectNextTab();
			},
			previousChat: () => {
				selectPrevTab();
			},
			focusSearch: () => {
				searchRef.current?.focusInput();
			},
			focusInput: () => {
				conversationAreaRef.current?.focusInput(selectedTabIdRef.current);
			},
			insertTemplate: () => {
				conversationAreaRef.current?.openTemplateMenu(selectedTabIdRef.current);
			},
			insertTool: () => {
				conversationAreaRef.current?.openToolMenu(selectedTabIdRef.current);
			},
			insertAttachment: () => {
				conversationAreaRef.current?.openAttachmentMenu(selectedTabIdRef.current);
			},
			insertSystemPrompt: () => {
				conversationAreaRef.current?.openSystemPromptMenu(selectedTabIdRef.current);
			},
			attachSkills: () => {
				conversationAreaRef.current?.openSkillsMenu(selectedTabIdRef.current);
			},
			attachMCP: () => {
				conversationAreaRef.current?.openMCPMenu(selectedTabIdRef.current);
			},
			stopResponse: () => {
				conversationAreaRef.current?.requestStopResponse(selectedTabIdRef.current);
			},
		},
	});

	const getConversationForExport = useCallback(async (): Promise<string> => {
		const tab = tabsRef.current.find(current => current.tabId === selectedTabIdRef.current);
		if (!tab) {
			return JSON.stringify(null, null, 2);
		}
		if (!tab.sessionID) {
			return JSON.stringify(null, null, 2);
		}
		const session = await workflowSessionManagementAPI.exportSemanticSession(tab.sessionID);
		return JSON.stringify(session, null, 2);
	}, []);

	const tabBarItems = useMemo(
		() =>
			tabs.map(tab => ({
				tabId: tab.tabId,
				title: tab.conversation.title,
				isBusy: tab.isBusy || tab.isHydrating,
				isEmpty: tab.conversation.messages.length === 0,
				renameEnabled:
					Boolean(tab.sessionID) &&
					!tab.isHydrating &&
					tab.sessionLifecycle !== UIWorkflowSessionViewLifecycle.Deleted &&
					tab.sessionLifecycle !== UIWorkflowSessionViewLifecycle.Unavailable,
			})),
		[tabs]
	);

	return {
		tabStore,
		tabs,
		selectedTabId,
		mountedInputTabIds,
		initialScrollTopByTab: initialModel.scrollTopByTab,
		shortcutConfig,
		updateTab,
		selectTab,
		openNewTab,
		closeTab,
		renameTabTitle,
		handleSelectSession,
		getConversationForExport,
		tabBarItems,
		openConversationIds,
		searchRefreshKey,
		openSessionForMCPAppMessage,
		maxTabs: MAX_TABS,
		preloadWorkflowStarter,
	};
}
