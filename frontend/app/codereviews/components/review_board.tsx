import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LuChevronDown, LuChevronRight, LuSparkles } from 'react-icons/lu';

import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import type { DiffViewAnnotation } from '@/appsdk/app/components/diff/diff_hunk_view';
import type { DiffAnchor, DiffFile, DiffHunk, DiffLocation } from '@/appsdk/app/components/diff/unified_diff';
import { DiffHunkView } from '@/appsdk/app/components/diff/diff_hunk_view';
import {
	diffSideLines,
	findAnchorHunk,
	hunkIsWhitespaceOnly,
	makeDiffAnchor,
} from '@/appsdk/app/components/diff/unified_diff';
import { EmptyState } from '@/appsdk/app/components/patterns/empty_state';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { AnnotationActions } from '@/codereviews/components/annotation_card';
import type { ReviewBoard as ReviewBoardValue, ReviewEdit } from '@/codereviews/spec';
import { AnnotationCard } from '@/codereviews/components/annotation_card';
import { AnnotationEditor } from '@/codereviews/components/annotation_editor';
import { readReviewContext } from '@/codereviews/integration/review_context';
import { fileReviewCounts } from '@/codereviews/lib/annotations';

const AnnotationRegistry = createContext<Map<string, HTMLDivElement> | undefined>(undefined);

export interface InlineReviewEdit {
	id?: string;
	value: ReviewEdit;
	followUp?: boolean;
}

export interface ReviewJump {
	path: string;
	itemID?: string;
	sequence: number;
}

interface ReviewBoardProps {
	board: ReviewBoardValue;
	mode: 'split' | 'unified';
	single: boolean;
	path: string;
	collapsed: ReadonlySet<string>;
	showAI: boolean;
	ignoreWhitespace: boolean;
	locked: boolean;
	edit?: InlineReviewEdit;
	jump?: ReviewJump;
	reanchorID?: string;

	actions: AnnotationActions;

	onToggleFile: (path: string) => void;
	onSelectFile: (path: string) => void;
	onSelect: (anchor: DiffAnchor) => void;
	onSave: (edit: ReviewEdit) => void;
	onCancel: () => void;
	onReviewFile: (path: string) => void;
	onReviewHunk: (path: string, id: string) => void;
	onAsk: (anchor: DiffAnchor) => void;
	onError: (cause: unknown) => void;
}

interface ContextProps {
	board: ReviewBoardValue;
	file: DiffFile;
	hunk: DiffHunk;
	direction: 'above' | 'below';
}

function ContextExpansion({ board, file, hunk, direction }: ContextProps) {
	const [lines, setLines] = useState<string[]>([]);
	const [exhausted, setExhausted] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const request = useRef<AbortController | null>(null);

	const read = readReviewContext;
	const side = file.newPath ? 'new' : 'old';

	const hunkLines = diffSideLines(hunk, side);
	const first = hunkLines[0]?.[side];
	const last = hunkLines.at(-1)?.[side];

	useEffect(() => {
		return () => {
			request.current?.abort();
		};
	}, []);

	if (
		!board.snapshot.capabilities.expandContext ||
		first === undefined ||
		last === undefined ||
		(direction === 'above' && first === 1)
	) {
		return null;
	}

	const expand = async () => {
		if (request.current) {
			return;
		}

		const count = direction === 'above' ? Math.min(20, first - 1 - lines.length) : 20;

		if (count <= 0) {
			setExhausted(true);
			return;
		}

		const start = direction === 'above' ? first - lines.length - count : last + 1 + lines.length;

		const controller = new AbortController();
		request.current = controller;

		setBusy(true);
		setError('');

		try {
			const result = await read(board.snapshot, file.path, side, start, count, controller.signal);

			controller.signal.throwIfAborted();

			if (result.snapshotID !== board.snapshot.id || result.start !== start || result.lines.length > count) {
				throw new Error('The surrounding context belongs to another source revision.');
			}

			setLines(previous => (direction === 'above' ? [...result.lines, ...previous] : [...previous, ...result.lines]));

			setExhausted(result.lines.length < count || (direction === 'above' && start === 1));
		} catch (cause) {
			if (!controller.signal.aborted) {
				setError(getErrorMessage(cause, 'Surrounding context could not be loaded.'));
			}
		} finally {
			if (request.current === controller) {
				request.current = null;
				setBusy(false);
			}
		}
	};

	const button = !exhausted ? (
		<button
			type="button"
			className="btn btn-ghost btn-xs w-full rounded-none text-xs"
			disabled={busy}
			onClick={() => {
				void expand();
			}}
		>
			{busy ? 'Loading context...' : `Expand 20 lines ${direction}`}
		</button>
	) : null;

	return (
		<div>
			{direction === 'above' ? button : null}

			{lines.length > 0 ? (
				<pre className="app-scrollbar-thin bg-base-200/60 overflow-x-auto px-3 py-2 font-mono text-xs/5">
					{lines.join('\n')}
				</pre>
			) : null}

			{direction === 'below' ? button : null}

			{error ? (
				<p role="alert" className="text-warning p-2 text-xs">
					{error}
				</p>
			) : null}
		</div>
	);
}

