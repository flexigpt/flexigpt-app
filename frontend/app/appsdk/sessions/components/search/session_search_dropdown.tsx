import { Fragment, useCallback, useEffect, useMemo, useRef } from 'react';

import type { SessionSearchConfig } from '@/appsdk/sessions/components/search/session_search_types';
import type { SearchResult } from '@/appsdk/sessions/components/search/session_search_utils';
import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import { SessionSearchRow } from '@/appsdk/sessions/components/search/session_search_row';
import { sessionSearchDate } from '@/appsdk/sessions/components/search/session_search_utils';

interface SessionSearchDropdownProps {
	id: string;
	config: SessionSearchConfig;
	query: string;
	results: SearchResult[];
	searchingContent: boolean;
	loading: boolean;
	error?: string;
	hasMore: boolean;
	focusedIndex: number;
	openSessionIds: ReadonlySet<SessionID>;
	canDelete: (item: SessionListItem) => boolean;
	onPick: (item: SessionListItem) => void;
	onAskDelete: (item: SessionListItem) => void;
	onLoadMore: () => void;
	onRetry: () => void;
}

function calendarDay(date: Date): number {
	return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function dateGroupLabel(date: Date, today: Date): string {
	const days = (calendarDay(today) - calendarDay(date)) / 86_400_000;

	if (days === 0) {
		return 'Today';
	}

	if (days === 1) {
		return 'Yesterday';
	}

	if (days > 1 && days < 7) {
		return 'Previous 7 days';
	}

	if (days >= 7 && days < 30) {
		return 'Previous 30 days';
	}

	return date.toLocaleDateString(undefined, {
		month: 'long',
		year: 'numeric',
	});
}

export function SessionSearchDropdown({
	id,
	config,
	query,
	results,
	searchingContent,
	loading,
	error,
	hasMore,
	focusedIndex,
	openSessionIds,
	canDelete,
	onPick,
	onAskDelete,
	onLoadMore,
	onRetry,
}: SessionSearchDropdownProps) {
	const scrollRef = useRef<HTMLDivElement>(null);
	const labels = config.labels;

	const trimmed = query.trim();

	const recent = !trimmed && !searchingContent;
	const titleOnly = Boolean(trimmed) && !searchingContent;

	const groupLabels = useMemo(() => {
		if (!recent) {
			return [];
		}
		// oxlint-disable-next-line react/purity
		const today = new Date();
		return results.map(result => dateGroupLabel(sessionSearchDate(result.searchSession), today));
	}, [recent, results]);

	const handleScroll = useCallback(() => {
		const container = scrollRef.current;

		if (!container || !hasMore || loading || error) {
			return;
		}

		const remaining = container.scrollHeight - container.clientHeight - container.scrollTop;

		if (remaining <= Math.max(80, container.clientHeight * 0.2)) {
			onLoadMore();
		}
	}, [error, hasMore, loading, onLoadMore]);

	useEffect(() => {
		if (focusedIndex < 0) {
			return;
		}

		const row = scrollRef.current?.querySelector<HTMLElement>(`[data-index="${focusedIndex}"]`);

		row?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
	}, [focusedIndex]);

	useEffect(() => {
		const container = scrollRef.current;

		if (container) {
			container.scrollTop = 0;
		}
	}, [query, searchingContent]);

	const heading = recent
		? (labels.titles ?? 'Recent')
		: titleOnly
			? (labels.titleMatches ?? 'Title matches')
			: labels.matches;

	const hint = recent
		? (labels.typeToSearch ?? 'Type to search')
		: titleOnly
			? (labels.searchAllHint ?? 'Press Enter to search all content')
			: labels.searched;

	return (
		<div className="bg-base-200 border-base-content/10 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border shadow-xl">
			<div className="text-base-content/65 border-base-300 flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-1 border-b px-3 py-2 text-xs">
				<span className="min-w-0 truncate font-medium">{heading}</span>

				<span className="min-w-0 truncate">{hint}</span>
			</div>

			<div
				ref={scrollRef}
				onScroll={handleScroll}
				className="app-scrollbar-thin max-h-[min(60dvh,32rem)] min-h-0 overflow-y-auto overscroll-contain p-1"
			>
				<div id={id} role="grid" aria-label={labels.search} aria-busy={loading} aria-rowcount={results.length}>
					{results.map((result, index) => {
						const session = result.searchSession;

						const group = groupLabels[index];
						const firstInGroup = group !== undefined && group !== groupLabels[index - 1];

						return (
							<Fragment key={session.id}>
								{firstInGroup ? (
									<div
										role="presentation"
										className="text-base-content/55 px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wide uppercase"
									>
										{group}
									</div>
								) : null}

								<SessionSearchRow
									id={`${id}-row-${index}`}
									index={index}
									result={result}
									config={config}
									focused={focusedIndex === index}
									open={openSessionIds.has(session.id)}
									canDelete={canDelete(session)}
									onPick={onPick}
									onAskDelete={onAskDelete}
								/>
							</Fragment>
						);
					})}
				</div>

				{!loading && !error && results.length === 0 ? (
					<div className="text-base-content/65 px-4 py-8 text-center text-sm">
						{recent ? labels.empty : (labels.noMatches ?? 'No matching results.')}
					</div>
				) : null}

				{error ? (
					<div role="alert" className="text-error flex flex-col items-center gap-2 p-4 text-center text-sm">
						<span>{error}</span>

						<button type="button" className="btn btn-sm btn-primary rounded-xl" onClick={onRetry}>
							{labels.retry ?? 'Retry'}
						</button>
					</div>
				) : null}

				{loading ? (
					<output className="text-base-content/60 flex items-center justify-center gap-2 py-4 text-xs">
						<span className="loading loading-dots loading-sm" aria-hidden="true" />

						{results.length > 0 ? 'Loading more…' : 'Searching…'}
					</output>
				) : null}

				{!loading && !error && hasMore ? (
					<div className="flex justify-center py-2">
						<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onLoadMore}>
							{labels.loadMore ?? 'Load more'}
						</button>
					</div>
				) : null}

				{!loading && !error && !hasMore && results.length > 0 && searchingContent ? (
					<div className="text-base-content/55 border-base-300 mt-1 border-t py-2 text-center text-xs">
						{labels.endOfResults ?? 'End of results'}
					</div>
				) : null}
			</div>
		</div>
	);
}
