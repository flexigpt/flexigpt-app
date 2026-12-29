import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { WorkflowSessionListItem } from '@/appsdk/sessions/spec/store';

export const CACHE_EXPIRY_TIME = 60_000;

/** @public */
export enum ConversationSearchMatchKind {
	Session = 'session',
}

export interface SearchSessionListItem extends SessionListItem {
	activeExecutionCount: number;
}

export interface SearchResult {
	searchSession: SearchSessionListItem;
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

function uniqBy<T>(items: T[], getKey: (item: T) => PropertyKey): T[] {
	const seen = new Set<PropertyKey>();
	return items.filter(item => {
		const key = getKey(item);
		if (seen.has(key)) {
			return false;
		}

		seen.add(key);
		return true;
	});
}

export function mergeUniqBy<T>(left: T[], right: T[], getKey: (item: T) => PropertyKey): T[] {
	return uniqBy([...left, ...right], getKey);
}

export function sortConversationSearchResults(left: SearchResult, right: SearchResult): number {
	return sessionSearchDate(right.searchSession).getTime() - sessionSearchDate(left.searchSession).getTime();
}

export function workflowSessionToSearchItem(value: WorkflowSessionListItem): SearchSessionListItem {
	const baseTime = Date.parse(value.updatedAt);
	const workflowTime = Date.parse(value.workflowUpdatedAt);

	return {
		id: value.id,
		revision: value.revision,
		title: value.title,
		owner: value.owner,
		createdAt: value.createdAt,
		updatedAt:
			Number.isFinite(workflowTime) && (!Number.isFinite(baseTime) || workflowTime > baseTime)
				? value.workflowUpdatedAt
				: value.updatedAt,
		turnCount: value.turnCount ?? 0,
		activeTurns: value.activeTurnIDs,
		activeExecutionCount: value.activeExecutionIDs?.length ?? 0,
	};
}

export function sessionsToSearchResults(sessions: SearchSessionListItem[]): SearchResult[] {
	return sessions.map(searchSession => ({
		searchSession,
		matchType: ConversationSearchMatchKind.Session,
	}));
}