function firstHunkAnchor(file: DiffFile, hunk: DiffHunk): DiffAnchor | undefined {
	const line =
		hunk.lines.find(candidate => candidate.kind === 'addition') ??
		hunk.lines.find(candidate => candidate.kind === 'deletion') ??
		hunk.lines[0];

	if (!line) {
		return undefined;
	}

	const side = line.new !== undefined ? 'new' : 'old';
	const number = line[side];

	return number === undefined
		? undefined
		: makeDiffAnchor(file, {
				path: file.path,
				side,
				start: number,
				end: number,
			});
}

function ReviewHunk({ file, hunk, ...props }: ReviewBoardProps & { file: DiffFile; hunk: DiffHunk }) {
	const { board, edit, actions } = props;
	const registry = useContext(AnnotationRegistry);
	const activeEdit =
		edit && edit.value.anchor.path === file.path && findAnchorHunk(file, edit.value.anchor)?.id === hunk.id
			? edit
			: undefined;

	const annotations: DiffViewAnnotation[] = [];

	const add = (id: string, location: DiffLocation, content: ReactNode) => {
		annotations.push({
			id,
			side: location.side,
			line: location.end,
			content: (
				<div
					ref={element => {
						if (!registry) {
							return;
						}

						if (element) {
							registry.set(id, element);
						} else {
							registry.delete(id);
						}
					}}
				>
					{content}
				</div>
			),
		});
	};

	for (const item of board.items) {
		if (
			item.outdated ||
			(!props.showAI && item.state === 'ai') ||
			item.anchor.path !== file.path ||
			findAnchorHunk(file, item.anchor)?.id !== hunk.id
		) {
			continue;
		}

		add(
			item.id,
			item.anchor,
			<AnnotationCard
				key={item.id}
				item={item}
				actions={actions}
				selected={props.jump?.itemID === item.id}
				disabled={props.locked}
			/>
		);
	}

	for (const comment of board.snapshot.remoteComments) {
		if (
			!comment.location ||
			comment.location.path !== file.path ||
			findAnchorHunk(file, comment.location)?.id !== hunk.id
		) {
			continue;
		}

		add(
			`remote:${comment.id}`,
			comment.location,
			<div className="bg-base-100 text-base-content/70 border-base-content/10 rounded-xl border p-2 text-xs">
				<div className="mb-1 flex items-center gap-2">
					<span className="font-medium">{comment.author}</span>
					<StatusBadge>Existing discussion</StatusBadge>
				</div>
				<p className="wrap-break-word whitespace-pre-wrap">{comment.body}</p>
			</div>
		);
	}

	if (activeEdit) {
		add(
			'current-editor',
			activeEdit.value.anchor,
			<AnnotationEditor
				key={JSON.stringify([
					activeEdit.id,
					activeEdit.value.anchor.path,
					activeEdit.value.anchor.side,
					activeEdit.value.anchor.start,
					activeEdit.value.anchor.end,
				])}
				initial={activeEdit.value}
				onSave={props.onSave}
				onCancel={props.onCancel}
				onAskAI={() => {
					props.onAsk(activeEdit.value.anchor);
				}}
			/>
		);
	}

	if (props.ignoreWhitespace && hunkIsWhitespaceOnly(hunk) && annotations.length === 0) {
		return <div className="text-base-content/50 px-3 py-2 text-xs">Whitespace-only hunk hidden.</div>;
	}

	const anchor = firstHunkAnchor(file, hunk);

	return (
		<section className="border-base-content/10 border-t">
			<div className="bg-base-200/70 flex min-w-0 items-center gap-1 px-2 py-1">
				<span className="text-base-content/60 min-w-0 flex-1 truncate font-mono text-[11px]">{hunk.header}</span>

				<button
					type="button"
					className="btn btn-ghost btn-xs rounded-lg"
					disabled={props.locked}
					onClick={() => {
						props.onReviewHunk(file.path, hunk.id);
					}}
				>
					Review hunk
				</button>

				{anchor ? (
					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						disabled={props.locked}
						onClick={() => {
							props.onAsk(anchor);
						}}
					>
						Ask AI
					</button>
				) : null}
			</div>

			<ContextExpansion board={board} file={file} hunk={hunk} direction="above" />

			<DiffHunkView
				file={file}
				hunk={hunk}
				style={props.mode}
				annotations={annotations}
				forceActive={Boolean(activeEdit)}
				onSelect={selection => {
					if (props.locked) {
						return;
					}

					try {
						props.onSelectFile(file.path);
						props.onSelect(makeDiffAnchor(file, selection));
					} catch (cause) {
						props.onError(cause);
					}
				}}
			/>

			<ContextExpansion board={board} file={file} hunk={hunk} direction="below" />
		</section>
	);
}

