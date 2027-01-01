import { useMemo, useState } from 'react';
import { LuChevronDown, LuChevronRight, LuFolder, LuList, LuX } from 'react-icons/lu';

import type { DiffFile } from '@/appsdk/app/components/diff/unified_diff';
import { diffLocationLabel } from '@/appsdk/app/components/diff/unified_diff';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { EmptyState } from '@/appsdk/app/components/patterns/empty_state';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';
import { SearchableMenuInput } from '@/appsdk/app/components/searchmenu/searchable_menu';
import { rankSearchableItems } from '@/appsdk/app/components/searchmenu/searchable_menu_utils';

import type { ReviewBoard, ReviewItem, ReviewItemState } from '@/codereviews/spec';
import { ReviewIntegrations } from '@/codereviews/components/review_integrations';
import { fileReviewCounts, severityRank } from '@/codereviews/lib/annotations';

interface FilePanelProps {
	board: ReviewBoard;
	selectedPath: string;
	collapsed: ReadonlySet<string>;
	onSelect: (path: string) => void;
	onToggle: (path: string) => void;
	onCollapseAll: (collapsed: boolean) => void;
	onSummary: () => void;
}

function directory(file: DiffFile): string {
	const slash = file.path.lastIndexOf('/');
	return slash < 0 ? '' : file.path.slice(0, slash);
}

