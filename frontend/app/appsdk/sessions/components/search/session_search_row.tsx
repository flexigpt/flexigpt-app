import { LuTrash2 } from 'react-icons/lu';

import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionSearchConfig } from '@/appsdk/sessions/components/search/session_search_types';
import type { SearchResult } from '@/appsdk/sessions/components/search/session_search_utils';
import { sessionSearchDate } from '@/appsdk/sessions/components/search/session_search_utils';

interface SessionSearchRowProps {
	id: string;
	index: number;
	result: SearchResult;
	config: SessionSearchConfig;
	focused: boolean;
	open: boolean;
	canDelete: boolean;
	onPick: (item: SessionListItem) => void;
	onAskDelete: (item: SessionListItem) => void;
}

export function SessionSearchRow({
	id,
	index,
	result,
	config,
	focused,
	open,
	canDelete,
	onPick,
	onAskDelete,
}: SessionSearchRowProps) {
	const session = result.searchSession;
	const title = config.getTitle(session.title);
	const modifiedAt = sessionSearchDate(session);

	const dateLabel = config.formatDate ? config.formatDate(modifiedAt) : modifiedAt.toLocaleDateString();

	const working = config.labels.working ?? 'Work in progress';

	return (
		<div
			id={id}
			// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
			role="row"
			aria-selected={focused}
			data-index={index}
			className={[
				'hover:bg-base-100 flex min-w-0 items-center gap-2 rounded-xl px-3 py-1.5 text-sm',
				focused ? 'bg-base-100 ring-base-content/10 ring-1' : '',
			].join(' ')}
		>
			{/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role*/}
			<div role="gridcell" className="min-w-0 flex-1">
				<button
					type="button"
					className="focus-visible:outline-primary flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg py-1 text-left"
					onClick={() => {
						onPick(session);
					}}
					title={title}
				>
					<span className="min-w-0 flex-1 truncate">{title}</span>

					{open ? (
						<span
							className="bg-primary size-1.5 shrink-0 rounded-full"
							aria-label="Already open"
							title="Already open"
						/>
					) : null}

					{session.activeExecutionCount > 0 ? (
						<span className="loading loading-spinner loading-xs shrink-0" aria-label={working} title={working} />
					) : null}
				</button>
			</div>

			{/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role*/}
			<div role="gridcell" className="text-base-content/60 flex shrink-0 items-center gap-2 text-xs">
				{config.renderMetadata?.(session)}

				<time dateTime={modifiedAt.toISOString()} className="hidden whitespace-nowrap sm:inline">
					{dateLabel}
				</time>

				{canDelete ? (
					<HoverTip content={config.labels.delete} placement="left">
						<button
							type="button"
							className="btn btn-ghost btn-xs btn-circle hover:text-error size-6 min-h-0 shrink-0 p-0 shadow-none"
							aria-label={`${config.labels.delete}: ${title}`}
							onClick={event => {
								event.stopPropagation();
								onAskDelete(session);
							}}
						>
							<LuTrash2 size={14} aria-hidden="true" />
						</button>
					</HoverTip>
				) : (
					<span className="size-6 shrink-0" aria-hidden="true" />
				)}
			</div>
		</div>
	);
}