function ReviewFile({ file, ...props }: ReviewBoardProps & { file: DiffFile }) {
	const collapsed = props.collapsed.has(file.path);
	const counts = fileReviewCounts(file, props.board.items);

	return (
		<article
			data-review-file={file.path}
			className="border-base-content/10 bg-base-100 scroll-m-2 overflow-hidden rounded-xl border"
			style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 20rem' }}
		>
			<header className="bg-base-100 flex min-h-10 items-center gap-1 px-2">
				<button
					type="button"
					className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left"
					aria-expanded={!collapsed}
					onClick={() => {
						props.onSelectFile(file.path);
						props.onToggleFile(file.path);
					}}
				>
					{collapsed ? <LuChevronRight size={14} /> : <LuChevronDown size={14} />}
					<span className="min-w-0 truncate font-mono text-xs" title={file.path}>
						{file.kind === 'rename' ? `${file.oldPath} → ${file.newPath}` : file.path}
					</span>
				</button>

				{counts.staged ? <StatusBadge tone="info">{counts.staged} staged</StatusBadge> : null}
				{counts.ai && props.showAI ? <StatusBadge>{counts.ai} AI</StatusBadge> : null}
				{counts.sent ? <StatusBadge tone="success">{counts.sent} sent</StatusBadge> : null}

				<span className="text-success px-1 text-xs tabular-nums">+{file.additions}</span>
				<span className="text-error px-1 text-xs tabular-nums">-{file.deletions}</span>

				<button
					type="button"
					className="btn btn-ghost btn-xs btn-circle"
					aria-label={`Review ${file.path} with AI`}
					title="Review this file with AI"
					disabled={props.locked || file.hunks.length === 0}
					onClick={() => {
						props.onReviewFile(file.path);
					}}
				>
					<LuSparkles size={15} />
				</button>
			</header>

			{!collapsed ? (
				file.hunks.length > 0 ? (
					file.hunks.map(hunk => (
						<ReviewHunk key={`${props.board.snapshot.id}:${hunk.id}`} {...props} file={file} hunk={hunk} />
					))
				) : (
					<div className="text-base-content/60 border-base-content/10 border-t p-3 text-xs">
						{file.kind === 'binary'
							? 'Binary file. No text preview is available.'
							: 'File metadata changed without a text hunk.'}
					</div>
				)
			) : null}
		</article>
	);
}

export function ReviewBoard(props: ReviewBoardProps) {
	const root = useRef<HTMLDivElement>(null);
	const [registry] = useState(() => new Map<string, HTMLDivElement>());

	const shown = useMemo(
		() =>
			props.single ? props.board.snapshot.files.filter(file => file.path === props.path) : props.board.snapshot.files,
		[props.board.snapshot.files, props.path, props.single]
	);

	useEffect(() => {
		const jump = props.jump;
		const container = root.current;

		if (!jump || !container) {
			return;
		}

		const file = [...container.querySelectorAll<HTMLElement>('[data-review-file]')].find(
			element => element.dataset.reviewFile === jump.path
		);

		file?.scrollIntoView({ block: 'start' });

		if (!jump.itemID) {
			return;
		}

		let frame = 0;
		let remaining = 30;

		const reveal = () => {
			const element = registry.get(jump.itemID ?? '');

			if (element?.isConnected) {
				element.scrollIntoView({ block: 'center' });
				return;
			}

			remaining -= 1;

			if (remaining > 0) {
				frame = requestAnimationFrame(reveal);
			}
		};

		frame = requestAnimationFrame(reveal);

		return () => {
			cancelAnimationFrame(frame);
		};
	}, [props.jump, registry]);

	return (
		<AnnotationRegistry.Provider value={registry}>
			<div ref={root} className="min-w-0 space-y-2">
				{props.reanchorID ? (
					<output className="alert alert-info rounded-xl text-xs">
						Select a new line or range for the outdated comment.
						<button type="button" className="btn btn-xs" onClick={props.onCancel}>
							Cancel
						</button>
					</output>
				) : null}

				{shown.length === 0 ? <EmptyState>No file is selected.</EmptyState> : null}

				{shown.map(file => (
					<ReviewFile key={`${props.board.snapshot.id}:${file.id}`} {...props} file={file} />
				))}
			</div>
		</AnnotationRegistry.Provider>
	);
}
