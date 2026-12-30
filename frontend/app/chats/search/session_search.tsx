import { forwardRef } from 'react';

import { formatDateAsString } from '@/appsdk/app/lib/date_utils';

import { DEFAULT_SESSION_OWNER } from '@/appsdk/sessions/spec/base_core';
import type {
	SessionSearchConfig,
	SessionSearchHandle,
	SessionSearchProps,
} from '@/appsdk/sessions/components/search/session_search_types';
import { SessionSearch as SDKSessionSearch } from '@/appsdk/sessions/components/search/session_search';

import { chatDiagnostics } from '@/chats/lib/chat_diagnostics';
import { cleanSearchQuery } from '@/chats/lib/title_utils';
import {
	workflowSessionDeleteMessage,
	workflowSessionLabels,
	workflowSessionTitle,
} from '@/chats/workflowsession/session_labels';

export type { SessionSearchHandle } from '@/appsdk/sessions/components/search/session_search_types';

type ChatSessionSearchProps = Omit<SessionSearchProps, 'config'>;

const chatSearchConfig: SessionSearchConfig = {
	owner: DEFAULT_SESSION_OWNER,

	labels: {
		search: workflowSessionLabels.search,
		searchPlaceholder: workflowSessionLabels.searchPlaceholder,
		empty: workflowSessionLabels.empty,
		matches: 'Conversation matches',
		searched: 'Searched conversations',

		delete: workflowSessionLabels.delete,
		deleteTitle: 'Delete conversation?',
		deleteMessage: workflowSessionDeleteMessage,

		loadFailed: 'Conversations could not be loaded.',
		searchFailed: 'Conversation search failed. Please try again.',
		openFailed: 'The conversation could not be opened.',
		ownerMismatch: 'This conversation belongs to another application.',
	},

	getTitle: workflowSessionTitle,

	normalizeQuery: value => cleanSearchQuery(value),

	formatDate: date => formatDateAsString(date),

	onDeleteAttempt: () => {
		chatDiagnostics.count('runtimeSearchDeletions');
	},

	onError: (operation, error, sessionID) => {
		chatDiagnostics.reportError(
			operation === 'open' ? 'runtime.search-open.failed' : 'runtime.search-delete.failed',
			error,
			{ sessionID }
		);
	},
};

/**
 * Chat supplies terminology, owner scope and diagnostics.
 * The Session SDK owns the complete search interaction.
 */
export const SessionSearch = forwardRef<SessionSearchHandle, ChatSessionSearchProps>(
	function SessionSearch(props, ref) {
		return <SDKSessionSearch {...props} config={chatSearchConfig} ref={ref} />;
	}
);
