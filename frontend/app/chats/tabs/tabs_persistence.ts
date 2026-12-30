import type { TabsPersistence } from '@/appsdk/app/components/tabs/tabs_persistence';

import { UIWorkflowSessionViewLifecycle } from '@/appsdk/sessions/spec/ui_workflow';

import type { ChatTabState } from '@/chats/tabs/tabs_model';
import { decodeChatTabData, encodeChatTabData } from '@/chats/tabs/chat_tab_data';
import { createEmptyTab } from '@/chats/tabs/tabs_model';

const RETIRED_CHAT_STORAGE_KEYS = ['app.workflowsession.tabs.v1', 'app.workflowsession.view-state.v1'] as const;

/**
 * This extraction intentionally starts a new workspace persistence format.
 *
 * Old browser-storage entries are removed rather than migrated. Some older
 * writers could have included content-bearing draft identities.
 */
export function removeRetiredChatTabStorage(): void {
	if (typeof window === 'undefined') {
		return;
	}

	for (const key of RETIRED_CHAT_STORAGE_KEYS) {
		try {
			window.localStorage.removeItem(key);
		} catch {
			// Restricted storage must not prevent the chat UI from starting.
		}
	}
}

export const chatTabsPersistence: TabsPersistence<ChatTabState> = {
	key: 'app.chats.tabs.v2',
	version: 2,
	debounceMs: 250,

	encode(tab) {
		return { ...encodeChatTabData(tab) };
	},

	decode(tabId, data) {
		const persisted = decodeChatTabData(data);

		if (!persisted) {
			return null;
		}

		const tab = createEmptyTab(tabId);

		if (!persisted.sessionID) {
			return tab;
		}

		return {
			...tab,

			conversation: {
				...tab.conversation,
				id: persisted.sessionID,
				messages: [],
			},

			sessionID: persisted.sessionID,
			submissionRecovery: persisted.submissionRecovery,

			isLoaded: false,
			isPersisted: true,
			isHydrating: false,
			isBusy: false,

			composerConfigurationRestored: false,
			sessionLifecycle: UIWorkflowSessionViewLifecycle.Ready,
		};
	},
};
