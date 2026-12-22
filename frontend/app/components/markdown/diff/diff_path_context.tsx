import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react';

import type {
	ConversationDiffPathCache,
	DiffPathCacheSnapshot,
	DiffPathFileLike,
} from '@/components/markdown/diff/diff_path_cache';
import { getDiffPathEvidenceFingerprint } from '@/components/markdown/diff/diff_path_cache';

import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';

export interface DiffPathReviewSource {
	readonly scopeKey: string;
	readonly ownerID: string;
	prepare: (files: readonly DiffPathFileLike[]) => DiffPathCacheSnapshot;
	isCurrent: () => boolean;
	registerManualPath: (path: string) => void;
}

interface ConversationPathContext {
	cache: ConversationDiffPathCache;
	getMessages: () => readonly UIConversationMessage[];
}

// This compares source versions only. It does not extract candidate paths.
// oxlint-disable-next-line react/only-export-components
export function sameDiffPathReviewPrefix(
	previous: readonly UIConversationMessage[],
	current: readonly UIConversationMessage[],
	messageID: string
): boolean {
	const end = current.findIndex(message => message.id === messageID);
	if (end < 0 || previous[end]?.id !== messageID) {
		return false;
	}

	for (let index = 0; index <= end; index += 1) {
		const left = previous[index];
		const right = current[index];
		if (!left || left.id !== right.id || left.role !== right.role || left.status !== right.status) {
			return false;
		}

		if (left === right) {
			continue;
		}

		if (getDiffPathEvidenceFingerprint(left) !== getDiffPathEvidenceFingerprint(right)) {
			return false;
		}
	}
	return true;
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

	return useMemo<DiffPathReviewSource | undefined>(() => {
		if (!conversation) {
			return undefined;
		}
		let reviewedMessages: WeakRef<readonly UIConversationMessage[]> | undefined;
		return {
			scopeKey: conversation.cache.scopeKey,
			ownerID: conversation.cache.ownerID,
			prepare: files => {
				const messages = conversation.getMessages();
				const snapshot = conversation.cache.prepare(messages, messageID, files);
				reviewedMessages = new WeakRef(messages);
				return snapshot;
			},
			isCurrent: () => {
				const previous = reviewedMessages?.deref();
				return Boolean(previous && sameDiffPathReviewPrefix(previous, conversation.getMessages(), messageID));
			},
			registerManualPath: path => {
				conversation.cache.registerManualPath(conversation.getMessages(), messageID, path);
			},
		};
	}, [conversation, messageID]);
}
