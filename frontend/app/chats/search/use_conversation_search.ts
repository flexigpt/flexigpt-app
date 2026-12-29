import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionClosing } from '@/appsdk/sessions/spec/workflow';
import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { runtimeClosingMessage } from '@/appsdk/sessions/lib/runtime_presentation';
import { workflowSessionCommandMeta } from '@/appsdk/sessions/lib/workflow_session_commands';
import { DEFAULT_SESSION_OWNER } from '@/appsdk/sessions/spec/base_core';

import type { SearchResult, SearchSessionListItem } from '@/chats/search/conversation_search_utils';
import type { DeletionLifecycleObserver } from '@/chats/search/deletion_lifecycle_observer';
import { chatDiagnostics } from '@/chats/lib/chat_diagnostics';
import { cleanSearchQuery } from '@/chats/lib/title_utils';
import {
	CACHE_EXPIRY_TIME,
	mergeUniqBy,
	sessionsToSearchResults,
	sortConversationSearchResults,
	workflowSessionToSearchItem,
} from '@/chats/search/conversation_search_utils';
import { createDeletionLifecycleObserver } from '@/chats/search/deletion_lifecycle_observer';
import { workflowSessionTitle } from '@/chats/workflowsession/conversation_labels';

interface SearchState {
	query: string;
	results: SearchResult[];
	nextToken?: string;
	hasMore: boolean;
	loading: boolean;
	error?: string;
	searchedMessages: boolean;
}

const searchCache = new Map<string, { results: SearchResult[]; nextToken?: string; timestamp: number }>();

function rankLocal(sessions: SearchSessionListItem[], raw: string): SearchSessionListItem[] {
	const query = raw.trim().toLocaleLowerCase();
	if (!query) {
		return sessions;
	}
	const terms = query.split(/\s+/);
	return sessions
		.flatMap((session, index) => {
			const title = workflowSessionTitle(session.title).toLocaleLowerCase();
			if (!terms.every(term => `${title}\n${session.id.toLocaleLowerCase()}`.includes(term))) {
				return [];
			}
			const score = title === query ? 1000 : title.startsWith(query) ? 600 : title.includes(query) ? 350 : 0;
			return [{ session, index, score }];
		})
		.toSorted((left, right) => right.score - left.score || left.index - right.index)
		.map(item => item.session);
}

