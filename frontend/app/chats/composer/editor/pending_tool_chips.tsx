import type { ReactNode } from 'react';
import {
	LuCheck,
	LuChevronDown,
	LuClipboard,
	LuPlay,
	LuRefreshCw,
	LuSkipForward,
	LuTerminal,
	LuWrench,
	LuX,
} from 'react-icons/lu';

import { Popover, PopoverDisclosure, usePopoverStore, useStoreState } from '@ariakit/react';

import { actionTriggerChipButtonClasses } from '@/appsdk/app/components/patterns/action_trigger_chip';

import type { UIToolCall } from '@/appsdk/tools/spec/ui_tool';

import type { PendingRow } from '@/chats/workflowsession/manual_action_plan';

const chip =
	'bg-base-200 hover:bg-base-300/80 text-base-content inline-flex min-h-7 shrink-0 items-center gap-1 rounded-2xl px-2 py-0.5 text-xs';
const button = 'btn btn-ghost btn-xs shrink-0 gap-1 rounded-lg px-1 shadow-none';
const noClose = () => {};

export function ComposerChipGroup({
	count,
	label,
	children,
}: {
	count: number;
	label: string;
	children: (close: () => void) => ReactNode;
}) {
	const popover = usePopoverStore({ placement: 'top-start' });
	const open = useStoreState(popover, 'open');
	if (!count) {
		return null;
	}
	if (count === 1) {
		return <>{children(noClose)}</>;
	}

	return (
		<>
			<PopoverDisclosure
				store={popover}
				className={`${actionTriggerChipButtonClasses} shrink-0`}
				aria-label={`${label}: ${count}`}
			>
				<LuWrench size={14} aria-hidden="true" />
				<span>{label}</span>
				<span className="text-base-content/60">{count}</span>
				<LuChevronDown size={13} aria-hidden="true" />
			</PopoverDisclosure>
			{open && (
				<Popover
					store={popover}
					portal
					fixed
					gutter={8}
					overflowPadding={8}
					aria-label={label}
					data-disable-chat-shortcuts="true"
					className="bg-base-100 border-base-300 z-50 max-h-[min(65dvh,24rem)] max-w-[calc(100vw-1rem)] min-w-64 overflow-auto overscroll-contain rounded-xl border p-2 shadow-xl"
				>
					<div className="flex flex-col items-start gap-1.5">
						{children(() => {
							popover.hide();
						})}
					</div>
				</Popover>
			)}
		</>
	);
}

export function PendingToolChip({
	row,
	locked,
	inspect,
	review,
	run,
	recover,
}: {
	row: PendingRow;
	locked: boolean;
	inspect: (call: UIToolCall) => void;
	review: (keys: string[]) => void;
	run: () => void;
	recover: (choice: 'retry' | 'skip' | 'useError') => void;
}) {
	const call = row.call;
	const approval = row.beforeRun.some(w => String(w.resolution) === 'approveOnce');
	return (
		<div
			className={chip}
			data-editor-session-tool-call={call ? '' : undefined}
			data-editor-workflow-work-item={call ? undefined : ''}
		>
			{call ? (
				<button
					type="button"
					className="flex min-w-0 items-center gap-1.5 rounded-lg text-left"
					aria-label={`Inspect Tool call: ${row.label}`}
					title={row.label}
					onClick={() => {
						inspect(call);
					}}
				>
					{row.busy ? (
						<span className="loading loading-spinner loading-xs" aria-label="In progress" />
					) : (
						<LuTerminal size={14} aria-hidden="true" />
					)}
					<span className="max-w-48 truncate">{row.label}</span>
				</button>
			) : (
				<span className="inline-flex min-w-0 items-center gap-1.5">
					<LuWrench size={14} />
					<span className="max-w-48 truncate">{row.label}</span>
				</span>
			)}
			{row.preparing && row.reviews.length === 0 && <span className="text-base-content/60">Preparing action…</span>}
			{row.reviews.length > 0 && (
				<button
					type="button"
					className={button}
					disabled={locked}
					aria-label={`Review choices for ${row.label}`}
					onClick={() => {
						review(row.reviews.map(w => w.key));
					}}
				>
					<LuClipboard size={13} />
					Review
				</button>
			)}
			{row.individual && (
				<button
					type="button"
					className={`${button} text-primary`}
					disabled={locked}
					aria-label={`${approval ? 'Approve once and run' : 'Run'} ${row.label}`}
					onClick={run}
				>
					{approval ? <LuCheck size={13} /> : <LuPlay size={13} />}
					{approval ? 'Approve once & run' : 'Run'}
				</button>
			)}
			{row.retry && (
				<button
					type="button"
					className={button}
					disabled={locked}
					onClick={() => {
						recover('retry');
					}}
				>
					<LuRefreshCw size={13} />
					Retry
				</button>
			)}
			{row.skip && (
				<button
					type="button"
					className={button}
					disabled={locked}
					onClick={() => {
						recover('skip');
					}}
				>
					<LuSkipForward size={13} />
					Skip
				</button>
			)}
			{row.useError && (
				<button
					type="button"
					className={button}
					disabled={locked}
					onClick={() => {
						recover('useError');
					}}
				>
					<LuX size={13} />
					Use error
				</button>
			)}
		</div>
	);
}
