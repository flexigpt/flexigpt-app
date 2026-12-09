import type { SessionListItem } from '@/spec/session_base';

export const CACHE_EXPIRY_TIME = 60_000;

/** @public */
export enum ConversationSearchMatchKind {
	Session = 'session',
}

export interface SearchResult {
	searchSession: SessionListItem;
	matchType: ConversationSearchMatchKind;
}

export function sessionSearchDate(session: SessionListItem): Date {
	const updated = Date.parse(session.updatedAt);
	if (Number.isFinite(updated)) {
		return new Date(updated);
	}
	const created = Date.parse(session.createdAt);
	return new Date(Number.isFinite(created) ? created : 0);
}

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export function uniqBy<T, K>(items: T[], getKey: (item: T) => K): T[] {
	const seen = new Set<K>();
	return items.filter(item => {
		const key = getKey(item);
		if (seen.has(key)) {
			return false;
		}
		seen.add(key);
		return true;
	});
}

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export function mergeUniqBy<T, K>(left: T[], right: T[], getKey: (item: T) => K): T[] {
	return uniqBy([...left, ...right], getKey);
}

export function sortConversationSearchResults(left: SearchResult, right: SearchResult): number {
	return sessionSearchDate(right.searchSession).getTime() - sessionSearchDate(left.searchSession).getTime();
}

export function sessionsToSearchResults(sessions: SessionListItem[]): SearchResult[] {
	return sessions.map(searchSession => ({
		searchSession,
		matchType: ConversationSearchMatchKind.Session,
	}));
}
