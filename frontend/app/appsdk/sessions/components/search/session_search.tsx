import type { ChangeEvent, KeyboardEvent } from 'react';
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { LuSearch, LuX } from 'react-icons/lu';

import { Popover, usePopoverStore, useStoreState } from '@ariakit/react';

import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type { SessionSearchHandle, SessionSearchProps } from '@/appsdk/sessions/components/search/session_search_types';
import { SessionSearchDropdown } from '@/appsdk/sessions/components/search/session_search_dropdown';
import { useSessionDeletion } from '@/appsdk/sessions/components/search/use_session_deletion';
import { useSessionSearch } from '@/appsdk/sessions/components/search/use_session_search';

const EMPTY_IDS: readonly SessionID[] = [];

const OwnerSessionSearch = forwardRef<SessionSearchHandle, SessionSearchProps>(function OwnerSessionSearch(
	{ config, onSelectSession, refreshKey, openSessionIds = EMPTY_IDS, compact = false, onDeleted },
	ref
) {
	const inputRef = useRef<HTMLInputElement>(null);
	const gridId = useId();

	const [focusedID, setFocusedID] = useState<SessionID>();
	const [openError, setOpenError] = useState<string>();
	const selectionGeneration = useRef(0);

	const popover = usePopoverStore({
		placement: 'bottom-start',
	});

	const isOpen = useStoreState(popover, 'open');

	const openIDs = useMemo(() => new Set(openSessionIds.filter(Boolean)), [openSessionIds]);

	const search = useSessionSearch(config, refreshKey);

	const deletion = useSessionDeletion({
		config,
		source: search.source,
		openSessionIds: openIDs,
		onDeleted,
	});

	const focusedIndex = focusedID ? search.results.findIndex(result => result.searchSession.id === focusedID) : -1;

	const focusedResult = focusedIndex >= 0 ? search.results[focusedIndex] : undefined;

	const setAnchorElement = useCallback(
		(element: HTMLDivElement | null) => {
			popover.setAnchorElement(element);
		},
		[popover]
	);

	useEffect(() => {
		return () => {
			selectionGeneration.current += 1;
		};
	}, []);

	const open = useCallback(() => {
		popover.setOpen(true);
	}, [popover]);

	const close = useCallback(() => {
		popover.setOpen(false);
		setFocusedID(undefined);
	}, [popover]);

	const clear = useCallback(() => {
		selectionGeneration.current += 1;
		setOpenError(undefined);
		setFocusedID(undefined);
		search.setQuery('');
		// oxlint-disable-next-line react-hooks/exhaustive-deps
	}, [search.setQuery]);

	const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
		selectionGeneration.current += 1;
		setOpenError(undefined);
		setFocusedID(undefined);
		search.setQuery(event.currentTarget.value);
		open();
	};

	const handlePick = (item: SessionListItem) => {
		if (item.owner !== config.owner) {
			setOpenError(config.labels.ownerMismatch);
			return;
		}

		if (search.source.isDeleted(item.id)) {
			return;
		}

		const generation = ++selectionGeneration.current;

		close();
		inputRef.current?.blur();
		setOpenError(undefined);

		void Promise.resolve()
			.then(() => onSelectSession(item))
			.then(() => {
				if (selectionGeneration.current === generation) {
					search.setQuery('');
				}
			})
			.catch((error: unknown) => {
				config.onError?.('open', error, item.id);

				if (selectionGeneration.current === generation) {
					setOpenError(config.labels.openFailed);
					open();
				}
			});
	};

	const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.nativeEvent.isComposing) {
			return;
		}

		const count = search.results.length;

		switch (event.key) {
			case 'ArrowDown':
			case 'ArrowUp': {
				event.preventDefault();
				event.stopPropagation();
				open();

				if (count === 0) {
					return;
				}

				const next =
					event.key === 'ArrowDown'
						? (focusedIndex + 1) % count
						: focusedIndex < 0
							? count - 1
							: (focusedIndex - 1 + count) % count;

				setFocusedID(search.results[next].searchSession.id);
				return;
			}

			case 'Enter':
				event.preventDefault();
				event.stopPropagation();

				if (isOpen && focusedResult) {
					handlePick(focusedResult.searchSession);
				} else {
					open();

					if (search.query.trim()) {
						search.searchNow();
					}
				}
				return;

			case 'Escape':
				if (isOpen || search.query) {
					event.preventDefault();
					event.stopPropagation();
					clear();
					close();
				}
				// oxlint-disable-next-line no-useless-return
				return;

			default:
		}
	};

	useImperativeHandle(
		ref,
		() => ({
			focusInput: () => {
				inputRef.current?.focus({ preventScroll: true });
				inputRef.current?.select();
				setFocusedID(undefined);
				open();
			},
		}),
		[open]
	);

	const dialog = deletion.dialog;
	const blocked = Boolean(dialog && !deletion.canDelete(dialog.item));
	return (
		<div className="size-full min-w-0 p-0">
			<div
				ref={setAnchorElement}
				className="app-no-drag bg-base-100 border-base-300 focus-within:border-primary/40 m-0 flex h-8 min-w-0 items-center gap-2 rounded-xl border px-2 py-0 shadow-none transition-colors"
			>
				<LuSearch size={14} className="app-text-neutral ml-1 shrink-0" aria-hidden="true" />

				<input
					ref={inputRef}
					type="text"
					role="combobox"
					autoComplete="off"
					spellCheck={false}
					value={search.query}
					placeholder={config.labels.searchPlaceholder}
					aria-label={config.labels.search}
					aria-autocomplete="list"
					aria-expanded={isOpen}
					aria-haspopup="grid"
					aria-controls={isOpen ? gridId : undefined}
					aria-activedescendant={isOpen && focusedIndex >= 0 ? `${gridId}-row-${focusedIndex}` : undefined}
					data-disable-app-shortcuts="true"
					data-local-shortcuts="true"
					onChange={handleChange}
					onFocus={() => {
						setFocusedID(undefined);
						open();
					}}
					onClick={open}
					onKeyDown={handleKeyDown}
					className="placeholder:app-text-neutral min-w-0 flex-1 bg-transparent text-sm outline-none"
				/>

				{search.loading ? <span className="loading loading-dots loading-sm shrink-0" /> : null}

				{search.query ? (
					<button
						type="button"
						className="btn btn-ghost btn-xs btn-circle size-5 min-h-0 shrink-0 p-0"
						aria-label="Clear search"
						onMouseDown={event => {
							event.preventDefault();
						}}
						onClick={() => {
							clear();
							inputRef.current?.focus({ preventScroll: true });
							open();
						}}
					>
						<LuX size={13} aria-hidden="true" />
					</button>
				) : null}
			</div>

			<Popover
				store={popover}
				portal
				sameWidth
				gutter={compact ? 8 : 12}
				overflowPadding={8}
				autoFocusOnShow={false}
				autoFocusOnHide={false}
				aria-label={config.labels.search}
				className="app-no-drag z-999 max-w-[calc(100vw-1rem)] outline-none"
			>
				{deletion.notice ? (
					<div
						// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
						role="status"
						className={`bg-base-200 border-base-content/10 mb-1 flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
							deletion.notice.error ? 'text-warning' : 'text-base-content/70'
						}`}
					>
						<span className="min-w-0 flex-1 wrap-break-word">{deletion.notice.message}</span>
						<button
							type="button"
							className="btn btn-ghost btn-xs btn-circle shrink-0"
							onClick={deletion.dismissNotice}
							aria-label="Dismiss deletion status"
						>
							<LuX size={13} aria-hidden="true" />
						</button>
					</div>
				) : null}

				{openError ? (
					<div role="alert" className="alert alert-error mb-1 rounded-xl p-2 text-xs">
						{openError}
					</div>
				) : null}

				<SessionSearchDropdown
					id={gridId}
					config={config}
					query={search.query}
					results={search.results}
					searchingContent={search.searchingContent}
					loading={search.loading}
					error={search.error}
					hasMore={search.hasMore}
					focusedIndex={focusedIndex}
					openSessionIds={openIDs}
					canDelete={deletion.canDelete}
					onPick={handlePick}
					onAskDelete={item => {
						if (deletion.canDelete(item)) {
							close();
							deletion.askDelete(item);
						}
					}}
					onLoadMore={search.loadMore}
					onRetry={search.retry}
				/>
			</Popover>

			<ModalConfirmDialog
				isOpen={dialog !== undefined}
				onClose={deletion.dismiss}
				onConfirm={deletion.confirm}
				closeOnConfirm={false}
				confirmDisabled={blocked}
				title={config.labels.deleteTitle}
				confirmTone="error"
				confirmLabel={dialog?.retry ? 'Retry deletion' : 'Delete'}
				error={blocked ? 'Close the open Session before deleting it.' : undefined}
				message={dialog ? config.labels.deleteMessage(dialog.item.title) : undefined}
			/>
		</div>
	);
});

/**
 * Owner changes replace the complete search scope, including its cache,
 * active requests, deletion observers, selection and query.
 */
export const SessionSearch = forwardRef<SessionSearchHandle, SessionSearchProps>(function SessionSearch(props, ref) {
	if (!props.config.owner.trim()) {
		throw new Error('SessionSearch requires an explicit Session owner.');
	}

	return <OwnerSessionSearch key={props.config.owner} {...props} ref={ref} />;
});
