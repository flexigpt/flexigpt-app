import { useState } from 'react';
import { FiClipboard, FiFastForward, FiPlay, FiTool, FiX } from 'react-icons/fi';

import type { WorkflowResponseTarget } from '@/appsdk/sessions/workflow';
import type { UIToolOutput } from '@/appsdk/tools/ui_tool';
import type { ToolDetailsState } from '@/chats/composer/tools/tool_details_modal';
import type { WorkflowSessionReviewAction } from '@/chats/conversation/workflow_review_types';
import type { PendingComposer, PendingRow } from '@/chats/workflowsession/manual_action_plan';
import { ComposerChipGroup, PendingToolChip } from '@/chats/composer/editor/pending_tool_chips';
import { ToolDetailsModal } from '@/chats/composer/tools/tool_details_modal';
import { WorkflowSessionReviewModal } from '@/chats/conversation/workflow_review';
import { manualPlan } from '@/chats/workflowsession/manual_action_plan';

export const composerIconButton = 'btn btn-sm btn-neutral btn-circle shrink-0 p-0 shadow-none';

export function ToolOutputChip({
	output,
	inspect,
	remove,
}: {
	output: UIToolOutput;
	inspect: () => void;
	remove?: () => void;
}) {
	const label = output.summary || `Result: ${output.displayName || 'Tool'}`;
	return (
		<div
			className="bg-base-200 hover:bg-base-300/80 flex min-h-7 shrink-0 items-center gap-1 rounded-2xl px-2 text-xs"
			data-editor-tool-output
		>
			<button type="button" className="btn btn-ghost btn-xs" onClick={inspect} title={label}>
				<FiTool size={14} />
				<span className="max-w-48 truncate">{label}</span>
			</button>
			{remove && (
				<button type="button" className={composerIconButton} onClick={remove} aria-label="Remove result">
					<FiX size={14} />
				</button>
			)}
		</div>
	);
}

/** Fixed end of the same action row. No call chips or picker controls here. */
export function ComposerAggregateActions({
	scope,
	locked,
	run,
}: {
	scope: PendingComposer;
	locked: boolean;
	run: (key: string | undefined, submit: boolean) => void;
}) {
	if (scope.generating || (scope.rows.length === 0 && !scope.waiting)) {
		return null;
	}
	const playDisabled = locked || !manualPlan(scope);
	const forwardDisabled = locked || !manualPlan(scope, undefined, true);
	const play = 'Approve all and run all';
	const forward = 'Approve all, run all, and submit';
	return (
		<>
			<button
				type="button"
				className={composerIconButton}
				disabled={playDisabled}
				aria-label={play}
				title="Approve all and run all: approve each eligible pending Tool request, then run each eligible Tool. Keep results in the composer."
				onClick={() => {
					run(undefined, false);
				}}
			>
				<FiPlay size={18} />
			</button>
			<button
				type="button"
				className={composerIconButton}
				disabled={forwardDisabled}
				aria-label={forward}
				title="Approve all, run all, and submit: approve each eligible pending Tool request, run each eligible Tool, then submit the results to continue the reply."
				onClick={() => {
					run(undefined, true);
				}}
			>
				<FiFastForward size={18} />
			</button>
		</>
	);
}

