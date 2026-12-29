import type { ChangeEvent, KeyboardEvent } from 'react';
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { LuSearch } from 'react-icons/lu';

import { Popover, usePopoverStore, useStoreState } from '@ariakit/react';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import { DeleteConfirmationModal } from '@/appsdk/app/components/patterns/delete_confirmation_modal';

import { chatDiagnostics } from '@/chats/lib/chat_diagnostics';
import { ConversationSearchDropdown } from '@/chats/search/conversation_search_dropdown';
import { useConversationSearch } from '@/chats/search/use_conversation_search';
import { workflowSessionDeleteMessage, workflowSessionLabels } from '@/chats/workflowsession/conversation_labels';

export interface ConversationSearchHandle {
	focusInput: () => void;
}

interface ConversationSearchProps {
	onSelectSession: (item: SessionListItem) => Promise<void>;
	refreshKey: number;
	openSessionIds: string[];
	compact: boolean;
}

export const ConversationSearch = forwardRef<ConversationSearchHandle, ConversationSearchProps>(
	function ConversationSearch({ onSelectSession, refreshKey, openSessionIds, compact }, ref) {
		const inputRef = useRef<HTMLInputElement>(null);
		const [focusedIndex, setFocusedIndex] = useState(-1);

		const popover = usePopoverStore({
			placement: 'bottom-start',
		});

		const isOpen = useStoreState(popover, 'open');
		const openSessionIdSet = useMemo(() => new Set(openSessionIds.filter(Boolean)), [openSessionIds]);

		const {
			query,
			results,
			loading,
			stateError,
			hasMore,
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
		} = useConversationSearch({
			onSelectSession,
			refreshKey,
		});

		const setAnchorElement = useCallback(
			(el: HTMLDivElement | null) => {
				popover.setAnchorElement(el);
			},
			[popover]
		);

		const handleFocus = useCallback(() => {
			popover.setOpen(true);
			void openSearch();
		}, [openSearch, popover]);

		const handleInputChange = useCallback(
			(event: ChangeEvent<HTMLInputElement>) => {
				const value = event.target.value;

				if (!isOpen && value.trim()) {
					popover.setOpen(true);
				}

				setFocusedIndex(-1);
				setQuery(value);
			},
			[isOpen, popover, setQuery]
		);

		const handlePick = useCallback(
			(session: SessionListItem) => {
				popover.setOpen(false);
				setFocusedIndex(-1);
				inputRef.current?.blur();
				void pickSession(session).catch((error: unknown) => {
					chatDiagnostics.reportError('runtime.search-open.failed', error, { sessionID: session.id });
				});
			},
			[pickSession, popover]
		);

		const handleKeyDown = useCallback(
			(event: KeyboardEvent<HTMLInputElement>) => {
				if (!isOpen) {
					return;
				}

				switch (event.key) {
					case 'ArrowDown':
						event.preventDefault();
						if (results.length > 0) {
							setFocusedIndex(index => (index + 1) % results.length);
						}
						break;

					case 'ArrowUp':
						event.preventDefault();
						if (results.length > 0) {
							setFocusedIndex(index => (index - 1 + results.length) % results.length);
						}
						break;

					case 'Enter':
						event.preventDefault();
						if (focusedIndex >= 0 && focusedIndex < results.length) {
							handlePick(results[focusedIndex].searchSession);
						} else if (!loading && query.trim()) {
							searchNow();
						}
						break;

					case 'Escape':
						popover.setOpen(false);
						setFocusedIndex(-1);
						if (query) {
							setQuery('');
						}
						break;
					default:
					// Not handled.
				}
			},
			[focusedIndex, handlePick, isOpen, loading, popover, query, results, searchNow, setQuery]
		);

		useImperativeHandle(ref, () => ({
			focusInput: () => {
				inputRef.current?.focus();
			},
		}));

		return (
			<div className="size-full p-0">
				<div
					ref={setAnchorElement}
					className="bg-base-100 border-base-300 focus-within:border-base-300 m-0 flex h-8 items-center rounded-xl border px-2 py-0 shadow-none transition-colors"
				>
					<LuSearch size={14} className="app-text-neutral mx-2 shrink-0" />

					<input
						ref={inputRef}
						type="text"
						value={query}
						onChange={handleInputChange}
						onFocus={handleFocus}
						onKeyDown={handleKeyDown}
						placeholder={workflowSessionLabels.searchPlaceholder}
						className="placeholder:app-text-neutral w-full bg-transparent text-sm outline-none"
						spellCheck={false}
					/>

					{loading && <span className="loading loading-dots loading-sm" />}
				</div>

				<Popover
					store={popover}
					portal
					sameWidth
					className="app-no-drag z-999"
					gutter={compact ? 8 : 12}
					autoFocusOnShow={false}
					autoFocusOnHide={false}
				>
					<ConversationSearchDropdown
						results={results}
						loading={loading}
						error={stateError}
						hasMore={hasMore}
						onLoadMore={loadMore}
						onRetry={retryCurrentMode}
						focusedIndex={focusedIndex}
						onPick={handlePick}
						onAskDelete={askDeleteSession}
						query={query}
						showSearchAllHintShortQuery={showSearchAllHintShortQuery}
						openSessionIdSet={openSessionIdSet}
					/>
				</Popover>

				<DeleteConfirmationModal
					isOpen={!!deleteTarget}
					onClose={cancelDeleteConversation}
					onConfirm={confirmDeleteConversation}
					title={
						deleteError
							? 'Deletion failed. Retry?'
							: deleteClosingMessage
								? 'Deletion in progress'
								: 'Delete conversation?'
					}
					message={
						deleteError
							? `${deleteError}\n\nThe conversation remains available. Retry deletion when ready.`
							: deleteClosingMessage
								? deleteClosingMessage
								: workflowSessionDeleteMessage(deleteTarget?.title)
					}
					confirmButtonText={deleteLoading ? 'Deleting…' : deleteError ? 'Retry deletion' : 'Delete'}
				/>
			</div>
		);
	}
);
