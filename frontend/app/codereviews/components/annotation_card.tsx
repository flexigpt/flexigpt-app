import { LuCheck, LuMessageSquare, LuSparkles, LuX } from 'react-icons/lu';

import { diffLocationLabel } from '@/appsdk/app/components/diff/unified_diff';
import { CodeBlock } from '@/appsdk/app/components/markdown/presets/readonly';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { ReviewItem } from '@/codereviews/spec';
import { suggestionPreview } from '@/codereviews/lib/review_exports';

export interface AnnotationActions {
	edit: (item: ReviewItem) => void;
	stage: (item: ReviewItem) => void;
	unstage: (item: ReviewItem) => void;
	remove: (item: ReviewItem) => void;
	ask: (item: ReviewItem) => void;
	followUp: (item: ReviewItem) => void;
	reanchor: (item: ReviewItem) => void;
}

interface AnnotationCardProps {
	item: ReviewItem;
	actions: AnnotationActions;
	selected?: boolean;
	disabled?: boolean;
}

export function AnnotationCard({ item, actions, selected = false, disabled = false }: AnnotationCardProps) {
	const ai = item.state === 'ai';
	const staged = item.state === 'staged';
	const sent = item.state === 'sent';

	const stateLabel = ai
		? 'AI finding'
		: staged
			? 'Staged'
			: item.delivery?.kind === 'applied'
				? 'Applied'
				: item.delivery?.kind === 'pending'
					? 'Pending on GitHub'
					: 'Published';

	return (
		<article
			data-review-item={item.id}
			className={`bg-base-100 scroll-m-16 space-y-2 rounded-xl border p-3 font-sans text-sm ${
				ai
					? 'border-secondary/50 border-dashed'
					: staged
						? 'border-primary/50'
						: 'border-base-content/15 text-base-content/75'
			} ${selected ? 'ring-primary/50 ring-2' : ''}`}
		>
			<header className="flex flex-wrap items-center gap-2 text-xs">
				{ai ? <LuSparkles size={14} /> : sent ? <LuCheck size={14} /> : <LuMessageSquare size={14} />}

				<span className="font-semibold">{stateLabel}</span>

				{item.severity ? (
					<StatusBadge tone={item.severity === 'blocker' ? 'error' : item.severity === 'issue' ? 'warning' : 'neutral'}>
						{item.severity}
					</StatusBadge>
				) : null}

				{item.category ? <StatusBadge>{item.category}</StatusBadge> : null}

				{item.outdated ? <StatusBadge tone="warning">Outdated</StatusBadge> : null}

				<span className="text-base-content/60 ml-auto truncate font-mono text-[11px]">
					{diffLocationLabel(item.anchor)}
				</span>

				{item.delivery ? (
					<time className="text-base-content/50" dateTime={item.delivery.at}>
						{new Date(item.delivery.at).toLocaleString()}
					</time>
				) : null}
			</header>

			{item.body ? <p className="wrap-break-word whitespace-pre-wrap">{item.body}</p> : null}

			{item.outdated ? (
				<details className="text-xs">
					<summary className="cursor-pointer">Original source</summary>
					<pre className="bg-base-200 mt-2 overflow-auto rounded-lg p-2">{item.anchor.lines.join('\n')}</pre>
				</details>
			) : null}

			{item.suggestion !== undefined ? (
				<details open className="border-base-content/10 rounded-xl border p-2">
					<summary className="cursor-pointer text-xs font-medium">Suggested code</summary>

					<div className="mt-2 min-w-0 overflow-auto">
						<CodeBlock language="diff" value={suggestionPreview(item)} />
					</div>
				</details>
			) : null}

			<fieldset disabled={disabled} className="flex flex-wrap items-center gap-1 border-0 p-0">
				{ai ? (
					<button
						type="button"
						className="btn btn-neutral btn-xs rounded-lg"
						disabled={item.outdated}
						onClick={() => {
							actions.stage(item);
						}}
					>
						Stage
					</button>
				) : null}

				{item.outdated ? (
					<button
						type="button"
						className="btn btn-warning btn-xs rounded-lg"
						onClick={() => {
							actions.reanchor(item);
						}}
					>
						Re-anchor
					</button>
				) : (
					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						onClick={() => {
							actions.edit(item);
						}}
					>
						{ai ? 'Edit and stage' : sent ? 'Edit and re-stage' : 'Edit'}
					</button>
				)}

				{sent && !item.outdated ? (
					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						onClick={() => {
							actions.followUp(item);
						}}
					>
						Add follow-up
					</button>
				) : null}

				{staged && item.origin === 'ai' ? (
					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						onClick={() => {
							actions.unstage(item);
						}}
					>
						Unstage
					</button>
				) : null}

				<button
					type="button"
					className="btn btn-ghost btn-xs rounded-lg"
					disabled={item.outdated}
					onClick={() => {
						actions.ask(item);
					}}
				>
					Ask AI
				</button>

				<button
					type="button"
					className="btn btn-ghost btn-xs text-error ml-auto rounded-lg"
					onClick={() => {
						actions.remove(item);
					}}
				>
					<LuX size={13} />
					{ai ? 'Dismiss' : sent ? 'Remove locally' : 'Delete'}
				</button>
			</fieldset>
		</article>
	);
}