export function ReviewFilesPanel({
	board,
	selectedPath,
	collapsed,
	onSelect,
	onToggle,
	onCollapseAll,
	onSummary,
}: FilePanelProps) {
	const [query, setQuery] = useState('');
	const [integrationsOpen, setIntegrationsOpen] = useState(false);

	const files = useMemo(
		() =>
			rankSearchableItems(board.snapshot.files, {
				query,
				getKey: item => item.path,
				getFields: item => [
					{ value: item.path, weight: 5 },
					{ value: item.oldPath, weight: 2 },
				],
			}),
		[board.snapshot.files, query]
	);

	const groups = useMemo(() => Map.groupBy(files, directory), [files]);

	const staleSummary = Boolean(board.summary) && board.summarySnapshotID !== board.snapshot.id;

	return (
		<section className="flex size-full min-h-0 min-w-0 flex-col">
			<header className="flex min-h-10 items-center justify-between gap-2 px-2">
				<h2 className="flex items-center gap-2 text-xs font-medium">
					<LuFolder size={15} />
					Files ({board.snapshot.files.length})
				</h2>

				<div className="flex gap-1">
					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						onClick={() => {
							onCollapseAll(true);
						}}
					>
						Collapse
					</button>

					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						onClick={() => {
							onCollapseAll(false);
						}}
					>
						Expand
					</button>
				</div>
			</header>

			<div className="space-y-2 px-2 pb-2 text-xs">
				<details
					className="bg-base-100 rounded-xl p-2"
					onToggle={event => {
						setIntegrationsOpen(event.currentTarget.open);
					}}
				>
					<summary className="cursor-pointer font-medium">Source and integrations</summary>

					<div className="mt-2 space-y-2">
						<p className="text-base-content/70 wrap-break-word">
							{board.snapshot.remote
								? `${board.snapshot.remote.host}/${board.snapshot.remote.repository} #${board.snapshot.remote.number}`
								: board.snapshot.source.kind === 'git'
									? `${board.snapshot.source.root} · ${board.snapshot.source.mode}`
									: board.snapshot.source.kind === 'url'
										? board.snapshot.source.url
										: board.snapshot.title}
						</p>

						<p className="text-base-content/50">Captured {new Date(board.snapshot.capturedAt).toLocaleString()}</p>

						{integrationsOpen ? (
							<ReviewIntegrations
								host={board.snapshot.remote?.provider === 'gitlab' ? board.snapshot.remote.host : 'gitlab.com'}
							/>
						) : null}
					</div>
				</details>

				{board.snapshot.description ? (
					<details className="bg-base-100 rounded-xl p-2">
						<summary className="cursor-pointer font-medium">Description</summary>
						<p className="app-scrollbar-thin mt-2 max-h-52 overflow-auto wrap-break-word whitespace-pre-wrap">
							{board.snapshot.description}
						</p>
					</details>
				) : null}

				<details className="bg-base-100 rounded-xl p-2">
					<summary className="cursor-pointer font-medium">AI summary</summary>

					{staleSummary ? <p className="text-warning mt-1">This summary is for an earlier source.</p> : null}

					{board.summary ? (
						<p className="app-scrollbar-thin mt-2 max-h-52 overflow-auto wrap-break-word whitespace-pre-wrap">
							{board.summary}
						</p>
					) : null}

					<button type="button" className="btn btn-ghost btn-xs mt-2 rounded-lg" onClick={onSummary}>
						{board.summary ? 'Request another summary' : 'Request summary'}
					</button>
				</details>

				{board.snapshot.remoteComments.some(comment => !comment.location) ? (
					<details className="bg-base-100 rounded-xl p-2">
						<summary className="cursor-pointer font-medium">General discussion</summary>

						{board.snapshot.remoteComments
							.filter(comment => !comment.location)
							.map(comment => (
								<div key={comment.id} className="border-base-content/10 mt-2 border-t pt-2">
									<p className="font-medium">{comment.author}</p>
									<p className="mt-1 wrap-break-word whitespace-pre-wrap">{comment.body}</p>
								</div>
							))}
					</details>
				) : null}

				<SearchableMenuInput
					open={false}
					query={query}
					onQueryChange={setQuery}
					placeholder="Filter files..."
					onEnterFirstResult={() => {
						if (files[0]) {
							onSelect(files[0].path);
						}
					}}
				/>
			</div>

			<div className="app-scrollbar-thin min-h-0 flex-1 space-y-1 overflow-auto p-1">
				{[...groups].map(([folder, group]) => (
					<details key={folder} open className="text-xs">
						<summary className="text-base-content/65 cursor-pointer truncate px-2 py-1 font-medium">
							{folder || 'Repository root'}
						</summary>

						{group.map(file => {
							const counts = fileReviewCounts(file, board.items);

							return (
								<div
									key={file.id}
									className={`flex min-w-0 items-start gap-1 rounded-lg p-1 ${
										selectedPath === file.path ? 'bg-primary/10' : 'hover:bg-base-100'
									}`}
								>
									<button
										type="button"
										className="btn btn-ghost btn-xs btn-circle"
										aria-label={`Toggle ${file.path}`}
										onClick={() => {
											onToggle(file.path);
										}}
									>
										{collapsed.has(file.path) ? <LuChevronRight size={12} /> : <LuChevronDown size={12} />}
									</button>

									<button
										type="button"
										className="min-w-0 flex-1 pt-1 text-left"
										title={file.path}
										onClick={() => {
											onSelect(file.path);
										}}
									>
										<span className="block truncate font-mono">{file.path.split('/').at(-1)}</span>

										<span className="mt-1 flex flex-wrap gap-2 text-[10px]">
											<span className="text-success">+{file.additions}</span>
											<span className="text-error">-{file.deletions}</span>
											{counts.staged ? <span>{counts.staged} staged</span> : null}
											{counts.ai ? <span>{counts.ai} AI</span> : null}
											{counts.sent ? <span>{counts.sent} sent</span> : null}
										</span>
									</button>
								</div>
							);
						})}
					</details>
				))}

				{files.length === 0 ? <EmptyState>No matching files.</EmptyState> : null}
			</div>
		</section>
	);
}

interface JumpPanelProps {
	board: ReviewBoard;
	selectedID?: string;
	onJump: (item: ReviewItem) => void;
	onDismiss: (ids: string[]) => void;
	onReanchor: (item: ReviewItem) => void;
	disabled: boolean;
}

type Filter = 'all' | ReviewItemState;

