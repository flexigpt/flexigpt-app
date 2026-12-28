import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react';

import type { DiffPathReviewSource } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';

import {
	getConversationDiffPathCache,
	getDiffPathReviewPrefixFingerprint,
} from '@/chats/conversation/conversation_diff_cache';

type ReviewSourceFactory = (messageID: string) => DiffPathReviewSource;

export const ConversationDiffSources = createContext<ReviewSourceFactory | null>(null);

function createReviewSourceFactory(
	ownerID: string,
	conversationID: string,
	getMessages: () => readonly UIConversationMessage[]
): ReviewSourceFactory {
	const scopeKey = JSON.stringify([ownerID, conversationID]);

	return messageID => {
		let reviewedPrefix: string | undefined;

		return {
			scopeKey,
			ownerID,

			prepare: files => {
				const messages = getMessages();
				const cache = getConversationDiffPathCache(ownerID, scopeKey);
				const snapshot = cache.prepare(messages, messageID, files);

				reviewedPrefix = getDiffPathReviewPrefixFingerprint(messages, messageID);

				return snapshot;
			},

			isCurrent: () =>
				reviewedPrefix !== undefined && reviewedPrefix === getDiffPathReviewPrefixFingerprint(getMessages(), messageID),

			registerManualPath: path => {
				const cache = getConversationDiffPathCache(ownerID, scopeKey);

				cache.registerManualPath(getMessages(), messageID, path);
			},
		};
	};
}

/**
 * Keep the latest committed timeline available without updating every
 * mounted message's context on each streaming publication.
 */
export function useConversationDiffSources(
	ownerID: string,
	conversationID: string,
	messages: readonly UIConversationMessage[]
): ReviewSourceFactory {
	const messagesRef = useRef(messages);

	useLayoutEffect(() => {
		messagesRef.current = messages;
	}, [messages]);

	const getMessages = useCallback(() => messagesRef.current, []);

	return useMemo(
		// oxlint-disable-next-line react/refs
		() => createReviewSourceFactory(ownerID, conversationID, getMessages),
		[conversationID, getMessages, ownerID]
	);
}

export function useMessageDiffSource(messageID: string, enabled: boolean): DiffPathReviewSource | undefined {
	const factory = useContext(ConversationDiffSources);

	return useMemo(() => (enabled ? factory?.(messageID) : undefined), [enabled, factory, messageID]);
}
