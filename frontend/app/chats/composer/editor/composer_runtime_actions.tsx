import { useState } from 'react';
import { FiClipboard, FiFastForward, FiPlay, FiTool, FiX } from 'react-icons/fi';

import type { WorkflowResponseTarget } from '@/appsdk/sessions/workflow';
import type { UIToolCall, UIToolOutput } from '@/appsdk/tools/ui_tool';
import type { ToolDetailsState } from '@/chats/composer/tools/tool_details_modal';
import type { WorkflowSessionReviewAction } from '@/chats/conversation/workflow_review_types';
import type { PendingComposer, PendingRow } from '@/chats/workflowsession/manual_action_plan';
import { ToolDetailsModal } from '@/chats/composer/tools/tool_details_modal';
import { WorkflowSessionReviewModal } from '@/chats/conversation/workflow_review';
import { manualPlan } from '@/chats/workflowsession/manual_action_plan';

export const composerIconButton = 'btn btn-ghost btn-circle btn-sm shrink-0 p-0 shadow-none';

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
		<div className="flex shrink-0 items-center gap-1 text-xs">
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
	if ((scope.rows.length === 0 && !scope.waiting) || (!scope.attention && scope.missingKey)) {
		return null;
	}
	const plan = manualPlan(scope);
	const disabled = locked || !plan;
	const approvals = scope.rows.some(row => row.beforeRun.some(w => String(w.resolution) === 'approveOnce'));
	const play = approvals ? 'Approve once & run all' : 'Run all';
	const forward = approvals ? 'Approve, run & submit' : 'Run all & submit';
	return (
		<>
			<button
				type="button"
				className={composerIconButton}
				disabled={disabled}
				aria-label={play}
				title={`${play}, without submitting results.`}
				onClick={() => {
					run(undefined, false);
				}}
			>
				<FiPlay size={18} />
			</button>
			<button
				type="button"
				className={composerIconButton}
				disabled={disabled}
				aria-label={forward}
				title={`${forward}: continue the reply without sending draft text.`}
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
	locked: boolean;
	run: (key: string | undefined, submit: boolean) => void;
	resolve: (action: WorkflowSessionReviewAction) => Promise<void>;
	recover: (row: PendingRow, choice: 'retry' | 'skip' | 'useError') => void;
	select: (target: WorkflowResponseTarget) => void;
	leave?: () => void;
	discard: (target: WorkflowResponseTarget) => void;
}) {
	const [review, setReview] = useState<string[]>();
	const [detail, setDetail] = useState<ToolDetailsState>(null);
	const pendingOnly = !scope.attention && Boolean(scope.missingKey);
	const bulk = !pendingOnly && (scope.rows.length > 0 || scope.waiting > 0);
	const selected = scope.reviews.filter(item => review?.includes(item.key));
	const rows = scope.rows.filter(row => !row.preparing || row.reviews.length > 0);
	const chipButton = 'btn btn-xs btn-ghost shrink-0 px-1 shadow-none';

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
			{rows.map(row => (
				<div key={row.key} className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap">
					{row.call ? (
						<button
							type="button"
							className={chipButton}
							title={`Inspect ${row.label}`}
							onClick={() => {
								setDetail({ kind: 'call', call: row.call as UIToolCall });
							}}
						>
							{row.label}
						</button>
					) : (
						<span>{row.label}</span>
					)}
					{row.reviews.length > 0 && (
						<button
							type="button"
							className={chipButton}
							disabled={locked}
							onClick={() => {
								setReview(row.reviews.map(w => w.key));
							}}
						>
							Review
						</button>
					)}
					{row.individual && (
						<button
							type="button"
							className={chipButton}
							disabled={locked}
							onClick={() => {
								run(row.key, false);
							}}
						>
							{row.beforeRun.some(w => String(w.resolution) === 'approveOnce') ? 'Approve once & run' : 'Run'}
						</button>
					)}
					{(['retry', 'skip', 'useError'] as const).map(
						choice =>
							row[choice] && (
								<button
									key={choice}
									type="button"
									className={chipButton}
									disabled={locked}
									onClick={() => {
										recover(row, choice);
									}}
								>
									{choice === 'retry' ? 'Retry' : choice === 'skip' ? 'Skip' : 'Use error'}
								</button>
							)
					)}
				</div>
			))}
			{pendingOnly && exhausted && (
				<output className="shrink-0 text-xs">
					{scope.waitingForReplyOnly ? 'Waiting to continue…' : 'Preparing action…'}
				</output>
			)}
			{scope.outputs.map(output => (
				<ToolOutputChip
					key={JSON.stringify([output.responseTarget, output.id])}
					output={output}
					inspect={() => {
						setDetail({ kind: 'output', output });
					}}
				/>
			))}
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