export function useConversationSearch({
	onSelectSession,
	refreshKey,
}: {
	onSelectSession: (item: SessionListItem) => Promise<void>;
	refreshKey: number;
}) {
	const [state, setState] = useState<SearchState>({
		query: '',
		results: [],
		hasMore: false,
		loading: false,
		searchedMessages: false,
	});
	const stateRef = useRef(state);
	const recentRef = useRef<SearchSessionListItem[]>([]);
	const recentsTokenRef = useRef<string | undefined>(undefined);
	const requestSequence = useRef(0);
	const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const inFlight = useRef(new Set<string>());
	const deletedIDs = useRef(new Set<string>());
	const [deleteTarget, setDeleteTarget] = useState<SessionListItem | null>(null);
	const deleteTargetRef = useRef<SessionListItem | null>(null);
	const [deleteLoading, setDeleteLoading] = useState(false);
	const deleteLoadingRef = useRef(false);
	const [deleteError, setDeleteError] = useState<string>();
	const [deleteClosingMessage, setDeleteClosingMessage] = useState<string>();
	const deletionObservers = useRef(new Map<string, DeletionLifecycleObserver>());
	const closingByID = useRef(new Map<string, SessionClosing>());
	const deletionCommandIDs = useRef(new Map<string, string>());

	useEffect(() => {
		stateRef.current = state;
	}, [state]);

	const removeSession = useCallback((sessionID: string) => {
		deletedIDs.current.add(sessionID);
		recentRef.current = recentRef.current.filter(session => session.id !== sessionID);
		setState(previous => ({
			...previous,
			results: previous.results.filter(result => result.searchSession.id !== sessionID),
		}));
		for (const [key, cached] of searchCache) {
			searchCache.set(key, {
				...cached,
				results: cached.results.filter(result => result.searchSession.id !== sessionID),
			});
		}
	}, []);

	const observeDeletion = useCallback(
		(sessionID: string) => {
			if (deletionObservers.current.has(sessionID)) {
				return;
			}
			const observer = createDeletionLifecycleObserver({
				sessionID,
				onState: lifecycle => {
					if (lifecycle.closing) {
						closingByID.current.set(sessionID, lifecycle.closing);
					}
					if (deleteTargetRef.current?.id === sessionID) {
						setDeleteError(lifecycle.closing?.failure?.message);
						setDeleteClosingMessage(lifecycle.closing?.failure ? undefined : runtimeClosingMessage(lifecycle.closing));
					}
				},
				onDeleted: () => {
					removeSession(sessionID);
					closingByID.current.delete(sessionID);
					deletionCommandIDs.current.delete(sessionID);
					deletionObservers.current.get(sessionID)?.dispose();
					deletionObservers.current.delete(sessionID);
					if (deleteTargetRef.current?.id === sessionID) {
						deleteTargetRef.current = null;
						setDeleteTarget(null);
						setDeleteError(undefined);
						setDeleteClosingMessage(undefined);
					}
				},
				onUncertain: message => {
					if (deleteTargetRef.current?.id === sessionID) {
						setDeleteClosingMessage(undefined);
						setDeleteError(message);
					}
				},
			});
			deletionObservers.current.set(sessionID, observer);
		},
		[removeSession]
	);

	useEffect(() => {
		const observers = deletionObservers.current;
		return () => {
			clearTimeout(debounceRef.current);
			for (const observer of observers.values()) {
				observer.dispose();
			}
			observers.clear();
		};
	}, []);

	const loadRecents = useCallback(async (token?: string, append = false) => {
		const key = `recent:${DEFAULT_SESSION_OWNER}:${token ?? ''}`;
		if (inFlight.current.has(key)) {
			return;
		}
		inFlight.current.add(key);
		setState(previous => ({ ...previous, loading: true, error: undefined }));
		try {
			const page = await workflowSessionAppAPI.listSessions({
				owner: DEFAULT_SESSION_OWNER,
				pageToken: token,
				pageSize: 20,
			});
			const sessions = page.items
				.map(workflowSessionToSearchItem)
				.filter(session => session.owner === DEFAULT_SESSION_OWNER && !deletedIDs.current.has(session.id));
			recentRef.current = append ? mergeUniqBy(recentRef.current, sessions, session => session.id) : sessions;
			recentsTokenRef.current = page.nextPageToken?.trim() || undefined;
			setState(previous => {
				if (previous.query.length >= 3 || previous.searchedMessages) {
					return previous;
				}
				return {
					...previous,
					results: sessionsToSearchResults(rankLocal(recentRef.current, previous.query)),
					nextToken: recentsTokenRef.current,
					hasMore: Boolean(recentsTokenRef.current),
					loading: false,
					error: undefined,
					searchedMessages: false,
				};
			});
		} catch (error) {
			setState(previous => ({
				...previous,
				loading: false,
				error: error instanceof Error ? error.message : 'Conversations could not be loaded.',
			}));
		} finally {
			inFlight.current.delete(key);
		}
	}, []);

	const performSearch = useCallback(async (raw: string, token?: string, append = false) => {
		const query = cleanSearchQuery(raw);
		if (!query) {
			return;
		}
		const sequence = append ? requestSequence.current : ++requestSequence.current;
		const key = `search:${DEFAULT_SESSION_OWNER}:${sequence}:${query}:${token ?? ''}`;
		if (inFlight.current.has(key)) {
			return;
		}
		inFlight.current.add(key);
		setState(previous => ({ ...previous, loading: true, error: undefined }));
		try {
			const page = await workflowSessionAppAPI.searchSessions({
				owner: DEFAULT_SESSION_OWNER,
				query,
				pageToken: token,
				pageSize: 20,
			});
			if (sequence !== requestSequence.current) {
				return;
			}
			const results = sessionsToSearchResults(
				page.items
					.map(workflowSessionToSearchItem)
					.filter(session => session.owner === DEFAULT_SESSION_OWNER && !deletedIDs.current.has(session.id))
			);
			const nextToken = page.nextPageToken?.trim() || undefined;
			setState(previous => ({
				...previous,
				results: append ? mergeUniqBy(previous.results, results, result => result.searchSession.id) : results,
				nextToken,
				hasMore: Boolean(nextToken),
				loading: false,
				error: undefined,
				searchedMessages: true,
			}));
			if (!append) {
				searchCache.set(`${DEFAULT_SESSION_OWNER}:${query}`, { results, nextToken, timestamp: Date.now() });
				while (searchCache.size > 5) {
					const oldest = [...searchCache].toSorted((left, right) => left[1].timestamp - right[1].timestamp)[0];
					searchCache.delete(oldest[0]);
				}
			}
		} catch {
			if (sequence === requestSequence.current) {
				setState(previous => ({
					...previous,
					loading: false,
					hasMore: false,
					searchedMessages: true,
					error: 'Search failed. Please try again.',
				}));
			}
		} finally {
			inFlight.current.delete(key);
		}
	}, []);

	const setQuery = useCallback(
		(query: string) => {
			requestSequence.current += 1;
			clearTimeout(debounceRef.current);
			if (query.length < 3) {
				setState({
					query,
					results: sessionsToSearchResults(rankLocal(recentRef.current, query)),
					nextToken: recentsTokenRef.current,
					hasMore: Boolean(recentsTokenRef.current),
					loading: false,
					searchedMessages: false,
				});
				return;
			}
			const cached = searchCache.get(`${DEFAULT_SESSION_OWNER}:${cleanSearchQuery(query)}`);
			if (cached && Date.now() - cached.timestamp < CACHE_EXPIRY_TIME) {
				setState({
					query,
					results: cached.results.filter(result => !deletedIDs.current.has(result.searchSession.id)),
					nextToken: cached.nextToken,
					hasMore: Boolean(cached.nextToken),
					loading: false,
					searchedMessages: true,
				});
				return;
			}
			setState(previous => ({ ...previous, query, loading: true, error: undefined, searchedMessages: false }));
			debounceRef.current = setTimeout(() => {
				void performSearch(query);
			}, 300);
		},
		[performSearch]
	);
	const openSearch = useCallback(async () => {
		if (recentRef.current.length === 0) {
			await loadRecents();
		}
	}, [loadRecents]);
	const searchNow = useCallback(() => {
		clearTimeout(debounceRef.current);
		void performSearch(stateRef.current.query);
	}, [performSearch]);
	const pickSession = useCallback(
		async (session: SessionListItem) => {
			if (session.owner !== DEFAULT_SESSION_OWNER) {
				throw new Error('This conversation belongs to another application.');
			}

			await onSelectSession(session);
			setQuery('');
		},
		[onSelectSession, setQuery]
	);
	const askDeleteSession = useCallback((session: SessionListItem) => {
		deleteTargetRef.current = session;
		setDeleteTarget(session);
		const closing = closingByID.current.get(session.id);
		setDeleteError(closing?.failure?.message);
		setDeleteClosingMessage(closing?.failure ? undefined : runtimeClosingMessage(closing));
	}, []);
	const cancelDeleteConversation = useCallback(() => {
		if (!deleteLoadingRef.current) {
			deleteTargetRef.current = null;
			setDeleteTarget(null);
			setDeleteError(undefined);
			setDeleteClosingMessage(undefined);
		}
	}, []);

	const confirmDeleteConversation = useCallback(async () => {
		const target = deleteTargetRef.current;
		if (!target || deleteLoadingRef.current || deletedIDs.current.has(target.id)) {
			return;
		}
		const closing = closingByID.current.get(target.id);
		if (closing && !closing.retryable && !closing.failure) {
			return;
		}

		// Observe before issuing Delete. Deletion can finish before its receipt.
		observeDeletion(target.id);
		deleteLoadingRef.current = true;
		setDeleteLoading(true);
		setDeleteError(undefined);
		chatDiagnostics.count('runtimeSearchDeletions');
		try {
			const retryID = closing?.retryCommandID;
			const commandID = retryID ?? deletionCommandIDs.current.get(target.id);
			const retainedCommandID = commandID ?? workflowSessionCommandMeta().id;
			deletionCommandIDs.current.set(target.id, retainedCommandID);
			await runRuntimeCommand(
				target.id,
				`delete:${retainedCommandID}`,
				() => ({ meta: { id: retainedCommandID }, sessionID: target.id }),
				command => workflowSessionAppAPI.deleteSession(command),
				'Delete conversation'
			);
			void deletionObservers.current.get(target.id)?.recover('Deletion command receipt was received');
			if (!deletedIDs.current.has(target.id) && deleteTargetRef.current?.id === target.id) {
				const observed = closingByID.current.get(target.id);
				setDeleteError(observed?.failure?.message);
				setDeleteClosingMessage(
					observed?.failure
						? undefined
						: (runtimeClosingMessage(observed) ?? 'Deletion was accepted. Waiting for coordinated cleanup.')
				);
			}
		} catch (error) {
			chatDiagnostics.reportError('runtime.search-delete.failed', error, { sessionID: target.id });
			if (deleteTargetRef.current?.id === target.id) {
				setDeleteError(error instanceof Error ? error.message : 'Deletion failed.');
				setDeleteClosingMessage(undefined);
			}
			void deletionObservers.current.get(target.id)?.recover('Deletion command outcome is ambiguous');
		} finally {
			deleteLoadingRef.current = false;
			setDeleteLoading(false);
		}
	}, [observeDeletion]);

	const showSearchAllHintShortQuery =
		state.query.length > 0 && state.query.length < 3 && !state.loading && !state.searchedMessages;
	const localMode = state.query.length === 0 || showSearchAllHintShortQuery;
	const loadMore = useCallback(() => {
		if (state.loading || !state.hasMore || !state.nextToken) {
			return;
		}
		if (localMode) {
			void loadRecents(state.nextToken, true);
		} else {
			void performSearch(state.query, state.nextToken, true);
		}
	}, [loadRecents, localMode, performSearch, state]);
	const retryCurrentMode = useCallback(() => {
		if (!state.query || (state.query.length < 3 && !state.searchedMessages)) {
			void loadRecents();
		} else {
			void performSearch(state.query);
		}
	}, [loadRecents, performSearch, state.query, state.searchedMessages]);

	useEffect(() => {
		searchCache.clear();
		const current = stateRef.current;
		if (current.query && (current.query.length >= 3 || current.searchedMessages)) {
			void performSearch(current.query);
		} else {
			void loadRecents();
		}
	}, [loadRecents, performSearch, refreshKey]);

	const results = useMemo(
		() => (localMode && !state.query ? state.results.toSorted(sortConversationSearchResults) : state.results),
		[localMode, state.query, state.results]
	);

	return {
		query: state.query,
		results,
		loading: state.loading,
		stateError: state.error,
		hasMore: state.hasMore,
		searchedMessages: state.searchedMessages,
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
