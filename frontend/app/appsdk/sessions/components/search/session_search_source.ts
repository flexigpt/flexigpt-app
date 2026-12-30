import type { SessionID, SessionOwner } from '@/appsdk/sessions/spec/base_core';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/spec/session_app_interface';
import type { SearchSessionListItem } from '@/appsdk/sessions/components/search/session_search_utils';
import {
	CACHE_EXPIRY_TIME,
	mergeUniqBy,
	workflowSessionToSearchItem,
} from '@/appsdk/sessions/components/search/session_search_utils';

const PAGE_SIZE = 20;
const CACHE_LIMIT = 5;
const SEARCH_DELAY_MS = 300;

type SearchAPI = Pick<IWorkflowSessionAppAPI, 'listSessions' | 'searchSessions'>;

interface SearchPage {
	items: SearchSessionListItem[];
	nextToken?: string;
	consumedTokens: ReadonlySet<string>;
}

interface CachedPage {
	page: SearchPage;
	timestamp: number;
}

export interface SessionSearchSnapshot {
	/**
	 * Exact input shown to the user.
	 */
	query: string;

	/**
	 * Empty for local recent/title matching.
	 * Otherwise the normalized backend query.
	 */
	term: string;

	page: SearchPage;

	loading: boolean;
	failed: boolean;
}

function emptyPage(): SearchPage {
	return {
		items: [],
		consumedTokens: new Set(),
	};
}

function withoutSession(page: SearchPage, sessionID: SessionID): SearchPage {
	return {
		...page,
		items: page.items.filter(item => item.id !== sessionID),
	};
}

/**
 * One instance belongs to exactly one mounted search and owner.
 *
 * Search and list reads share a generation fence so that changing mode
 * also invalidates requests from the previous mode.
 */
export function createSessionSearchSource(owner: SessionOwner, api: SearchAPI) {
	if (!owner.trim()) {
		throw new Error('An explicit Session owner is required for search.');
	}

	let snapshot: SessionSearchSnapshot = {
		query: '',
		term: '',
		page: emptyPage(),
		loading: false,
		failed: false,
	};

	const listeners = new Set<() => void>();
	const cache = new Map<string, CachedPage>();
	const deleted = new Set<SessionID>();

	let recents: SearchPage | undefined;
	let generation = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const subscribe = (listener: () => void) => {
		listeners.add(listener);

		return () => {
			listeners.delete(listener);
		};
	};

	const getSnapshot = () => snapshot;

	const publish = (next: SessionSearchSnapshot) => {
		snapshot = next;

		for (const listener of listeners) {
			listener();
		}
	};

	const stop = () => {
		generation += 1;

		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	};

	const remember = (term: string, page: SearchPage) => {
		cache.delete(term);
		cache.set(term, { page, timestamp: Date.now() });

		while (cache.size > CACHE_LIMIT) {
			const oldest = cache.keys().next().value;

			if (oldest === undefined) {
				break;
			}

			cache.delete(oldest);
		}
	};

	const request = (query: string, term: string, base: SearchPage = emptyPage(), debounce = false) => {
		stop();

		const requestGeneration = generation;
		const token = base.nextToken;

		publish({
			query,
			term,
			page: base,
			loading: true,
			failed: false,
		});

		const read = async () => {
			if (requestGeneration !== generation) {
				return;
			}

			timer = undefined;

			try {
				const common = {
					owner,
					pageSize: PAGE_SIZE,
					pageToken: token,
				};

				const result = term ? await api.searchSessions({ ...common, query: term }) : await api.listSessions(common);

				if (requestGeneration !== generation) {
					return;
				}

				const incoming = result.items
					.filter(item => item.owner === owner && !deleted.has(item.id))
					.map(w => {
						return workflowSessionToSearchItem(w);
					});

				const consumedTokens = new Set(base.consumedTokens);

				if (token) {
					consumedTokens.add(token);
				}

				const returnedToken = result.nextPageToken?.trim() || undefined;

				// A repeated token cannot produce another safe page.
				const nextToken = returnedToken && !consumedTokens.has(returnedToken) ? returnedToken : undefined;

				const page: SearchPage = {
					items: mergeUniqBy(
						base.items.filter(item => !deleted.has(item.id)),
						incoming,
						item => item.id
					),
					nextToken,
					consumedTokens,
				};

				if (term) {
					if (!token) {
						remember(term, page);
					}
				} else {
					recents = page;
				}

				publish({
					...snapshot,
					term,
					page,
					loading: false,
					failed: false,
				});
			} catch {
				if (requestGeneration !== generation) {
					return;
				}

				publish({
					...snapshot,
					loading: false,
					failed: true,
				});
			}
		};

		if (debounce) {
			timer = setTimeout(() => {
				void read();
			}, SEARCH_DELAY_MS);
			return;
		}

		// Deferring initial reads also lets Strict Mode effect cleanup
		// invalidate an abandoned request before it reaches the bridge.
		queueMicrotask(() => {
			void read();
		});
	};

	const refresh = () => {
		cache.clear();
		recents = undefined;
		request(snapshot.query, snapshot.term);
	};

	const setQuery = (query: string, normalized: string, force = false) => {
		const clean = normalized.trim();

		const term = clean && (force || clean.length >= 3) ? clean : '';

		if (term === snapshot.term) {
			// Editing a short title query must not cancel the current
			// recent-session read or reset its accumulated pages.
			if (!term || !force) {
				publish({ ...snapshot, query });
				return;
			}

			if (snapshot.loading && timer === undefined) {
				return;
			}

			request(query, term);
			return;
		}

		if (!term && recents) {
			stop();

			publish({
				query,
				term: '',
				page: recents,
				loading: false,
				failed: false,
			});

			return;
		}

		const cached = term ? cache.get(term) : undefined;

		if (cached && !force && Date.now() - cached.timestamp < CACHE_EXPIRY_TIME) {
			stop();

			publish({
				query,
				term,
				page: cached.page,
				loading: false,
				failed: false,
			});

			return;
		}

		request(query, term, emptyPage(), Boolean(term) && !force);
	};

	const loadMore = () => {
		if (snapshot.loading || snapshot.failed || !snapshot.page.nextToken) {
			return;
		}

		request(snapshot.query, snapshot.term, snapshot.page);
	};

	const retry = () => {
		if (snapshot.loading) {
			return;
		}

		request(snapshot.query, snapshot.term, snapshot.page);
	};

	const removeSession = (sessionID: SessionID) => {
		deleted.add(sessionID);

		if (recents) {
			recents = withoutSession(recents, sessionID);
		}

		for (const [key, value] of cache) {
			cache.set(key, {
				...value,
				page: withoutSession(value.page, sessionID),
			});
		}

		publish({
			...snapshot,
			page: withoutSession(snapshot.page, sessionID),
		});
	};

	return {
		subscribe,
		getSnapshot,
		refresh,
		setQuery,
		loadMore,
		retry,
		removeSession,
		isDeleted: (sessionID: SessionID) => deleted.has(sessionID),
		stop,
	};
}

export type SessionSearchSource = ReturnType<typeof createSessionSearchSource>;