export function ComposerRuntimeActions({
	scope,
	exhausted,
	review,
	setReview,
	locked,
	run,
	resolve,
	recover,
	select,
	leave,
	discard,
}: {
	scope: PendingComposer;
	exhausted: boolean;
	review?: readonly string[];
	setReview: (keys?: string[]) => void;
	locked: boolean;
	run: (key: string | undefined, submit: boolean) => void;
	resolve: (action: WorkflowSessionReviewAction) => Promise<void>;
	recover: (row: PendingRow, choice: 'retry' | 'skip' | 'useError') => void;
	select: (target: WorkflowResponseTarget) => void;
	leave?: () => void;
	discard: (target: WorkflowResponseTarget) => void;
}) {
	const [detail, setDetail] = useState<ToolDetailsState>(null);
	const pendingOnly = !scope.attention && Boolean(scope.missingKey);
	const bulk = !pendingOnly && (scope.rows.length > 0 || scope.waiting > 0);
	const selected = scope.reviews.filter(item => review?.includes(item.key));
	const rows = pendingOnly && !exhausted ? [] : scope.rows;
	const tools = rows.filter(row => row.call);
	const steps = rows.filter(row => !row.call);
	const chipButton = 'btn btn-xs btn-ghost shrink-0 px-1 shadow-none';

	const group = (items: PendingRow[], label: string) => (
		<ComposerChipGroup count={items.length} label={label}>
			{close =>
				items.map(row => (
					<PendingToolChip
						key={row.key}
						row={row}
						locked={locked}
						inspect={call => {
							close();
							setDetail({ kind: 'call', call });
						}}
						review={keys => {
							close();
							setReview(keys);
						}}
						run={() => {
							close();
							run(row.key, false);
						}}
						recover={choice => {
							close();
							recover(row, choice);
						}}
					/>
				))
			}
		</ComposerChipGroup>
	);

	return (
		<>
			{bulk && scope.waiting > 0 && (
				<output className="shrink-0 text-xs whitespace-nowrap">
					Waiting for {scope.waiting} Tool action{scope.waiting === 1 ? '' : 's'}…
				</output>
			)}
			{scope.reviews.length > 0 && (
				<button
					type="button"
					className={chipButton}
					disabled={locked}
					onClick={() => {
						setReview(scope.reviews.map(w => w.key));
					}}
				>
					<FiClipboard size={14} />
					Review {scope.reviews.length}
				</button>
			)}
			{group(tools, 'Tool calls')}
			{group(steps, 'Workflow steps')}
			{pendingOnly && exhausted && rows.length === 0 && (
				<output className="shrink-0 text-xs">
					{scope.waitingForReplyOnly
						? 'Waiting for the runtime to publish the next reply action…'
						: 'Waiting for the runtime to publish the next action…'}
				</output>
			)}
			<ComposerChipGroup count={scope.outputs.length} label="Tool results">
				{close =>
					scope.outputs.map(output => (
						<ToolOutputChip
							key={JSON.stringify([output.responseTarget, output.callID, output.id])}
							output={output}
							inspect={() => {
								close();
								setDetail({ kind: 'output', output });
							}}
						/>
					))
				}
			</ComposerChipGroup>
			{scope.visibleResponses.map(r => {
				const target = { sessionID: scope.sessionID, executionID: r.executionID, workItemID: r.workItemID };
				if (!target.sessionID || scope.generating) {
					return null;
				}
				const address: WorkflowResponseTarget = { ...target, sessionID: target.sessionID };
				const contextCount =
					r.continuation.revision > (r.continuation.consumedRevision ?? 0)
						? (r.continuation.appContext?.length ?? 0)
						: 0;
				return (
					<div key={r.workItemID} className="flex shrink-0 items-center gap-1 text-xs">
						{scope.replies.length > 1 && scope.replies.includes(r) && (
							<button
								type="button"
								className={chipButton}
								disabled={locked}
								onClick={() => {
									select(address);
								}}
							>
								Reply {scope.replies.indexOf(r) + 1}
							</button>
						)}
						{contextCount > 0 && (
							<>
								<span>App context ({contextCount})</span>
								<button
									type="button"
									className={chipButton}
									disabled={locked}
									aria-label="Discard App context"
									onClick={() => {
										discard(address);
									}}
								>
									<FiX size={14} />
								</button>
							</>
						)}
					</div>
				);
			})}
			{leave && (
				<button type="button" className={chipButton} onClick={leave}>
					Back to conversation
				</button>
			)}
			{review && selected.length > 0 && (
				<WorkflowSessionReviewModal
					isOpen
					items={selected}
					onClose={() => {
						setReview(undefined);
					}}
					onResolve={async action => {
						await resolve(action);
						setReview(undefined);
					}}
				/>
			)}
			{detail && (
				<ToolDetailsModal
					state={detail}
					onClose={() => {
						setDetail(null);
					}}
				/>
			)}
		</>
	);
}
