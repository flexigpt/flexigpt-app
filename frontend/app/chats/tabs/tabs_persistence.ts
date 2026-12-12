import { UIWorkflowSessionViewLifecycle } from '@/spec/session/ui_workflow';

import type { ChatTabState } from '@/chats/tabs/tabs_model';
import { createEmptyTab, initConversation, MAX_TABS } from '@/chats/tabs/tabs_model';

const CHAT_TABS_PERSIST_KEY = 'app.workflowsession.tabs.v1';
const RETIRED_WORKFLOW_SESSION_VIEW_STATE_KEY = 'app.workflowsession.view-state.v1';

function canUseStorage(): boolean {
	return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function removeRetiredWorkflowSessionViewState(): void {
	try {
		localStorage.removeItem(RETIRED_WORKFLOW_SESSION_VIEW_STATE_KEY);
	} catch {
		// Tab persistence remains available when this cleanup cannot run.
	}
}

interface PersistedWorkflowSessionTabState {
	tabId: string;
	sessionID?: string;
	title: string;
	manualTitleLocked: boolean;
}

interface PersistedWorkflowSessionPageState {
	v: 1;
	selectedTabId: string;
	tabs: PersistedWorkflowSessionTabState[];
	scrollTopByTab?: Record<string, number>;
	lastActivatedAtByTab?: Record<string, number>;
}

export interface InitialChatsModel {
	restoredFromStorage: boolean;
	selectedTabId: string;
	tabs: ChatTabState[];
	scrollTopByTab: Record<string, number>;
	lastActivatedAtByTab: Record<string, number>;
}

function readPersistedChatsPageState(): PersistedWorkflowSessionPageState | null {
	if (!canUseStorage()) {
		return null;
	}

	removeRetiredWorkflowSessionViewState();

	try {
		const raw = localStorage.getItem(CHAT_TABS_PERSIST_KEY);
		if (!raw) {
			return null;
		}

		const parsed = JSON.parse(raw) as PersistedWorkflowSessionPageState;
		if (!parsed || parsed.v !== 1) {
			return null;
		}
		if (!Array.isArray(parsed.tabs)) {
			return null;
		}

		return parsed;
	} catch {
		return null;
	}
}

export function writePersistedChatsPageState(state: PersistedWorkflowSessionPageState): void {
	if (!canUseStorage()) {
		return;
	}

	try {
		localStorage.setItem(CHAT_TABS_PERSIST_KEY, JSON.stringify(state));
	} catch {
		// ignore
	}
}

export function buildInitialChatsModel(): InitialChatsModel {
	const persisted = readPersistedChatsPageState();

	if (!persisted) {
		const tab = createEmptyTab();
		return {
			restoredFromStorage: false,
			selectedTabId: tab.tabId,
			tabs: [tab],
			scrollTopByTab: {},
			lastActivatedAtByTab: {},
		};
	}

	const seen = new Set<string>();
	const sanitizedTabs = persisted.tabs
		.filter(tab => {
			if (!tab?.tabId || typeof tab.tabId !== 'string') {
				return false;
			}
			if (seen.has(tab.tabId)) {
				return false;
			}
			seen.add(tab.tabId);
			return true;
		})
		.slice(0, MAX_TABS);

	const tabs: ChatTabState[] = sanitizedTabs.map(tab => {
		const conversation = initConversation();
		if (tab.sessionID) {
			conversation.id = tab.sessionID;
		}
		conversation.title = tab.title || conversation.title;
		conversation.messages = [];

		return {
			tabId: tab.tabId,
			conversation,
			sessionID: tab.sessionID,
			isLoaded: !tab.sessionID,
			isBusy: false,
			sessionLifecycle: tab.sessionID ? UIWorkflowSessionViewLifecycle.Ready : UIWorkflowSessionViewLifecycle.Draft,
			isHydrating: false,
			composerConfigurationRestored: !tab.sessionID,
			isPersisted: Boolean(tab.sessionID),
			manualTitleLocked: tab.manualTitleLocked,
			editingMessageId: null,
		};
	});

	const nonEmptyTabs = tabs.length > 0 ? tabs : [createEmptyTab()];
	const selectedTabId =
		persisted.selectedTabId && nonEmptyTabs.some(tab => tab.tabId === persisted.selectedTabId)
			? persisted.selectedTabId
			: nonEmptyTabs[0].tabId;

	return {
		restoredFromStorage: true,
		selectedTabId,
		tabs: nonEmptyTabs,
		scrollTopByTab: persisted.scrollTopByTab ?? {},
		lastActivatedAtByTab: persisted.lastActivatedAtByTab ?? {},
	};
}
