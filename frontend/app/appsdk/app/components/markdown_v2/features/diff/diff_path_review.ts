import { createContext, useContext, useMemo } from 'react';

import type {
	ConversationDiffPathCache,
	DiffPathCacheSnapshot,
	DiffPathFileLike,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import { getDiffPathReviewPrefixFingerprint } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';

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
export function sameDiffPathReviewPrefix(
	previous: readonly UIConversationMessage[],
	current: readonly UIConversationMessage[],
	messageID: string
): boolean {
	const previousKey = getDiffPathReviewPrefixFingerprint(previous, messageID);
	return previousKey !== undefined && previousKey === getDiffPathReviewPrefixFingerprint(current, messageID);
}

export const ConversationPaths = createContext<ConversationPathContext | null>(null);

export function createDiffPathReviewSource(
	cache: ConversationDiffPathCache,
	getMessages: () => readonly UIConversationMessage[],
	messageID: string
): DiffPathReviewSource {
	let reviewedPrefix: string | undefined;
	return {
		scopeKey: cache.scopeKey,
		ownerID: cache.ownerID,
		prepare: files => {
			const messages = getMessages();
			const snapshot = cache.prepare(messages, messageID, files);
			reviewedPrefix = getDiffPathReviewPrefixFingerprint(messages, messageID);
			return snapshot;
		},
		isCurrent: () => {
			return (
				reviewedPrefix !== undefined && reviewedPrefix === getDiffPathReviewPrefixFingerprint(getMessages(), messageID)
			);
		},
		registerManualPath: path => {
			cache.registerManualPath(getMessages(), messageID, path);
		},
	};
}

/**
 * This source belongs to a mounted message scope only. It must not be passed
 * into a cached diff controller runtime. The runtime receives path snapshots.
 */
export function useConversationDiffPathReviewSource(messageID: string): DiffPathReviewSource | undefined {
	const conversation = useContext(ConversationPaths);

	return useMemo(
		() =>
			conversation ? createDiffPathReviewSource(conversation.cache, conversation.getMessages, messageID) : undefined,
		[conversation, messageID]
	);
}
