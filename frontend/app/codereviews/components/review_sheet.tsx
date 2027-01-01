import { useMemo, useState } from 'react';
import { LuSparkles } from 'react-icons/lu';

import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { diffLocationLabel } from '@/appsdk/app/components/diff/unified_diff';
import { CodeBlock } from '@/appsdk/app/components/markdown/presets/readonly';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';
import { CopyButton } from '@/appsdk/app/components/patterns/copy_button';
import { DownloadButton } from '@/appsdk/app/components/patterns/download_button';
import { EmptyState } from '@/appsdk/app/components/patterns/empty_state';
import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import type { ReviewDocument } from '@/codereviews/session/review_document';
import type { ReviewBoard, ReviewItem, ReviewVerdict } from '@/codereviews/spec';
import { AnnotationEditor } from '@/codereviews/components/annotation_editor';
import { removeReviewItems, stageReviewEdit } from '@/codereviews/lib/annotations';
import {
	exportReviewFixPrompt,
	exportReviewMarkdown,
	exportReviewPatch,
	selectedStagedItems,
	suggestionPreview,
} from '@/codereviews/lib/review_exports';

interface ReviewSheetProps {
	document: ReviewDocument;
	board: ReviewBoard;
	onClose: () => void;
	onDraftSummary: (selectedIDs: string[]) => void;
	onReanchor: (item: ReviewItem) => void;
	summary: string;
	onSummaryChange: (value: string) => void;
}

