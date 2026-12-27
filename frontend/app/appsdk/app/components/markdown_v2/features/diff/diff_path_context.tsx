import type { ReactNode } from 'react';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

import type { ConversationDiffPathCache } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import { ConversationPaths } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_review';

export interface ConversationDiffPathProviderProps {
	cache: ConversationDiffPathCache;
	messages: readonly UIConversationMessage[];
	children: ReactNode;
}

/**
 * The provider retains the latest committed timeline.
 *
 * The stable getter avoids propagating a context update for every
 * streaming message change. Candidate collection remains lazy.
 */
export function ConversationDiffPathProvider({ cache, messages, children }: ConversationDiffPathProviderProps) {
	const messagesRef = useRef(messages);

	useLayoutEffect(() => {
		messagesRef.current = messages;
	}, [messages]);

	const getMessages = useCallback(() => messagesRef.current, []);

	const value = useMemo(
		() => ({
			cache,
			getMessages,
		}),
		[cache, getMessages]
	);

	return <ConversationPaths.Provider value={value}>{children}</ConversationPaths.Provider>;
}