export function ReviewJumpPanel({ board, selectedID, onJump, onDismiss, onReanchor, disabled }: JumpPanelProps) {
	const [filter, setFilter] = useState<Filter>('all');
	const [sort, setSort] = useState<'severity' | 'file'>('severity');
	const [dismiss, setDismiss] = useState<string[]>([]);

	const items = useMemo(() => {
		const fileOrder = new Map(board.snapshot.files.map((file, index) => [file.path, index]));

		const fileCompare = (a: ReviewItem, b: ReviewItem) =>
			(fileOrder.get(a.anchor.path) ?? Number.MAX_SAFE_INTEGER) -
				(fileOrder.get(b.anchor.path) ?? Number.MAX_SAFE_INTEGER) || a.anchor.start - b.anchor.start;

		return board.items
			.filter(item => filter === 'all' || item.state === filter)
			.toSorted((a, b) =>
				sort === 'severity'
					? severityRank(a.severity) - severityRank(b.severity) || fileCompare(a, b)
					: fileCompare(a, b)
			);
	}, [board.items, board.snapshot.files, filter, sort]);

	const grouped = Map.groupBy(items, item => (sort === 'file' ? item.anchor.path : (item.severity ?? 'Other')));

	return (
		<section className="flex size-full min-h-0 min-w-0 flex-col">
			<header className="flex min-h-10 items-center gap-2 px-2 text-xs font-medium">
				<LuList size={15} />
				Comments ({board.items.length})
			</header>

			<div className="space-y-2 px-2 pb-2">
				<div className="flex flex-wrap gap-1">
					{(['all', 'ai', 'staged', 'sent'] as const).map(value => (
						<button
							key={value}
							type="button"
							aria-pressed={filter === value}
							className={`btn btn-xs rounded-lg ${filter === value ? 'btn-neutral' : 'btn-ghost'}`}
							onClick={() => {
								setFilter(value);
							}}
						>
							{value === 'ai' ? 'AI' : `${value[0].toUpperCase()}${value.slice(1)}`}{' '}
							{value === 'all' ? board.items.length : board.items.filter(item => item.state === value).length}
						</button>
					))}
				</div>

				<select
					className="select select-xs w-full rounded-lg"
					aria-label="Sort comments"
					value={sort}
					onChange={event => {
						setSort(event.currentTarget.value === 'file' ? 'file' : 'severity');
					}}
				>
					<option value="severity">Severity</option>
					<option value="file">File order</option>
				</select>
			</div>

			<div className="app-scrollbar-thin min-h-0 flex-1 space-y-3 overflow-auto p-1">
				{[...grouped].map(([label, members]) => {
					const ai = members.filter(item => item.state === 'ai');

					return (
						<section key={label}>
							<div className="flex min-w-0 items-center justify-between gap-1 px-2 py-1">
								<h3 className="text-base-content/60 truncate text-[11px] font-semibold uppercase">{label}</h3>

								{ai.length > 1 ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs text-error rounded-lg"
										disabled={disabled}
										onClick={() => {
											setDismiss(ai.map(item => item.id));
										}}
									>
										Dismiss {ai.length} AI
									</button>
								) : null}
							</div>

							{members.map(item => (
								<article
									key={item.id}
									className={`mb-1 flex min-w-0 items-start gap-1 rounded-xl p-2 ${
										selectedID === item.id ? 'bg-primary/10' : 'bg-base-100'
									}`}
								>
									<div className="min-w-0 flex-1">
										<button
											type="button"
											className="block w-full min-w-0 text-left"
											onClick={() => {
												onJump(item);
											}}
										>
											<span className="block truncate font-mono text-[11px]">{diffLocationLabel(item.anchor)}</span>

											<span className="mt-1 line-clamp-2 text-xs wrap-break-word">
												{item.body || 'Code suggestion'}
											</span>
										</button>

										<div className="mt-1 flex flex-wrap gap-1">
											<StatusBadge>{item.state === 'ai' ? 'AI' : item.state}</StatusBadge>

											{item.outdated ? (
												<>
													<StatusBadge tone="warning">Outdated</StatusBadge>
													<button
														type="button"
														className="btn btn-ghost btn-xs rounded-lg"
														disabled={disabled}
														onClick={() => {
															onReanchor(item);
														}}
													>
														Re-anchor
													</button>
												</>
											) : null}
										</div>
									</div>

									{item.state === 'ai' ? (
										<button
											type="button"
											className="btn btn-ghost btn-xs btn-circle text-error"
											aria-label="Dismiss finding"
											disabled={disabled}
											onClick={() => {
												onDismiss([item.id]);
											}}
										>
											<LuX size={12} />
										</button>
									) : null}
								</article>
							))}
						</section>
					);
				})}

				{items.length === 0 ? <EmptyState className="text-xs">No comments match this filter.</EmptyState> : null}
			</div>

			<ModalConfirmDialog
				isOpen={dismiss.length > 0}
				title="Dismiss AI findings?"
				message={`Dismiss ${dismiss.length} unstaged AI findings? Staged and sent comments are not affected.`}
				confirmTone="warning"
				confirmLabel="Dismiss findings"
				onClose={() => {
					setDismiss([]);
				}}
				onConfirm={() => {
					const current = new Set(board.items.filter(item => item.state === 'ai').map(item => item.id));

					onDismiss(dismiss.filter(id => current.has(id)));
				}}
			/>
		</section>
	);
}
