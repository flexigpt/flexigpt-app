import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type { SessionSearchConfig } from '@/appsdk/sessions/components/search/session_search_types';
import type { SearchSessionListItem } from '@/appsdk/sessions/components/search/session_search_utils';
import { createSessionSearchSource } from '@/appsdk/sessions/components/search/session_search_source';
import {
	sessionsToSearchResults,
	sortSessionSearchResults,
} from '@/appsdk/sessions/components/search/session_search_utils';

function rankLocal(
	sessions: readonly SearchSessionListItem[],
	raw: string,
	getTitle: SessionSearchConfig['getTitle']
): SearchSessionListItem[] {
	const query = raw.trim().toLocaleLowerCase();

	if (!query) {
		return [...sessions];
	}

	const terms = query.split(/\s+/);

	return sessions
		.flatMap((session, index) => {
			const title = getTitle(session.title).toLocaleLowerCase();
			const id = session.id.toLocaleLowerCase();

			if (!terms.every(term => `${title}\n${id}`.includes(term))) {
				return [];
			}

			const score =
				title === query ? 1000 : id === query ? 900 : title.startsWith(query) ? 600 : title.includes(query) ? 350 : 0;

			return [{ session, index, score }];
		})
		.toSorted((left, right) => right.score - left.score || left.index - right.index)
		.map(item => item.session);
}

/**
 * SessionSearch remounts the owning component when its owner changes.
 * Each source therefore has one immutable owner for its lifetime.
 */
export function useSessionSearch(config: SessionSearchConfig, refreshKey: number | string = 0) {
	const [source] = useState(() => createSessionSearchSource(config.owner, workflowSessionAppAPI));

	const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);

	useEffect(() => {
		source.refresh();

		return source.stop;
	}, [refreshKey, source]);

	const normalize = useCallback(
		(value: string) => (config.normalizeQuery?.(value) ?? value).trim(),
		// oxlint-disable-next-line react-hooks/exhaustive-deps
		[config.normalizeQuery]
	);

	const setQuery = useCallback(
		(value: string) => {
			source.setQuery(value, normalize(value));
		},
		[normalize, source]
	);

	const searchNow = useCallback(() => {
		const query = source.getSnapshot().query;
		const normalized = normalize(query);

		if (normalized) {
			source.setQuery(query, normalized, true);
		}
	}, [normalize, source]);

	const results = useMemo(() => {
		if (state.term) {
			return sessionsToSearchResults(state.page.items);
		}

		const ranked = rankLocal(state.page.items, state.query, config.getTitle);

		const projected = sessionsToSearchResults(ranked);

		return state.query.trim() ? projected : projected.toSorted(sortSessionSearchResults);
	}, [config.getTitle, state.page.items, state.query, state.term]);

	return {
		source,
		query: state.query,
		results,
		loading: state.loading,
		searchingContent: Boolean(state.term),
		hasMore: Boolean(state.page.nextToken),
		error: state.failed ? (state.term ? config.labels.searchFailed : config.labels.loadFailed) : undefined,
		setQuery,
		searchNow,
		loadMore: source.loadMore,
		retry: source.retry,
	};
}
