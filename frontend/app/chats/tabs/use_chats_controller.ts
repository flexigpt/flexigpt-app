import type { RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { useWorkspaceTabs } from '@/appsdk/app/components/tabs/use_workspace_tabs';

import { RoleEnum } from '@/appsdk/models/spec/inference';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import { SessionTurnState, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import { DEFAULT_SESSION_OWNER } from '@/appsdk/sessions/spec/base_core';
import { UIWorkflowSessionViewLifecycle } from '@/appsdk/sessions/spec/ui_workflow';
import { WorkflowExecutionOutcomeKind } from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeStore, SessionRuntimeView } from '@/appsdk/sessions/lib/session_runtime_store';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { SessionRuntimeConnection } from '@/appsdk/sessions/lib/session_runtime_connection';
import type { SessionSearchHandle } from '@/appsdk/sessions/components/search/session_search_types';

import type { ConversationAreaHandle } from '@/chats/conversation/conversation_area';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type { ShortcutConfig } from '@/chats/lib/keyboard_shortcuts';
import type { ChatTabState, PendingInitialResponse } from '@/chats/tabs/tabs_model';
import { defaultShortcutConfig, useChatShortcuts } from '@/chats/lib/keyboard_shortcuts';
import {
	chatTabsPolicy,
	isScratchTab,
	MAX_TABS,
	pendingChatSubmissionExpectsDurableMessage,
	pendingChatSubmissionIsAcknowledged,
	sanitizeConversationTitle,
} from '@/chats/tabs/tabs_model';
import { chatTabsPersistence, removeRetiredChatTabStorage } from '@/chats/tabs/tabs_persistence';
import { workflowSessionLabels, workflowSessionTitle } from '@/chats/workflowsession/session_labels';

interface UseChatsControllerArgs {
	conversationAreaRef: RefObject<ConversationAreaHandle | null>;
	searchRef: RefObject<SessionSearchHandle | null>;
}

function lifecycle(view: SessionRuntimeView): UIWorkflowSessionViewLifecycle {
	switch (view.readState) {
		case UnifiedSessionReadState.Deleted:
			return UIWorkflowSessionViewLifecycle.Deleted;
		case UnifiedSessionReadState.Unavailable:
			return UIWorkflowSessionViewLifecycle.Unavailable;
		case UnifiedSessionReadState.Closing:
			return UIWorkflowSessionViewLifecycle.Closing;
		case UnifiedSessionReadState.Initializing:
			return UIWorkflowSessionViewLifecycle.Initializing;
		default:
			return view.closing ? UIWorkflowSessionViewLifecycle.Closing : UIWorkflowSessionViewLifecycle.Ready;
	}
}

const CHAT_OWNER_MISMATCH_MESSAGE = 'This conversation belongs to another application.';

function isChatSessionOwner(owner: SessionRuntimeView['owner']): boolean {
	return owner === DEFAULT_SESSION_OWNER;
}

async function afterPaint(): Promise<void> {
	if (typeof document === 'undefined' || document.visibilityState === 'hidden') {
		return;
	}
	await new Promise<void>(resolve => {
		requestAnimationFrame(() => {
			setTimeout(resolve, 0);
		});
	});
}

function messageHasVisibleResponseOutput(message: UIConversationMessage | undefined): boolean {
	if (!message) {
		return false;
	}

	return Boolean(
		message.uiContent.trim() ||
		message.error ||
		(message.uiToolCalls?.length ?? 0) > 0 ||
		(message.uiToolOutputs?.length ?? 0) > 0 ||
		(message.uiReasoningContents ?? []).some(
			content =>
				(content.summary ?? []).some(value => /\S/.test(value)) ||
				(content.thinking ?? []).some(value => /\S/.test(value))
		)
	);
}

function initialResponseHasStarted(
	store: SessionRuntimeStore,
	view: SessionRuntimeView,
	pending: PendingInitialResponse
): boolean {
	if (!pending.expectedExecutionID) {
		return false;
	}

	const execution = view.executions.find(candidate => candidate.executionID === pending.expectedExecutionID);
	if (execution?.outcome) {
		return true;
	}

	return view.responses.some(response => {
		if (response.executionID !== pending.expectedExecutionID) {
			return false;
		}

		if (
			[SessionTurnState.Completed, SessionTurnState.Failed, SessionTurnState.Cancelled].includes(response.state) ||
			Boolean(response.text?.trim() || response.thinking?.trim() || response.error || response.toolCalls?.length)
		) {
			return true;
		}

		return messageHasVisibleResponseOutput(store.getMessageForResponse(response.executionID, response.workItemID));
	});
}

export function useChatsController({ conversationAreaRef, searchRef }: UseChatsControllerArgs) {
	const [initialScrollTopByTab] = useState<Record<string, number>>({});
	const aliveRef = useRef(true);
	const connectionsRef = useRef(new Map<string, SessionRuntimeConnection>());
	const loadsRef = useRef(new Map<string, { sessionID: string; promise: Promise<void> }>());
	const composerRestoreAttemptsRef = useRef(new Map<string, string>());
	const [searchRefreshKey, setSearchRefreshKey] = useState(0);
	const searchRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const lifecycleGenerationRef = useRef(0);
	const deferredRuntimeTeardownRef = useRef<{ generation: number; timer: number } | undefined>(undefined);

	const scheduleSearchRefresh = useCallback(() => {
		clearTimeout(searchRefreshTimerRef.current);
		searchRefreshTimerRef.current = setTimeout(() => {
			if (aliveRef.current) {
				setSearchRefreshKey(current => current + 1);
			}
		}, 250);
	}, []);

	const disposeTabRuntime = useCallback(
		(tabId: string) => {
			connectionsRef.current.get(tabId)?.dispose();
			connectionsRef.current.delete(tabId);
			loadsRef.current.delete(tabId);
			composerRestoreAttemptsRef.current.delete(tabId);
			conversationAreaRef.current?.disposeTabRuntime(tabId);
		},
		[conversationAreaRef]
	);

	const {
		tabs,
		tabsRef,
		selectedTabId,
		selectedTabIdRef,
		visitedTabIds: mountedInputTabIds,
		selectTab,
		openNewTab: activateScratch,
		closeTab,
		cycleTab,
		updateTab,
	} = useWorkspaceTabs<ChatTabState>({
		policy: chatTabsPolicy,
		persistence: chatTabsPersistence,
		onRemove: disposeTabRuntime,
	});

	const rejectNonChatSession = useCallback(
		(tabId: string, sessionID: string) => {
			updateTab(tabId, tab => {
				if (tab.sessionID !== sessionID) {
					return tab;
				}

				return {
					...tab,
					runtimeStore: undefined,
					conversation: { ...tab.conversation, messages: [] },
					activeExecutionID: undefined,
					pendingExecutionID: undefined,
					pendingSubmission: undefined,
					pendingInitialResponse: undefined,
					retainedSubmission: undefined,
					submissionRecovery: undefined,
					isLoaded: true,
					isHydrating: false,
					isBusy: false,
					composerConfigurationRestored: false,
					sessionLifecycle: UIWorkflowSessionViewLifecycle.Unavailable,
					runtimeError: CHAT_OWNER_MISMATCH_MESSAGE,
				};
			});
		},
		[updateTab]
	);

	const prepareSessionRuntimeForTab = useCallback(
		(tabId: string, sessionID: string): SessionRuntimeStore => {
			const existing = connectionsRef.current.get(tabId);
			if (existing?.sessionID === sessionID) {
				return existing.store;
			}
			existing?.dispose();

			const connection = new SessionRuntimeConnection(
				sessionID,
				store => {
					if (!aliveRef.current || connectionsRef.current.get(tabId)?.store !== store) {
						return;
					}
					const view = store.getSnapshot();
					if (view.hydrated && !isChatSessionOwner(view.owner)) {
						rejectNonChatSession(tabId, sessionID);
						return;
					}

					const previous = tabsRef.current.find(tab => tab.tabId === tabId);
					if (previous?.sessionID !== sessionID) {
						return;
					}
					if (
						previous.conversation.title !== view.conversation.title ||
						previous.sessionLifecycle !== lifecycle(view) ||
						previous.conversation.messages.at(-1)?.id !== view.conversation.messages.at(-1)?.id
					) {
						scheduleSearchRefresh();
					}

					updateTab(tabId, tab => {
						if (tab.sessionID !== sessionID) {
							return tab;
						}
						const executionObserved =
							(tab.pendingSubmission?.expectedExecutionID ?? tab.pendingExecutionID) !== undefined &&
							view.executions.some(
								execution =>
									execution.executionID === (tab.pendingSubmission?.expectedExecutionID ?? tab.pendingExecutionID)
							);
						const expectedExecutionID = tab.pendingSubmission?.expectedExecutionID ?? tab.pendingExecutionID;
						const durableMessageObserved = Boolean(
							tab.pendingSubmission &&
							tab.pendingSubmission.stage === 'preparing' &&
							pendingChatSubmissionExpectsDurableMessage(tab.pendingSubmission) &&
							expectedExecutionID &&
							view.conversation.messages
								.slice(Math.max(0, tab.pendingSubmission.authoritativeMessageCount))
								.some(
									message =>
										message.role === RoleEnum.User && store.getExecutionIDForMessage(message.id) === expectedExecutionID
								)
						);
						const acknowledged =
							pendingChatSubmissionIsAcknowledged(tab.pendingSubmission, view.conversation.messages) ||
							durableMessageObserved ||
							Boolean(
								tab.pendingSubmission &&
								tab.pendingSubmission.stage === 'preparing' &&
								!pendingChatSubmissionExpectsDurableMessage(tab.pendingSubmission) &&
								executionObserved
							);
						const pendingSubmission = acknowledged ? undefined : tab.pendingSubmission;
						const pendingTitle = tab.pendingTitle?.title === view.conversation.title ? undefined : tab.pendingTitle;
						const configurationChanged =
							tab.composerConfigurationVersion !== undefined &&
							tab.composerConfigurationVersion !== view.composerConfigurationVersion;
						const terminalExecution = view.executions.find(
							execution => execution.executionID === tab.pendingExecutionID && execution.outcome
						);
						const failedAdmission =
							terminalExecution?.outcome?.kind === WorkflowExecutionOutcomeKind.Failed &&
							pendingSubmission !== undefined;
						const initialResponseObserved =
							tab.pendingInitialResponse !== undefined &&
							initialResponseHasStarted(store, view, tab.pendingInitialResponse);
						const initialResponseFinished =
							initialResponseObserved ||
							view.readState === UnifiedSessionReadState.Deleted ||
							view.readState === UnifiedSessionReadState.Unavailable;
						const pendingInitialResponse =
							failedAdmission || initialResponseFinished ? undefined : tab.pendingInitialResponse;
						return {
							...tab,
							runtimeStore: store,
							conversation: pendingTitle ? { ...view.conversation, title: pendingTitle.title } : view.conversation,
							pendingTitle,
							pendingSubmission: failedAdmission ? undefined : pendingSubmission,
							pendingExecutionID: executionObserved ? undefined : tab.pendingExecutionID,
							pendingInitialResponse,
							activeExecutionID: view.foregroundExecutionID,
							isLoaded: view.hydrated ? true : tab.isLoaded,
							composerConfigurationRestored: configurationChanged ? false : tab.composerConfigurationRestored,
							composerConfigurationVersion:
								tab.composerConfigurationRestored && tab.composerConfigurationVersion === undefined && view.hydrated
									? view.composerConfigurationVersion
									: tab.composerConfigurationVersion,
							runtimeError: failedAdmission ? 'The message could not be completed.' : tab.runtimeError,
							sessionLifecycle: lifecycle(view),
							isBusy:
								view.hasLiveWork ||
								(!failedAdmission && pendingSubmission !== undefined) ||
								Boolean(pendingInitialResponse),
						};
					});
				},
				() => {
					if (!aliveRef.current || connectionsRef.current.get(tabId)?.sessionID !== sessionID) {
						return;
					}
					updateTab(tabId, tab =>
						tab.sessionID === sessionID
							? {
									...tab,
									runtimeError: 'The conversation could not be loaded.',
								}
							: tab
					);
				}
			);
			connectionsRef.current.set(tabId, connection);
			updateTab(tabId, tab => (tab.sessionID === sessionID ? { ...tab, runtimeStore: connection.store } : tab));
			return connection.store;
		},
		[rejectNonChatSession, scheduleSearchRefresh, tabsRef, updateTab]
	);

	const discardPreparedSessionRuntimeForTab = useCallback(
		(tabId: string, sessionID: string) => {
			if (tabsRef.current.find(tab => tab.tabId === tabId)?.sessionID === sessionID) {
				return;
			}
			const connection = connectionsRef.current.get(tabId);
			if (connection?.sessionID === sessionID) {
				connection.dispose();
				connectionsRef.current.delete(tabId);
			}
		},
		[tabsRef]
	);

	const ensureTabLoaded = useCallback(
		(tabId: string): Promise<void> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			if (!tab?.sessionID || !tab.isPersisted) {
				return Promise.resolve();
			}

			const registered = connectionsRef.current.get(tabId);
			const registeredView = registered?.store.getSnapshot();
			if (registered?.sessionID === tab.sessionID && tab.isLoaded && !tab.isHydrating && !registeredView?.hydrated) {
				// The initial read already finished without a usable snapshot.
				// An initialization signal, listener recovery, or explicit user retry owns the next read.
				return Promise.resolve();
			}
			const attemptKey = `${tab.sessionID}:${registeredView?.composerConfigurationVersion ?? 0}`;
			if (
				registered?.sessionID === tab.sessionID &&
				registeredView?.hydrated &&
				tab.isLoaded &&
				!tab.isHydrating &&
				(tab.composerConfigurationRestored || composerRestoreAttemptsRef.current.get(tabId) === attemptKey)
			) {
				return Promise.resolve();
			}

			const pending = loadsRef.current.get(tabId);
			if (pending?.sessionID === tab.sessionID) {
				return pending.promise;
			}

			const sessionID = tab.sessionID;
			const restoreComposer = !tab.composerConfigurationRestored;
			const store = prepareSessionRuntimeForTab(tabId, sessionID);
			const connection = connectionsRef.current.get(tabId);
			if (!connection) {
				return Promise.reject(new Error('The conversation runtime is unavailable.'));
			}
			const current = () =>
				aliveRef.current &&
				connectionsRef.current.get(tabId) === connection &&
				tabsRef.current.some(candidate => candidate.tabId === tabId && candidate.sessionID === sessionID);

			updateTab(tabId, previous => ({ ...previous, isHydrating: true }));

			const promise = (async () => {
				try {
					const read = await connection.hydrate();
					if (!current()) {
						return;
					}
					if (!read.snapshot) {
						updateTab(tabId, previous => ({
							...previous,
							isLoaded: true,
							isHydrating: false,
							composerConfigurationRestored: false,
							sessionLifecycle: lifecycle(store.getSnapshot()),
							runtimeNotice: undefined,
						}));
						return;
					}

					if (!isChatSessionOwner(store.getSnapshot().owner)) {
						rejectNonChatSession(tabId, sessionID);
						connection.dispose();
						if (connectionsRef.current.get(tabId) === connection) {
							connectionsRef.current.delete(tabId);
						}
						return;
					}

					await afterPaint();
					if (!current()) {
						return;
					}
					if (restoreComposer) {
						const restoreVersion = store.getSnapshot().composerConfigurationVersion;
						composerRestoreAttemptsRef.current.set(tabId, `${sessionID}:${restoreVersion}`);
						const area = conversationAreaRef.current;
						if (!area) {
							throw new Error('The composer is unavailable.');
						}
						await area.restoreComposerFromSessionConfiguration(tabId, store.getSnapshot().composerConfiguration);
						if (current()) {
							updateTab(tabId, previous => ({
								...previous,
								composerConfigurationVersion: restoreVersion,
								composerConfigurationRestored: store.getSnapshot().composerConfigurationVersion === restoreVersion,
							}));
						}
					}
					if (current()) {
						updateTab(tabId, previous => ({
							...previous,
							runtimeStore: store,
							isLoaded: true,
							isHydrating: false,
							composerConfigurationRestored: restoreComposer ? previous.composerConfigurationRestored : true,
							isBusy: store.getSnapshot().hasLiveWork || previous.pendingSubmission !== undefined,
						}));
					}
				} catch {
					if (current()) {
						updateTab(tabId, previous => ({
							...previous,
							isLoaded: true,
							isHydrating: false,
							composerConfigurationRestored: false,
							runtimeError: 'The conversation could not be loaded.',
						}));
					}
				}
			})().finally(() => {
				if (loadsRef.current.get(tabId)?.promise === promise) {
					loadsRef.current.delete(tabId);
				}
			});

			loadsRef.current.set(tabId, { sessionID, promise });
			return promise;
		},
		[conversationAreaRef, prepareSessionRuntimeForTab, rejectNonChatSession, tabsRef, updateTab]
	);

	useEffect(() => {
		removeRetiredChatTabStorage();
		const generation = lifecycleGenerationRef.current + 1;
		lifecycleGenerationRef.current = generation;
		aliveRef.current = true;
		const connections = connectionsRef.current;
		const loads = loadsRef.current;
		const composerRestoreAttempts = composerRestoreAttemptsRef.current;

		const deferredTeardown = deferredRuntimeTeardownRef.current;
		if (deferredTeardown) {
			window.clearTimeout(deferredTeardown.timer);
			deferredRuntimeTeardownRef.current = undefined;
		}

		return () => {
			// React Strict Mode replays effects during initial mounting. Keep
			// the connection alive for one task so the replay reuses the same
			// hydration promise instead of issuing a second initial read.
			aliveRef.current = false;

			const timer = window.setTimeout(() => {
				if (deferredRuntimeTeardownRef.current?.timer === timer) {
					deferredRuntimeTeardownRef.current = undefined;
				}

				if (lifecycleGenerationRef.current !== generation || aliveRef.current) {
					return;
				}

				clearTimeout(searchRefreshTimerRef.current);
				for (const connection of connections.values()) {
					connection.dispose();
				}
				connections.clear();
				loads.clear();
				composerRestoreAttempts.clear();
			}, 0);

			deferredRuntimeTeardownRef.current = {
				generation,
				timer,
			};
		};
	}, []);

	useEffect(() => {
		for (const tab of tabs) {
			if (
				tab.sessionID &&
				tab.isPersisted &&
				(tab.tabId === selectedTabId || tab.isBusy || tab.pendingSubmission || tab.pendingExecutionID)
			) {
				void ensureTabLoaded(tab.tabId);
			}
		}
	}, [ensureTabLoaded, selectedTabId, tabs]);

	const openNewTab = useCallback(() => {
		const tabId = activateScratch();
		requestAnimationFrame(() => {
			if (
				selectedTabIdRef.current !== tabId ||
				!tabsRef.current.some(tab => tab.tabId === tabId && isScratchTab(tab))
			) {
				return;
			}
			void conversationAreaRef.current?.resetComposerForNewConversation(tabId);
			conversationAreaRef.current?.focusInput(tabId);
		});
	}, [activateScratch, conversationAreaRef, selectedTabIdRef, tabsRef]);

	const loadConversationIntoTab = useCallback(
		async (tabId: string, item: SessionListItem) => {
			if (item.owner !== undefined && !isChatSessionOwner(item.owner)) {
				throw new Error(CHAT_OWNER_MISMATCH_MESSAGE);
			}

			connectionsRef.current.get(tabId)?.dispose();
			connectionsRef.current.delete(tabId);
			loadsRef.current.delete(tabId);
			composerRestoreAttemptsRef.current.delete(tabId);
			conversationAreaRef.current?.hideComposer(tabId);
			conversationAreaRef.current?.resetScrollToTop(tabId);
			const reset = conversationAreaRef.current?.resetComposerForNewConversation(tabId);

			updateTab(tabId, tab => ({
				...tab,
				sessionID: item.id,
				runtimeStore: undefined,
				conversation: {
					...tab.conversation,
					id: item.id,
					title: workflowSessionTitle(item.title),
					createdAt: item.createdAt,
					updatedAt: item.updatedAt,
					messages: [],
				},
				activeExecutionID: undefined,
				pendingExecutionID: undefined,
				pendingSubmission: undefined,
				pendingInitialResponse: undefined,
				retainedSubmission: undefined,
				submissionRecovery: undefined,
				pendingTitle: undefined,
				responseStartedAtByMessageID: undefined,
				sessionLifecycle: UIWorkflowSessionViewLifecycle.Initializing,
				isPersisted: true,
				isLoaded: false,
				isHydrating: true,
				isBusy: false,
				composerConfigurationRestored: false,
				composerConfigurationVersion: undefined,
				editingMessageId: null,
				manualTitleLocked: false,
				runtimeError: undefined,
				runtimeNotice: undefined,
				preparationFailure: undefined,
			}));
			await reset;
			await ensureTabLoaded(tabId);
		},
		[conversationAreaRef, ensureTabLoaded, updateTab]
	);

	const handleSelectSession = useCallback(
		async (item: SessionListItem) => {
			const existing = tabsRef.current.find(tab => tab.sessionID === item.id);
			if (existing) {
				selectTab(existing.tabId);
				await ensureTabLoaded(existing.tabId);
				return;
			}
			const tabId = activateScratch();
			await loadConversationIntoTab(tabId, item);
		},
		[activateScratch, ensureTabLoaded, loadConversationIntoTab, selectTab, tabsRef]
	);

	const openSessionForMCPAppMessage = useCallback(
		async (sessionID: string): Promise<string | null> => {
			if (!sessionID.trim()) {
				return null;
			}
			const existing = tabsRef.current.find(tab => tab.sessionID === sessionID);
			const tabId = existing?.tabId ?? activateScratch();
			if (existing) {
				selectTab(tabId);
				await ensureTabLoaded(tabId);
			} else {
				// These are temporary display fields. Hydration supplies all facts.
				await loadConversationIntoTab(tabId, {
					id: sessionID,
					revision: 0,
					title: workflowSessionLabels.singular,
					createdAt: '',
					updatedAt: '',
					turnCount: 0,
				});
			}
			const loaded = tabsRef.current.find(tab => tab.tabId === tabId);
			return loaded?.runtimeStore?.getSnapshot().hydrated ? tabId : null;
		},
		[activateScratch, ensureTabLoaded, loadConversationIntoTab, selectTab, tabsRef]
	);

	const preloadWorkflowStarter = useCallback(
		async (starter: ChatWorkflowStarter) => {
			const tabId = activateScratch();
			await afterPaint();
			const applied = await conversationAreaRef.current?.applyWorkflowStarter(tabId, starter);
			if (applied) {
				conversationAreaRef.current?.focusInput(tabId);
			}
			return applied ?? false;
		},
		[activateScratch, conversationAreaRef]
	);

	const renameTabTitle = useCallback(
		(tabId: string, raw: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			const title = sanitizeConversationTitle(raw);
			if (!tab?.sessionID || !title || title === tab.conversation.title) {
				return;
			}
			const sessionID = tab.sessionID;
			updateTab(tabId, previous => ({
				...previous,
				conversation: { ...previous.conversation, title },
				manualTitleLocked: true,
				pendingTitle: { title, previousTitle: previous.conversation.title },
			}));
			void runRuntimeCommand(
				sessionID,
				`rename:${title}`,
				id => ({ meta: { id }, sessionID, title }),
				command => workflowSessionAppAPI.renameSession(command),
				'Rename conversation'
			)
				.then(scheduleSearchRefresh)
				.catch(() => {
					updateTab(tabId, previous =>
						previous.sessionID === sessionID && previous.pendingTitle?.title === title
							? {
									...previous,
									conversation: {
										...previous.conversation,
										title: previous.pendingTitle.previousTitle,
									},
									pendingTitle: undefined,
									runtimeError: 'The conversation could not be renamed.',
								}
							: previous
					);
				});
		},
		[scheduleSearchRefresh, tabsRef, updateTab]
	);

	const [shortcutConfig] = useState<ShortcutConfig>(defaultShortcutConfig);

	useChatShortcuts({
		config: shortcutConfig,
		isBusy: false,
		handlers: {
			newChat: openNewTab,
			closeChat: () => {
				closeTab(selectedTabIdRef.current);
			},
			nextChat: () => {
				cycleTab(1);
			},
			previousChat: () => {
				cycleTab(-1);
			},
			focusSearch: () => searchRef.current?.focusInput(),
			focusInput: () => conversationAreaRef.current?.focusInput(selectedTabIdRef.current),
			insertTemplate: () => conversationAreaRef.current?.openTemplateMenu(selectedTabIdRef.current),
			insertTool: () => conversationAreaRef.current?.openToolMenu(selectedTabIdRef.current),
			insertAttachment: () => conversationAreaRef.current?.openAttachmentMenu(selectedTabIdRef.current),
			insertSystemPrompt: () => conversationAreaRef.current?.openSystemPromptMenu(selectedTabIdRef.current),
			attachSkills: () => conversationAreaRef.current?.openSkillsMenu(selectedTabIdRef.current),
			attachMCP: () => conversationAreaRef.current?.openMCPMenu(selectedTabIdRef.current),
			stopResponse: () => conversationAreaRef.current?.requestStopResponse(selectedTabIdRef.current),
		},
	});

	const getConversationForExport = useCallback(async (): Promise<string> => {
		const tab = tabsRef.current.find(candidate => candidate.tabId === selectedTabIdRef.current);

		if (!tab?.sessionID) {
			return 'null';
		}

		return workflowSessionAppAPI.exportSemanticSession(tab.sessionID);
	}, [selectedTabIdRef, tabsRef]);

	const sessionIDsJSON = JSON.stringify(tabs.flatMap(tab => (tab.sessionID ? [tab.sessionID] : [])));
	const openConversationIds = useMemo(() => JSON.parse(sessionIDsJSON) as string[], [sessionIDsJSON]);
	const tabBarItems = useMemo(
		() =>
			tabs.map(tab => ({
				tabId: tab.tabId,
				title: tab.conversation.title,
				isBusy: tab.isBusy || tab.isHydrating,
				renameEnabled:
					Boolean(tab.sessionID) &&
					!tab.isHydrating &&
					tab.sessionLifecycle !== UIWorkflowSessionViewLifecycle.Deleted &&
					tab.sessionLifecycle !== UIWorkflowSessionViewLifecycle.Unavailable,
			})),
		[tabs]
	);

	return {
		tabs,
		tabsRef,
		selectedTabId,
		mountedInputTabIds,
		initialScrollTopByTab,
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
		openSessionForMCPAppMessage,
		searchRefreshKey,
		maxTabs: MAX_TABS,
		preloadWorkflowStarter,
		prepareSessionRuntimeForTab,
		discardPreparedSessionRuntimeForTab,
	};
}
