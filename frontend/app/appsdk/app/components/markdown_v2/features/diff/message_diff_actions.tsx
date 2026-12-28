import { memo, useId } from 'react';
import { FiAlertTriangle, FiChevronUp, FiLoader, FiSquare } from 'react-icons/fi';

import { Popover, PopoverDisclosure, usePopoverStore, useStoreState } from '@ariakit/react';

import type {
	MessageDiffRow,
	MessageDiffSnapshot,
	MessageDiffStore,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_store';
import {
	getDiffActionButtonClassName,
	getDiffFilePresentation,
	getDiffOutcomeSummaryLabel,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_action_presentation';
import { DiffApplyActions } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_actions';
import {
	diffStatusTint,
	isDiffApplyOutcomeComplete,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import { getDiffPathForFile } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { StableDiffRows } from '@/appsdk/app/components/markdown_v2/features/diff/diff_status_list';
import {
	getMessageDiffRows,
	getMessageDiffSummary,
	useMessageDiffScope,
	useMessageDiffSnapshot,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_store';

function getRowPath(row: MessageDiffRow): string {
	if (row.file.id === 'unsplit-section') {
		return 'Unresolved file sections';
	}

	return (
		row.view?.applyOutcome?.resolvedTargetPath ||
		row.view?.reviewOutcome?.resolvedTargetPath ||
		row.view?.targetPath ||
		getDiffPathForFile(row.file) ||
		'Target path unresolved'
	);
}

function getFileName(path: string): string {
	return path.replaceAll('\\', '/').split('/').at(-1) || path;
}

export const MessageDiffActions = memo(function MessageDiffActions() {
	const store = useMessageDiffScope();
	const snapshot = useMessageDiffSnapshot(store);

	if (!store || snapshot.blocks.length === 0 || snapshot.isBusy) {
		return null;
	}

	return <DiffActionsSurface store={store} snapshot={snapshot} />;
});

function DiffActionsSurface({ store, snapshot }: { store: MessageDiffStore; snapshot: MessageDiffSnapshot }) {
	const popover = usePopoverStore({ placement: 'top-end' });
	const open = useStoreState(popover, 'open');
	const headingID = useId();
	const rows = getMessageDiffRows(snapshot);
	const summary = getMessageDiffSummary(rows);
	const operation = snapshot.operation;
	const hasRecordedResults = rows.some(row => row.view?.status !== undefined && row.view.status !== 'pending');
	const progress = store.getProgress();
	const attention = summary.needsInfo + summary.blocked + summary.partial;
	const hasUnparsedBlocks = snapshot.blocks.some(block => !block.parsed);
	const unavailable = !snapshot.targetsReady || Boolean(operation);
	const hasPatchNotes = snapshot.blocks.some(block => (block.parsed?.diagnostics.length ?? 0) > 0);

	const summaryText = [
		hasUnparsedBlocks
			? `${snapshot.blocks.length} patch block${snapshot.blocks.length === 1 ? '' : 's'}. Review or open this list to load file sections.`
			: summary.unresolved > 0
				? `${summary.total} change entries; ${summary.unresolved} contain unresolved file sections`
				: `${summary.total} file change${summary.total === 1 ? '' : 's'} in this document`,
		`${summary.eligible} ready to apply`,
		`${summary.completed} completed`,
		`${summary.ready} ready`,
		`${summary.needsInfo} need information`,
		`${summary.blocked} blocked`,
		`${summary.partial} partially applied`,
		`${summary.pending} not reviewed`,
	].join('\n');

	const pendingBlocksLabel = `${snapshot.blocks.length} patch block${
		snapshot.blocks.length === 1 ? '' : 's'
	} pending review`;

	const applyLabel =
		summary.eligible > 0
			? `Apply ${summary.eligible} · ${summary.completed}/${summary.total} complete`
			: hasRecordedResults
				? getDiffOutcomeSummaryLabel(summary)
				: hasUnparsedBlocks
					? `Apply 0 · ${pendingBlocksLabel}`
					: `Apply 0 · ${summary.completed}/${summary.total} complete`;

	const applyTitle =
		summary.eligible > 0
			? `${summaryText}\n\nSubmit backend-reviewed unfinished changes in message order. To submit one explicitly targeted file without a successful review, use patch details.`
			: hasRecordedResults
				? getDiffOutcomeSummaryLabel(summary)
				: hasUnparsedBlocks
					? 'Review or open the file list to parse the patch blocks.'
					: summaryText;

	const operationLabel = operation
		? operation.stopping
			? 'Stopping'
			: operation.kind === 'review-hunks'
				? 'Reviewing hunks'
				: operation.kind === 'apply-hunks'
					? 'Applying hunks'
					: operation.kind === 'review'
						? 'Reviewing'
						: 'Applying'
		: '';

	const pathOccurrences = new Map<string, number>();
	const sourceOccurrence = new Map<MessageDiffRow, number>();

	if (open) {
		for (const row of rows) {
			const path = getRowPath(row);
			const occurrence = (pathOccurrences.get(path) ?? 0) + 1;

			pathOccurrences.set(path, occurrence);
			sourceOccurrence.set(row, occurrence);
		}
	}

	return (
		<div className="flex shrink-0 items-center" data-message-diff-actions>
			<fieldset
				className="border-base-content flex min-w-0 items-center overflow-hidden rounded-full border bg-transparent"
				aria-label="Diff actions for this document"
			>
				<span
					aria-hidden="true"
					className="bg-base-300 text-base-content/70 border-base-content/60 pointer-events-none inline-flex h-6 shrink-0 items-center border-r px-2 text-[11px] font-semibold select-none"
				>
					Diff
				</span>
				{operation ? (
					<>
						<output className="inline-flex h-6 items-center gap-1 px-2 text-[11px] tabular-nums" aria-live="polite">
							<FiLoader size={12} className="animate-spin" aria-hidden="true" />
							{operationLabel} {progress.completed}/{progress.total}
						</output>
						<button
							type="button"
							className={`${getDiffActionButtonClassName('content')} rounded-none border-y-0 border-r-0`}
							disabled={operation.stopping}
							onClick={store.cancel}
							title="Stop remaining work. Already submitted writes can still finish and cannot be undone."
						>
							<FiSquare size={11} />
							Stop remaining
						</button>
					</>
				) : (
					<div className="text-base-content flex items-center">
						<button
							type="button"
							className={`${getDiffActionButtonClassName('content')} rounded-none border-0`}
							disabled={unavailable || (!hasUnparsedBlocks && summary.total === 0)}
							onClick={() => {
								void store.reviewAll(hasRecordedResults);
							}}
							title={
								snapshot.targetsReady
									? 'Review every file change in this document. No files are changed.'
									: 'Preparing trusted target path suggestions.'
							}
						>
							{hasRecordedResults ? 'Re-review all' : 'Review all'}
						</button>
						<div className="border-base-content/60 flex shrink-0 items-center border-l">
							<button
								type="button"
								className={`${getDiffActionButtonClassName('content')} rounded-none border-0`}
								disabled={unavailable || summary.eligible === 0}
								onClick={() => {
									void store.applyAll();
								}}
								title={applyTitle}
							>
								{applyLabel}
							</button>
						</div>
					</div>
				)}

				<PopoverDisclosure
					store={popover}
					onClick={() => {
						if (!open) {
							store.prepareFileInventory();
						}
					}}
					className={`${getDiffActionButtonClassName('content')} border-base-content/60 gap-1 rounded-none border-y-0 border-r-0 border-l px-2`}
					aria-label={`Show file changes: ${summary.ready} ready, ${attention} need attention`}
					title={summaryText}
				>
					{attention > 0 ? (
						<FiAlertTriangle
							size={12}
							className={summary.blocked > 0 ? 'text-error' : 'text-warning'}
							aria-hidden="true"
						/>
					) : null}
					<FiChevronUp size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
				</PopoverDisclosure>
			</fieldset>

			{open ? (
				<Popover
					store={popover}
					portal
					gutter={8}
					overflowPadding={8}
					autoFocusOnShow
					aria-labelledby={headingID}
					data-local-shortcuts="true"
					className="bg-base-100 text-base-content border-base-300 z-50 flex max-h-[min(70dvh,32rem)] w-152 max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl border shadow-xl focus-visible:outline-none"
				>
					<div className="border-base-300 shrink-0 border-b px-3 py-2">
						<h3 id={headingID} className="text-xs font-semibold">
							File changes
						</h3>
						<p className="text-base-content/60 mt-1 text-[11px]">
							Review is a backend dry run. Details opens the existing patch modal.
						</p>
						{snapshot.notice ? (
							<output className="text-error mt-1 block text-xs" aria-live="polite">
								{snapshot.notice}
							</output>
						) : null}
					</div>

					<div className="min-h-0 overflow-y-auto overscroll-contain p-1">
						<StableDiffRows
							items={rows}
							itemKey={row => `${row.blockID}:${row.file.id}`}
							completed={row => isDiffApplyOutcomeComplete(row.view?.status ?? 'pending')}
						>
							{row => {
								const path = getRowPath(row);
								const occurrence = sourceOccurrence.get(row) ?? 1;

								const repeated = (pathOccurrences.get(path) ?? 0) > 1;
								const view = row.view;
								const status = view?.status ?? 'pending';
								const presentation = getDiffFilePresentation(status, Boolean(view?.hasExplicitTarget));
								const nativeBusy = snapshot.controllers.get(row.blockID)?.busy;
								const active =
									operation?.activeBlockID === row.blockID &&
									(nativeBusy?.activeFileIDs.includes(row.file.id) || operation.activeFileID === row.file.id);
								const reviewing = active && operation?.kind.startsWith('review');
								const applying = active && operation?.kind.startsWith('apply');
								const outcome = view?.applyOutcome ?? view?.reviewOutcome;
								const completed = isDiffApplyOutcomeComplete(status);

								return (
									<div
										key={`${row.blockID}:${row.file.id}`}
										className={`my-1 flex min-w-0 flex-col gap-2 rounded-lg border p-2 sm:flex-row sm:items-center ${diffStatusTint(status)}`}
										aria-busy={active}
									>
										<div className="min-w-0 flex-1" title={path}>
											<div className="flex min-w-0 items-center gap-2">
												<span className="min-w-0 truncate font-mono text-xs font-medium">{getFileName(path)}</span>
												{row.file.kind !== 'modify' ? (
													<span className="text-base-content/60 shrink-0 text-[10px]">{row.file.kind}</span>
												) : null}
												{repeated ? (
													<span className="text-base-content/60 shrink-0 text-[10px]">Change {occurrence}</span>
												) : null}
											</div>
											{path !== getFileName(path) ? (
												<div className="text-base-content/60 mt-0.5 truncate font-mono text-[10px]">{path}</div>
											) : null}
											{row.file.kind === 'rename' && row.file.newPath ? (
												<div className="text-base-content/60 mt-0.5 truncate font-mono text-[10px]">
													New path: {row.file.newPath}
												</div>
											) : null}
										</div>

										<DiffApplyActions
											className="shrink-0"
											onReview={() => {
												void store.reviewFile(row.blockID, row.file.id, status !== 'pending');
											}}
											onDetails={() => {
												store.openDetails(row.blockID, row.file.id);
											}}
											onApply={() => {
												void store.applyFile(row.blockID, row.file.id);
											}}
											reviewDisabled={unavailable}
											detailsDisabled={!snapshot.targetsReady}
											applyDisabled={unavailable || !view?.canApply || completed}
											reviewing={reviewing}
											applying={applying}
											detailsLabel={presentation.label}
											reviewLabel={status === 'pending' ? 'Review' : 'Re-review'}
											reviewTone="content"
											applyTone="content"
											detailsTone="content"
											detailsTitle={
												outcome?.message
													? `${outcome.message}\nOpen patch details for this file change.`
													: 'Open patch details for this file change.'
											}
										/>
									</div>
								);
							}}
						</StableDiffRows>

						{rows.length === 0 ? (
							<div className="text-base-content/70 px-2 py-3 text-xs">
								No file sections could be separated. Patch notes remain available below.
							</div>
						) : null}

						{hasPatchNotes
							? snapshot.blocks
									.filter(block => (block.parsed?.diagnostics.length ?? 0) > 0)
									.map(block => (
										<button
											key={`notes:${block.id}`}
											type="button"
											className="text-base-content/60 hover:bg-base-200 block w-full rounded-lg p-2 text-left text-[11px]"
											disabled={!snapshot.targetsReady}
											onClick={() => {
												store.openDetails(block.id);
											}}
										>
											{snapshot.blocks.length > 1 ? `Patch ${snapshot.blocks.indexOf(block) + 1} notes` : 'Patch notes'}
										</button>
									))
							: null}
					</div>
				</Popover>
			) : null}
		</div>
	);
}
