import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { cleanSearchQuery } from '@/lib/title_utils';

import type { SessionListItem } from '@/appsdk/sessions/base';
import type { SearchResult, SearchSessionListItem } from '@/chats/search/conversation_search_utils';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { UIWorkflowSessionSnapshotObservationKind } from '@/appsdk/sessions/ui_workflow';
import { UnifiedSessionReadState } from '@/appsdk/sessions/workflow';
import {
	CACHE_EXPIRY_TIME,
	mergeUniqBy,
	sessionsToSearchResults,
	sortConversationSearchResults,
	uniqBy,
	workflowSessionToSearchItem,
} from '@/chats/search/conversation_search_utils';
import {
	cacheWorkflowSessionCommandRetry,
	executeWorkflowSessionCommandRetry,
	findWorkflowSessionCommandRetry,
	removeWorkflowSessionCommandRetriesForSession,
	removeWorkflowSessionCommandRetry,
	WorkflowSessionCommandRetryKind,
} from '@/chats/workflowsession/command_dispatch';
import { workflowSessionTitle } from '@/chats/workflowsession/conversation_labels';
import {
	requireAcceptedWorkflowSessionCommand,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflow_commands';

interface SearchState {
	query: string;
	results: SearchResult[];
	nextToken?: string;
	hasMore: boolean;
	loading: boolean;
	error?: string;
	searchedMessages: boolean;
}

interface SearchCacheEntry {
	results: SearchResult[];
	nextToken?: string;
	timestamp: number;
}

const searchCache = new Map<string, SearchCacheEntry>();

function rankLocalConversationSessions(sessions: SearchSessionListItem[], rawQuery: string): SearchSessionListItem[] {
	const query = rawQuery.trim().toLocaleLowerCase();
	if (!query) {
		return sessions;
	}

	const terms = query.split(/\s+/).filter(Boolean);
	const scored = sessions.flatMap((session, index) => {
		const title = workflowSessionTitle(session.title).toLocaleLowerCase();
		const haystack = `${title}\n${session.id.toLocaleLowerCase()}`;
		if (!terms.every(term => haystack.includes(term))) {
			return [];
		}

		let score = 0;
		if (title === query) {
			score += 1000;
		} else if (title.startsWith(query)) {
			score += 600;
		} else if (title.includes(query)) {
			score += 350;
		}

		const titleIndex = title.indexOf(query);
		if (titleIndex >= 0) {
			score += Math.max(0, 100 - titleIndex);
		}

		for (const term of terms) {
			if (title.startsWith(term)) {
				score += 60;
			} else if (title.includes(` ${term}`)) {
				score += 40;
			} else if (title.includes(term)) {
				score += 20;
			}
		}

		return [{ session, score, index }];
	});

	return scored
		.toSorted((left, right) => right.score - left.score || left.index - right.index)
		.map(entry => entry.session);
}

interface UseConversationSearchArgs {
	onSelectSession: (item: SessionListItem) => Promise<void>;
	refreshKey: number;
}

export function useConversationSearch({ onSelectSession, refreshKey }: UseConversationSearchArgs) {
	const [searchState, setSearchState] = useState<SearchState>({
		query: '',
		results: [],
		loading: false,
		hasMore: false,
		searchedMessages: false,
	});

	const [recentSessions, setRecentSessions] = useState<SearchSessionListItem[]>([]);
	const [deleteTarget, setDeleteTarget] = useState<SessionListItem | null>(null);
	const [deleteLoading, setDeleteLoading] = useState(false);
	const [deleteError, setDeleteError] = useState<string | undefined>();
	const [deleteClosingMessage, setDeleteClosingMessage] = useState<string | undefined>();

	const deleteObserverBySessionIDRef = useRef(new Map<string, () => void>());
	const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const recentsNextTokenRef = useRef<string | undefined>(undefined);
	const recentsHasMoreRef = useRef(false);
	const recentSessionsRef = useRef<SearchSessionListItem[]>([]);
	const searchRequestSeqRef = useRef(0);
	const searchStateRef = useRef(searchState);

	const removeSessionFromSearch = useCallback((sessionID: string) => {
		const nextRecentSessions = recentSessionsRef.current.filter(session => session.id !== sessionID);

		recentSessionsRef.current = nextRecentSessions;
		setRecentSessions(nextRecentSessions);
		setSearchState(previous => ({
			...previous,
			results: previous.results.filter(result => result.searchSession.id !== sessionID),
		}));

		searchCache.forEach((entry, key) => {
			const filtered = entry.results.filter(result => result.searchSession.id !== sessionID);

			if (filtered.length === 0) {
				searchCache.delete(key);
			} else if (filtered.length !== entry.results.length) {
				searchCache.set(key, { ...entry, results: filtered });
			}
		});
	}, []);

	const invalidatePendingSearches = useCallback(() => {
		searchRequestSeqRef.current += 1;
	}, []);

	useEffect(() => {
		recentSessionsRef.current = recentSessions;
	}, [recentSessions]);

	useEffect(() => {
		searchStateRef.current = searchState;
	}, [searchState]);
	const observePendingDeletion = useCallback(
		(sessionID: string) => {
			if (deleteObserverBySessionIDRef.current.has(sessionID)) {
				return;
			}

			const unsubscribe = workflowSessionAppAPI.observeSession(sessionID, observation => {
				if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Deleted) {
					removeSessionFromSearch(sessionID);
					removeWorkflowSessionCommandRetriesForSession(sessionID);
					deleteObserverBySessionIDRef.current.delete(sessionID);
					setDeleteTarget(current => (current?.id === sessionID ? null : current));
					setDeleteClosingMessage(undefined);
					unsubscribe?.();
					return;
				}

				if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Closing) {
					setDeleteClosingMessage(observation.message ?? 'Deletion is in progress.');
					return;
				}

				if (observation.kind === UIWorkflowSessionSnapshotObservationKind.Unavailable) {
					setDeleteClosingMessage(observation.message ?? 'Deletion was accepted and is awaiting observation.');
					return;
				}

				if (
					observation.kind === UIWorkflowSessionSnapshotObservationKind.Snapshot &&
					observation.snapshot?.closing?.failure
				) {
					setDeleteError(observation.snapshot.closing.failure.message);
					setDeleteClosingMessage(undefined);
				}
			});

			deleteObserverBySessionIDRef.current.set(sessionID, unsubscribe);
		},
		[removeSessionFromSearch]
	);

	useEffect(() => {
		const observers = deleteObserverBySessionIDRef.current;

		return () => {
			for (const unsubscribe of observers.values()) {
				unsubscribe();
			}
			observers.clear();
		};
	}, []);

	const loadRecentConversations = useCallback(async (token?: string, append = false) => {
		try {
			if (!append) {
				setSearchState(prev => ({ ...prev, loading: true, error: undefined }));
			}

			const page = await workflowSessionAppAPI.listSessions({
				pageToken: token,
				pageSize: 20,
			});
			const sessions = page.items.map(workflowSessionToSearchItem);
			const nextToken = page.nextPageToken;
			const trimmedNext = nextToken?.trim() || '';
			const nextRecentSessions = append
				? mergeUniqBy(recentSessionsRef.current, sessions, session => session.id)
				: [...sessions];

			recentsNextTokenRef.current = trimmedNext || undefined;
			recentsHasMoreRef.current = !!trimmedNext;

			recentSessionsRef.current = nextRecentSessions;
			setRecentSessions(nextRecentSessions);

			setSearchState(prev => {
				const activeQuery = prev.query;

				if (activeQuery.length > 0 && activeQuery.length < 3) {
					const filtered = rankLocalConversationSessions(nextRecentSessions, activeQuery);

					return {
						...prev,
						results: sessionsToSearchResults(filtered),
						loading: false,
						nextToken: trimmedNext,
						hasMore: !!trimmedNext,
						error: undefined,
						searchedMessages: false,
					};
				}

				if (activeQuery !== '' && !append) {
					return {
						...prev,
						loading: false,
						nextToken: trimmedNext,
						hasMore: !!trimmedNext,
					};
				}

				const previousSessions = append ? prev.results.map(result => result.searchSession) : [];
				const mergedSessions = append
					? mergeUniqBy(previousSessions, sessions, session => session.id)
					: nextRecentSessions;

				return {
					...prev,
					results: sessionsToSearchResults(mergedSessions),
					loading: false,
					nextToken: trimmedNext,
					hasMore: !!trimmedNext,
					error: undefined,
					searchedMessages: false,
				};
			});
		} catch (error) {
			console.error(error);
			setSearchState(prev => ({ ...prev, loading: false, error: 'Failed to load conversations' }));
		}
	}, []);

	const performSearch = useCallback(
		async (rawQuery: string, token?: string, append = false) => {
			const query = cleanSearchQuery(rawQuery);

			if (query === '') {
				invalidatePendingSearches();
				setSearchState(prev => ({
					...prev,
					results: [],
					loading: false,
					hasMore: false,
					nextToken: undefined,
					error: undefined,
					searchedMessages: false,
				}));
				return;
			}

			const requestSeq = append ? searchRequestSeqRef.current : searchRequestSeqRef.current + 1;
			if (!append) {
				searchRequestSeqRef.current = requestSeq;
				setSearchState(prev => ({
					...prev,
					loading: true,
					error: undefined,
					hasMore: false,
					searchedMessages: false,
				}));
			}

			try {
				const page = await workflowSessionAppAPI.searchSessions({
					query,
					pageToken: token,
					pageSize: 20,
				});
				const res = {
					sessions: page.items.map(workflowSessionToSearchItem),
					nextToken: page.nextPageToken,
				};
				if (requestSeq !== searchRequestSeqRef.current) {
					return;
				}

				const nextToken = res.nextToken?.trim() || '';
				const pageResults = sessionsToSearchResults(res.sessions);

				const uniquePage = uniqBy(pageResults, result => result.searchSession.id);

				setSearchState(prev => {
					const results = append
						? mergeUniqBy(prev.results, uniquePage, result => result.searchSession.id)
						: uniquePage;

					return {
						...prev,
						results,
						nextToken,
						hasMore: !!nextToken,
						loading: false,
						searchedMessages: true,
					};
				});

				if (!append) {
					searchCache.set(query, {
						results: uniquePage,
						nextToken,
						timestamp: Date.now(),
					});

					while (searchCache.size > 5) {
						const oldest = [...searchCache.entries()].reduce((a, b) => (a[1].timestamp < b[1].timestamp ? a : b))[0];
						searchCache.delete(oldest);
					}
				}
			} catch {
				if (requestSeq !== searchRequestSeqRef.current) {
					return;
				}

				setSearchState(prev => ({
					...prev,
					loading: false,
					error: 'Search failed. Please try again.',
					hasMore: false,
					searchedMessages: true,
				}));
			}
		},
		[invalidatePendingSearches]
	);

	const filterLocalResults = useCallback(
		(query: string) => {
			const filtered = rankLocalConversationSessions(recentSessions, query);

			setSearchState(prev => ({
				...prev,
				results: sessionsToSearchResults(filtered),
				loading: false,
				hasMore: recentsHasMoreRef.current,
				nextToken: recentsNextTokenRef.current,
				error: undefined,
				searchedMessages: false,
			}));
		},
		[recentSessions]
	);

	const setQuery = useCallback(
		(value: string) => {
			invalidatePendingSearches();
			setSearchState(prev => ({ ...prev, query: value, searchedMessages: false }));

			if (debounceTimeoutRef.current) {
				clearTimeout(debounceTimeoutRef.current);
				debounceTimeoutRef.current = null;
			}

			if (!value.trim()) {
				invalidatePendingSearches();
				setSearchState(prev => ({
					...prev,
					results: sessionsToSearchResults(recentSessionsRef.current),
					loading: false,
					hasMore: recentsHasMoreRef.current,
					nextToken: recentsNextTokenRef.current,
					error: undefined,
					searchedMessages: false,
				}));
				return;
			}

			if (value.length < 3) {
				invalidatePendingSearches();
				filterLocalResults(value);
				return;
			}

			const cleaned = cleanSearchQuery(value);
			const cached = searchCache.get(cleaned);

			if (cached && Date.now() - cached.timestamp < CACHE_EXPIRY_TIME) {
				invalidatePendingSearches();
				setSearchState(prev => ({
					...prev,
					results: cached.results,
					nextToken: cached.nextToken,
					hasMore: !!cached.nextToken,
					searchedMessages: true,
					loading: false,
					error: undefined,
				}));
				return;
			}

			debounceTimeoutRef.current = setTimeout(() => {
				void performSearch(value);
			}, 300);
		},
		[filterLocalResults, invalidatePendingSearches, performSearch]
	);

	const openSearch = useCallback(async () => {
		if (recentSessions.length === 0) {
			await loadRecentConversations();
			return;
		}

		if (!searchState.query) {
			setSearchState(prev => ({
				...prev,
				results: sessionsToSearchResults(recentSessions),
			}));
		}
	}, [loadRecentConversations, recentSessions, searchState.query]);

	const searchNow = useCallback(() => {
		if (debounceTimeoutRef.current) {
			clearTimeout(debounceTimeoutRef.current);
			debounceTimeoutRef.current = null;
		}

		const query = searchState.query.trim();
		if (!query) {
			return;
		}

		void performSearch(searchState.query);
	}, [performSearch, searchState.query]);

	const pickSession = useCallback(
		async (session: SessionListItem) => {
			await onSelectSession(session);
			setSearchState(prev => ({ ...prev, query: '', searchedMessages: false }));
		},
		[onSelectSession]
	);

	const askDeleteSession = useCallback((session: SessionListItem) => {
		setDeleteTarget(session);
		setDeleteError(undefined);
		setDeleteClosingMessage(undefined);
	}, []);

	const cancelDeleteConversation = useCallback(() => {
		if (!deleteLoading) {
			setDeleteTarget(null);
			setDeleteClosingMessage(undefined);
		}
	}, [deleteLoading]);

	const confirmDeleteConversation = useCallback(async () => {
		if (!deleteTarget) {
			return;
		}

		setDeleteLoading(true);
		setDeleteError(undefined);
		setDeleteClosingMessage(undefined);
		let deleted = false;
		let accepted = false;
		try {
			const retry =
				findWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.DeleteSession,
					sessionID: deleteTarget.id,
				}) ??
				cacheWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.DeleteSession,
					sessionID: deleteTarget.id,
					command: {
						meta: workflowSessionCommandMeta(),
						sessionID: deleteTarget.id,
					},
				});
			const receipt = await executeWorkflowSessionCommandRetry(workflowSessionAppAPI, retry);

			try {
				requireAcceptedWorkflowSessionCommand(receipt, 'Delete conversation');
			} catch (error) {
				if (error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending) {
					removeWorkflowSessionCommandRetry(retry.commandID);
				}
				throw error;
			}
			accepted = true;

			const read = await workflowSessionAppAPI.getSessionReadResult(deleteTarget.id);

			if (read.state === UnifiedSessionReadState.Deleted) {
				removeSessionFromSearch(deleteTarget.id);
				deleted = true;
				removeWorkflowSessionCommandRetriesForSession(deleteTarget.id);
			} else if (read.state === UnifiedSessionReadState.Closing) {
				setDeleteClosingMessage(
					read.snapshot?.closing?.failure?.message ??
						read.message ??
						'Deletion is in progress. Accepted work is being cancelled and settled.'
				);
				observePendingDeletion(deleteTarget.id);
			} else {
				setDeleteClosingMessage(
					read.message ?? 'Deletion was accepted. The conversation will disappear after coordinated cleanup completes.'
				);
				observePendingDeletion(deleteTarget.id);
			}
		} catch (error) {
			console.error(error);
			if (accepted) {
				setDeleteError(undefined);
				setDeleteClosingMessage(
					'Deletion was accepted. The latest deletion state could not be read yet. Observation will retry when available.'
				);
				observePendingDeletion(deleteTarget.id);
				return;
			}
			setDeleteError(
				error instanceof Error ? error.message : 'The conversation could not be deleted. Retry the same request.'
			);
		} finally {
			setDeleteLoading(false);
			if (deleted) {
				setDeleteTarget(null);
			}
			if (deleted && searchState.query.trim() === '') {
				void loadRecentConversations();
			}
		}
	}, [deleteTarget, loadRecentConversations, observePendingDeletion, removeSessionFromSearch, searchState.query]);

	const retryCurrentMode = useCallback(() => {
		if (!searchState.query.trim() || (searchState.query.length < 3 && !searchState.searchedMessages)) {
			void loadRecentConversations();
			return;
		}

		void performSearch(searchState.query);
	}, [loadRecentConversations, performSearch, searchState.query, searchState.searchedMessages]);

	const showSearchAllHintShortQuery =
		searchState.query.length > 0 &&
		searchState.query.length < 3 &&
		!searchState.loading &&
		!searchState.searchedMessages;

	const isLocalMode = searchState.query.length === 0 || showSearchAllHintShortQuery;

	const loadMore = useCallback(() => {
		if (searchState.loading || !searchState.hasMore || !searchState.nextToken) {
			return;
		}

		if (isLocalMode) {
			void loadRecentConversations(searchState.nextToken, true);
		} else {
			void performSearch(searchState.query, searchState.nextToken, true);
		}
	}, [isLocalMode, loadRecentConversations, performSearch, searchState]);

	useEffect(() => {
		invalidatePendingSearches();
		searchCache.clear();

		const current = searchStateRef.current;
		const hasActiveFullTextSearch =
			current.query.trim().length > 0 && (current.query.length >= 3 || current.searchedMessages);

		if (hasActiveFullTextSearch) {
			void performSearch(current.query);
			return;
		}

		void loadRecentConversations();
	}, [invalidatePendingSearches, loadRecentConversations, performSearch, refreshKey]);

	useEffect(() => {
		return () => {
			if (debounceTimeoutRef.current) {
				clearTimeout(debounceTimeoutRef.current);
			}
		};
	}, []);

	const orderedResults = useMemo(
		() =>
			isLocalMode && !searchState.query.trim()
				? [...searchState.results].toSorted(sortConversationSearchResults)
				: searchState.results,
		[isLocalMode, searchState.query, searchState.results]
	);

	return {
		query: searchState.query,
		results: orderedResults,
		loading: searchState.loading,
		error: searchState.error,
		hasMore: searchState.hasMore,
		searchedMessages: searchState.searchedMessages,
		showSearchAllHintShortQuery,
		setQuery,
		openSearch,
		searchNow,
		loadMore,
		retryCurrentMode,
		pickSession,
		deleteTarget,
		deleteLoading,
		deleteError,
		deleteClosingMessage,
		askDeleteSession,
		cancelDeleteConversation,
		confirmDeleteConversation,
	};
}
