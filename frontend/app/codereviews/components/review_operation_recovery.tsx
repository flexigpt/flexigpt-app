import { useState } from 'react';
import { LuExternalLink } from 'react-icons/lu';

import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { diffLocationLabel } from '@/appsdk/app/components/diff/unified_diff';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { ModalBodyLayout, ModalDialogLayout, ModalPanelLayout } from '@/appsdk/app/components/modal/modal_layout';

import type { ReviewDocument } from '@/codereviews/session/review_document';
import type { ReviewBoard } from '@/codereviews/spec';

interface RecoveryProps {
	board: ReviewBoard;
	document: ReviewDocument;
	onClose: () => void;
}

export function ReviewOperationRecovery({ board, document, onClose }: RecoveryProps) {
	const operation = board.pendingOperation;

	const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(() => new Set());
	const [acknowledged, setAcknowledged] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState('');

	if (!operation) {
		return null;
	}

	const dispatched = new Set(operation.dispatchedItemIDs);
	const known = new Set(operation.confirmedItemIDs);

	const items = board.items.filter(
		item => operation.itemIDs.includes(item.id) && item.state === 'staged' && !known.has(item.id)
	);

	const finish = async () => {
		if (!acknowledged || saving) {
			return;
		}

		setSaving(true);
		setError('');

		try {
			await document.resolveOperation(operation.id, [...confirmed]);
			onClose();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'The decision could not be saved.');
		} finally {
			setSaving(false);
		}
	};

	return (
		<ModalDialogLayout isOpen onClose={onClose} isBusy={saving} blockCancel>
			<ModalPanelLayout>
				<ModalHeader
					title="Check the previous review action"
					description="No external action will be executed by this dialog."
					onClose={onClose}
					closeDisabled={saving}
				/>

				<ModalBodyLayout>
					<p className="text-sm">
						{operation.kind === 'publish'
							? 'Inspect the remote review. Select only comments that you verified were submitted.'
							: 'Inspect the working-tree files. Select only suggestions that you verified were applied.'}
					</p>

					{operation.kind === 'publish' && board.snapshot.source.kind === 'url' ? (
						<button
							type="button"
							className="btn btn-sm rounded-xl"
							onClick={() => {
								if (board.snapshot.source.kind === 'url') {
									void hostAppAPI.openExternalURL(board.snapshot.source.url);
								}
							}}
						>
							<LuExternalLink size={14} />
							Open provider
						</button>
					) : null}

					<p className="text-base-content/60 text-xs">
						{known.size} item{known.size === 1 ? '' : 's'} already confirmed. Unchecked comments remain staged.
					</p>

					{operation.summary ? (
						<div className="border-base-content/10 rounded-xl border p-3 text-xs">
							<p className="font-medium">
								{operation.summaryConfirmed ? 'Summary confirmed' : 'Check summary delivery'}
							</p>
							<p className="mt-2 whitespace-pre-wrap">{operation.summary}</p>
						</div>
					) : null}

					{operation.verdict === 'approve' ? (
						<p className="text-warning text-xs">
							{operation.approvalConfirmed
								? 'The approval was confirmed.'
								: 'Check the provider approval status separately.'}
						</p>
					) : null}

					{items.map(item => (
						<label key={item.id} className="border-base-content/10 flex items-start gap-3 rounded-xl border p-3">
							<input
								type="checkbox"
								className="checkbox checkbox-sm"
								checked={confirmed.has(item.id)}
								disabled={saving || !dispatched.has(item.id)}
								onChange={event => {
									const checked = event.currentTarget.checked;

									setConfirmed(previous => {
										const next = new Set(previous);

										if (checked) {
											next.add(item.id);
										} else {
											next.delete(item.id);
										}

										return next;
									});
								}}
							/>

							<div className="min-w-0">
								<div className="font-mono text-xs">{diffLocationLabel(item.anchor)}</div>
								<p className="mt-1 text-sm whitespace-pre-wrap">{item.body}</p>
								{!dispatched.has(item.id) ? <p className="text-base-content/60 mt-1 text-xs">Not dispatched.</p> : null}
							</div>
						</label>
					))}

					<label className="flex items-start gap-2 text-sm">
						<input
							type="checkbox"
							className="checkbox checkbox-sm"
							checked={acknowledged}
							onChange={event => {
								setAcknowledged(event.currentTarget.checked);
							}}
						/>

						<span>I checked the external outcome. Keep unconfirmed comments staged and clear this pending action.</span>
					</label>

					{error ? (
						<p role="alert" className="text-error text-sm">
							{error}
						</p>
					) : null}
				</ModalBodyLayout>

				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" disabled={saving} onClick={onClose}>
						Close
					</button>

					<button
						type="button"
						className="btn btn-primary rounded-xl"
						disabled={saving || !acknowledged}
						onClick={() => {
							void finish();
						}}
					>
						Save verification
					</button>
				</ModalActions>
			</ModalPanelLayout>
		</ModalDialogLayout>
	);
}
