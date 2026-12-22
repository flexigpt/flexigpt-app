import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react';

import type {
	ConversationDiffPathCache,
	DiffPathCacheSnapshot,
	DiffPathFileLike,
} from '@/components/markdown/diff/diff_path_cache';

import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';

export interface DiffPathReviewSource {
	readonly scopeKey: string;
	readonly ownerID: string;
	prepare: (files: readonly DiffPathFileLike[]) => DiffPathCacheSnapshot;
	registerManualPath: (path: string) => void;
}

interface ConversationPathContext {
	cache: ConversationDiffPathCache;
	getMessages: () => readonly UIConversationMessage[];
}

const ConversationPaths = createContext<ConversationPathContext | null>(null);
export function ConversationDiffPathProvider({
	cache,
	messages,
	children,
}: {
	cache: ConversationDiffPathCache;
	messages: readonly UIConversationMessage[];
	children: ReactNode;
}) {
	const messagesRef = useRef(messages);
	useLayoutEffect(() => {
		messagesRef.current = messages;
	}, [messages]);

	const getMessages = useCallback(() => messagesRef.current, []);
	const value = useMemo(() => ({ cache, getMessages }), [cache, getMessages]);

	return <ConversationPaths.Provider value={value}>{children}</ConversationPaths.Provider>;
}

/**
 * This source belongs to a mounted message scope only. It must not be passed
 * into a cached diff controller runtime. The runtime receives path snapshots.
 */
// oxlint-disable-next-line react/only-export-components
export function useConversationDiffPathReviewSource(messageID: string): DiffPathReviewSource | undefined {
	const conversation = useContext(ConversationPaths);

	return useMemo<DiffPathReviewSource | undefined>(
		() =>
			conversation
				? {
						scopeKey: conversation.cache.scopeKey,
						ownerID: conversation.cache.ownerID,
						prepare: files => conversation.cache.prepare(conversation.getMessages(), messageID, files),
						registerManualPath: path => {
							conversation.cache.registerManualPath(conversation.getMessages(), messageID, path);
						},
					}
				: undefined,
		[conversation, messageID]
	);
}
