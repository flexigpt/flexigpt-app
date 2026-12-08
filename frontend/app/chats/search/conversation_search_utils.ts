import type { SessionStoreSessionListItem } from '@/spec/session_store';

import { extractTimeFromUUIDv7Str } from '@/lib/uuid_utils';

export const CACHE_EXPIRY_TIME = 60_000;

export interface SearchResult {
	searchSession: SessionStoreSessionListItem;
	matchType: 'title' | 'message';
	snippet?: string;
}

/**
 * Search-list rendering is the local UI boundary where an ISO wire timestamp
 * becomes a Date. If an older/incomplete search row has no updatedAt value,
 * retain the old UUIDv7 timestamp fallback without putting Date objects back
 * into the application conversation contract.
 */
export function sessionSearchDate(session: SessionStoreSessionListItem): Date {
	const updatedAt = session.updatedAt ? new Date(session.updatedAt) : undefined;

	return updatedAt && !Number.isNaN(updatedAt.getTime()) ? updatedAt : extractTimeFromUUIDv7Str(session.id);
}

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export const uniqBy = <T, K>(arr: T[], getKey: (item: T) => K): T[] => {
	const seen = new Set<K>();
	const out: T[] = [];

	for (const item of arr) {
		const key = getKey(item);
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		out.push(item);
	}

	return out;
};

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export const mergeUniqBy = <T, K>(a: T[], b: T[], getKey: (item: T) => K): T[] => {
	const seen = new Set<K>();
	const out: T[] = [];

	for (const item of a) {
		const key = getKey(item);
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		out.push(item);
	}

	for (const item of b) {
		const key = getKey(item);
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		out.push(item);
	}

	return out;
};

export function sortConversationSearchResults(a: SearchResult, b: SearchResult): number {
	const tA = sessionSearchDate(a.searchSession).getTime();
	const tB = sessionSearchDate(b.searchSession).getTime();

	if (tA !== tB) {
		return tB - tA;
	}
	if (a.matchType === b.matchType) {
		return 0;
	}
	return a.matchType === 'title' ? -1 : 1;
}

export function sessionsToSearchResults(sessions: SessionStoreSessionListItem[]): SearchResult[] {
	return sessions.map(session => ({
		searchSession: session,
		matchType: 'title',
	}));
}
