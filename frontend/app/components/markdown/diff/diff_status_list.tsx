import type { ReactNode } from 'react';
import { useId, useState } from 'react';

import type { Status } from '@/components/markdown/diff/diff_apply_model';
import { isDiffApplyOutcomeComplete } from '@/components/markdown/diff/diff_apply_model';

type Bucket = 'pending' | 'ready' | 'needs-info' | 'blocked' | 'partial' | 'applied';

const PAGE_SIZE = 24;

const BUCKETS: Array<{ key: Bucket; label: string }> = [
	{ key: 'pending', label: 'Review pending' },
	{ key: 'ready', label: 'Ready' },
	{ key: 'needs-info', label: 'Needs info' },
	{ key: 'blocked', label: 'Blocked' },
	{ key: 'partial', label: 'Partial' },
	{ key: 'applied', label: 'Applied' },
];

function bucketFor(status: Status): Bucket {
	if (isDiffApplyOutcomeComplete(status)) {
		return 'applied';
	}
	if (status === 'blocked' || status === 'needs-info' || status === 'ready' || status === 'partial') {
		return status;
	}
	return 'pending';
}

export function DiffStatusList<T>({
	items,
	itemKey,
	status,
	renderItem,
	label,
	initialItemKey,
	className = '',
}: {
	items: T[];
	itemKey: (item: T) => string;
	status: (item: T) => Status;
	renderItem: (item: T) => ReactNode;
	label: string;
	initialItemKey?: string;
	className?: string;
}) {
	const id = useId();
	const [page, setPage] = useState(0);
	const [selected, setSelected] = useState<Bucket>(() => {
		const initial = items.find(item => itemKey(item) === initialItemKey);
		return initial ? bucketFor(status(initial)) : 'pending';
	});
	const groups = BUCKETS.map(bucket => ({
		...bucket,
		items: items.filter(item => bucketFor(status(item)) === bucket.key),
	})).filter(bucket => bucket.items.length > 0);
	const active = groups.find(group => group.key === selected) ?? groups[0];

	if (!active) {
		return <p className="text-base-content/60 p-3 text-xs">No changes in this scope.</p>;
	}
	const pageCount = Math.max(1, Math.ceil(active.items.length / PAGE_SIZE));
	const focusedIndex = initialItemKey ? active.items.findIndex(item => itemKey(item) === initialItemKey) : -1;
	const requestedPage = page === 0 && focusedIndex >= PAGE_SIZE ? Math.floor(focusedIndex / PAGE_SIZE) : page;
	const currentPage = Math.min(requestedPage, pageCount - 1);
	const visibleItems = active.items.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

	return (
		<div className={`flex min-h-0 flex-col overflow-hidden ${className}`}>
			<div role="tablist" aria-label={label} className="flex shrink-0 flex-wrap gap-1 border-b p-2">
				{groups.map((group, index) => (
					<button
						key={group.key}
						id={`${id}-tab-${group.key}`}
						type="button"
						role="tab"
						aria-selected={active.key === group.key}
						aria-controls={`${id}-panel`}
						tabIndex={active.key === group.key ? 0 : -1}
						className={`btn btn-xs rounded-lg ${active.key === group.key ? 'btn-neutral' : 'btn-ghost'}`}
						onClick={() => {
							setPage(0);
							setSelected(group.key);
						}}
						onKeyDown={event => {
							// oxlint-disable-next-line no-useless-assignment
							let next = index;
							if (event.key === 'ArrowRight') {
								next = (index + 1) % groups.length;
							} else if (event.key === 'ArrowLeft') {
								next = (index - 1 + groups.length) % groups.length;
							} else if (event.key === 'Home') {
								next = 0;
							} else if (event.key === 'End') {
								next = groups.length - 1;
							} else {
								return;
							}
							event.preventDefault();
							setPage(0);
							setSelected(groups[next].key);
							// oxlint-disable-next-line unicorn/prefer-query-selector
							document.getElementById(`${id}-tab-${groups[next].key}`)?.focus();
						}}
					>
						<span className={group.key === 'pending' ? 'text-warning' : ''}>
							{group.label} ({group.items.length})
						</span>
					</button>
				))}
			</div>
			<div
				id={`${id}-panel`}
				role="tabpanel"
				aria-labelledby={`${id}-tab-${active.key}`}
				tabIndex={0}
				className="app-scrollbar-thin min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3"
			>
				{visibleItems.map(item => (
					<div key={itemKey(item)}>{renderItem(item)}</div>
				))}
			</div>
			{pageCount > 1 ? (
				<div className="flex shrink-0 items-center justify-between gap-2 border-t p-2 text-xs">
					<button
						type="button"
						className="btn btn-ghost btn-xs"
						disabled={currentPage === 0}
						onClick={() => {
							setPage(currentPage - 1);
						}}
					>
						Previous
					</button>
					<output>
						Page {currentPage + 1} of {pageCount}
					</output>
					<button
						type="button"
						className="btn btn-ghost btn-xs"
						disabled={currentPage + 1 >= pageCount}
						onClick={() => {
							setPage(currentPage + 1);
						}}
					>
						Next
					</button>
				</div>
			) : null}
		</div>
	);
}

/**
 * The initial pending-first order is fixed for one mounted presentation.
 * Existing rows keep their positions when their status changes.
 */
export function StableDiffRows<T>({
	items,
	itemKey,
	completed,
	children,
}: {
	items: T[];
	itemKey: (item: T) => string;
	completed: (item: T) => boolean;
	children: (item: T) => ReactNode;
}) {
	const [initialKeys] = useState(() =>
		[...items.filter(item => !completed(item)), ...items.filter(item => completed(item))].map(i => {
			return itemKey(i);
		})
	);
	const rank = new Map(initialKeys.map((key, index) => [key, index]));
	const ordered = items
		.map((item, index) => ({
			item,
			rank: rank.get(itemKey(item)) ?? initialKeys.length + index,
		}))
		.toSorted((left, right) => left.rank - right.rank);

	return ordered.map(({ item }) => <div key={itemKey(item)}>{children(item)}</div>);
}