export function ReviewSheet({
	document,
	board,
	onClose,
	onDraftSummary,
	onReanchor,
	summary,
	onSummaryChange,
}: ReviewSheetProps) {
	const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
	const [editing, setEditing] = useState<string>();
	const [verdict, setVerdict] = useState<ReviewVerdict>('comment');
	const [error, setError] = useState('');
	const [confirm, setConfirm] = useState<'publish' | 'apply'>();
	const [busy, setBusy] = useState(false);

	const staged = useMemo(() => selectedStagedItems(board), [board]);
	const selected = useMemo(() => staged.filter(item => !excluded.has(item.id)), [excluded, staged]);
	const ids = useMemo(() => selected.map(item => item.id), [selected]);

	const suggestions = useMemo(() => selected.filter(item => item.suggestion !== undefined), [selected]);
	const groups = Map.groupBy(staged, item => item.anchor.path);

	const aiCount = board.items.filter(item => item.state === 'ai').length;
	const sentCount = board.items.filter(item => item.state === 'sent').length;

	const publish = board.snapshot.capabilities.publish;
	const apply = board.snapshot.capabilities.apply;

	const patch = useMemo(() => {
		if (suggestions.length === 0) {
			return { text: '', error: '' };
		}

		try {
			return {
				text: exportReviewPatch(board, ids),
				error: '',
			};
		} catch (cause) {
			return {
				text: '',
				error: getErrorMessage(cause, 'The suggestion patch could not be generated.'),
			};
		}
	}, [board, ids, suggestions.length]);

	const markdown = () => exportReviewMarkdown(board, ids, summary);
	const fixPrompt = () => exportReviewFixPrompt(board, ids);

	const downloadError = (cause: unknown) => {
		setError(getErrorMessage(cause, 'The review could not be exported.'));
	};

	const act = async () => {
		if (!confirm || busy) {
			return;
		}

		setBusy(true);
		setError('');

		try {
			await document.act(confirm, ids, summary, verdict);

			const current = document.getSnapshot();

			if (current.board?.pendingOperation) {
				throw new Error('The operation result is not confirmed.');
			}

			setConfirm(undefined);

			if (current.error) {
				setError(current.error);
				return;
			}

			onSummaryChange('');
			onClose();
		} catch (cause) {
			setError(getErrorMessage(cause, 'The review action failed.'));
			setConfirm(undefined);
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<ModalDialogLayout isOpen onClose={onClose} isBusy={busy} blockCancel={Boolean(editing)}>
				<ModalPanelLayout width="wide">
					<ModalHeader
						title={`Review staged changes (${selected.length})`}
						description={`${aiCount} unstaged AI findings and ${sentCount} sent items are excluded.`}
						onClose={onClose}
						closeDisabled={busy}
					/>

					<ModalBodyLayout>
						{error ? (
							<div role="alert" className="alert alert-error rounded-xl text-sm">
								{error}
							</div>
						) : null}

						{staged.length === 0 ? (
							<EmptyState>Stage comments or code suggestions before publishing, applying or exporting.</EmptyState>
						) : null}

						{[...groups].map(([path, items]) => (
							<section key={path} className="space-y-2">
								<h2 className="truncate font-mono text-sm font-semibold" title={path}>
									{path}
								</h2>

								{items.map(item => (
									<div key={item.id} className="border-base-content/10 rounded-xl border p-3">
										{editing === item.id ? (
											<AnnotationEditor
												initial={item}
												onCancel={() => {
													setEditing(undefined);
												}}
												onSave={edit => {
													document.change(current => stageReviewEdit(current, edit, item.id));

													setEditing(undefined);
												}}
											/>
										) : (
											<>
												<div className="flex flex-wrap items-center gap-2">
													<input
														type="checkbox"
														className="checkbox checkbox-sm checkbox-primary"
														checked={!excluded.has(item.id)}
														disabled={busy}
														aria-label={`Include ${diffLocationLabel(item.anchor)}`}
														onChange={event => {
															const checked = event.currentTarget.checked;

															setExcluded(previous => {
																const next = new Set(previous);

																if (checked) {
																	next.delete(item.id);
																} else {
																	next.add(item.id);
																}

																return next;
															});
														}}
													/>

													<span className="font-mono text-xs">{diffLocationLabel(item.anchor)}</span>

													{item.severity ? <StatusBadge>{item.severity}</StatusBadge> : null}

													{item.outdated ? <StatusBadge tone="warning">Outdated</StatusBadge> : null}

													<div className="ml-auto flex gap-1">
														<button
															type="button"
															className="btn btn-ghost btn-xs rounded-lg"
															disabled={busy}
															onClick={() => {
																if (item.outdated) {
																	onReanchor(item);
																} else {
																	setEditing(item.id);
																}
															}}
														>
															{item.outdated ? 'Re-anchor' : 'Edit'}
														</button>

														<button
															type="button"
															className="btn btn-ghost btn-xs text-error rounded-lg"
															disabled={busy}
															onClick={() => {
																document.change(current => removeReviewItems(current, [item.id]));
															}}
														>
															Remove
														</button>
													</div>
												</div>

												<p className="mt-2 text-sm wrap-break-word whitespace-pre-wrap">{item.body}</p>

												{item.suggestion !== undefined ? (
													<div className="mt-2 min-w-0 overflow-auto">
														<CodeBlock language="diff" value={suggestionPreview(item)} />
													</div>
												) : null}
											</>
										)}
									</div>
								))}
							</section>
						))}

						<div className="border-base-content/10 space-y-2 border-t pt-4">
							<div className="flex items-center justify-between gap-2">
								<h2 className="text-sm font-medium">Review summary</h2>

								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									disabled={selected.length === 0 || busy || Boolean(editing)}
									onClick={() => {
										onDraftSummary(ids);
									}}
								>
									<LuSparkles size={13} />
									Draft summary from staged
								</button>
							</div>

							<textarea
								className="textarea min-h-24 w-full rounded-xl"
								value={summary}
								disabled={busy}
								placeholder="Optional summary..."
								aria-label="Review summary"
								onChange={event => {
									onSummaryChange(event.currentTarget.value);
								}}
							/>

							{publish ? (
								<label className="block space-y-1">
									<span className="text-xs font-medium">Verdict</span>

									<select
										className="select w-full rounded-xl"
										value={verdict}
										disabled={busy}
										onChange={event => {
											setVerdict(event.currentTarget.value as ReviewVerdict);
										}}
									>
										<option value="comment">Comment</option>
										<option value="approve">Approve</option>

										{board.snapshot.remote?.provider === 'github' ? (
											<>
												<option value="request-changes">Request changes</option>
												<option value="pending">GitHub pending draft</option>
											</>
										) : null}
									</select>
								</label>
							) : null}

							{apply ? (
								<p className="text-base-content/60 text-xs">
									Select the reviewed working-tree files in the native file picker. Apply validates a strict preview
									first. Comments without suggestions remain staged.
								</p>
							) : null}

							{patch.error ? (
								<p role="alert" className="text-warning text-xs">
									{patch.error}
								</p>
							) : null}

							{patch.text ? (
								<details className="border-base-content/10 rounded-xl border p-3">
									<summary className="cursor-pointer text-xs font-medium">
										Preview suggestion patch ({suggestions.length})
									</summary>

									<div className="mt-2 overflow-auto">
										<CodeBlock language="diff" value={patch.text} />
									</div>
								</details>
							) : null}
						</div>
					</ModalBodyLayout>

					<ModalActions
						leading={
							<>
								<CopyButton
									size={14}
									label="Markdown"
									className="btn btn-sm rounded-xl"
									disabled={selected.length === 0 || busy || Boolean(editing)}
									valueFetcher={markdown}
									onCopyError={downloadError}
								/>

								<DownloadButton
									size={14}
									label="Export Markdown"
									className="btn btn-sm rounded-xl"
									disabled={selected.length === 0 || busy || Boolean(editing)}
									valueFetcher={async () => ({
										content: markdown(),
										fileName: 'code-review.md',
										extension: 'md',
										filterDisplayName: 'Markdown review',
									})}
									onDownloadError={downloadError}
								/>

								<DownloadButton
									size={14}
									label="Export patch"
									className="btn btn-sm rounded-xl"
									disabled={!patch.text || busy || Boolean(editing)}
									valueFetcher={async () => ({
										content: patch.text,
										fileName: 'review-suggestions.patch',
										extension: 'patch',
										filterDisplayName: 'Unified patch',
									})}
									onDownloadError={downloadError}
								/>

								<CopyButton
									size={14}
									label="AI fix prompt"
									className="btn btn-sm rounded-xl"
									disabled={selected.length === 0 || busy || Boolean(editing)}
									valueFetcher={fixPrompt}
									onCopyError={downloadError}
								/>
							</>
						}
					>
						<button type="button" className="btn bg-base-300 rounded-xl" disabled={busy} onClick={onClose}>
							Close
						</button>

						{publish ? (
							<button
								type="button"
								className="btn btn-primary rounded-xl"
								disabled={
									busy ||
									Boolean(board.pendingOperation) ||
									Boolean(editing) ||
									selected.length === 0 ||
									selected.some(item => item.outdated)
								}
								onClick={() => {
									setConfirm('publish');
								}}
							>
								Publish ({selected.length})
							</button>
						) : null}

						{apply ? (
							<button
								type="button"
								className="btn btn-primary rounded-xl"
								disabled={busy || Boolean(board.pendingOperation) || Boolean(editing) || !patch.text}
								onClick={() => {
									setConfirm('apply');
								}}
							>
								Apply suggestions ({suggestions.length})
							</button>
						) : null}
					</ModalActions>
				</ModalPanelLayout>
			</ModalDialogLayout>

			<ModalConfirmDialog
				isOpen={confirm !== undefined}
				title={confirm === 'publish' ? 'Publish this review?' : 'Apply code suggestions?'}
				message={
					confirm === 'publish'
						? `Submit ${selected.length} staged comments with verdict "${verdict}"?`
						: `Apply ${suggestions.length} suggestions to the current working-tree files?`
				}
				confirmLabel={confirm === 'publish' ? 'Publish' : 'Apply'}
				confirmTone="warning"
				busyLabel="Processing..."
				onClose={() => {
					setConfirm(undefined);
				}}
				onConfirm={act}
			/>
		</>
	);
}
