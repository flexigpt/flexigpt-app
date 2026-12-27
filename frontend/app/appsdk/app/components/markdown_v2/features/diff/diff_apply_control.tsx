import { useCallback, useEffect, useRef, useState } from 'react';

import type { ParsedInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import type { DiffPathCacheSnapshot } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { getDiffBlockPresentation } from '@/appsdk/app/components/markdown_v2/features/diff/diff_action_presentation';
import { DiffApplyActions } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_actions';
import { useDiffApplyController } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_controller';
import { DiffApplyModal } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_modal';
import { parseInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import {
	useMessageDiffScope,
	useMessageDiffSnapshot,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_store';

interface DiffApplyControlProps {
	language: string;
	diffText: string;
	isBusy: boolean;
	pathCache?: DiffPathCacheSnapshot;
	pathCacheReady?: boolean;
	messageDiffID?: string;
}

interface DiffApplySessionProps {
	parsed: ParsedInteractiveDiff;
	pathCache?: DiffPathCacheSnapshot;
	openInitially: boolean;
	consumeInitialReview: (parsed: ParsedInteractiveDiff) => boolean;
}

function DiffApplySession({ parsed, pathCache, openInitially, consumeInitialReview }: DiffApplySessionProps) {
	const controller = useDiffApplyController(parsed, pathCache);
	const [isDetailsOpen, setIsDetailsOpen] = useState(openInitially);
	const { reviewAll } = controller;

	useEffect(() => {
		let cancelled = false;

		queueMicrotask(() => {
			if (!cancelled && consumeInitialReview(parsed)) {
				void reviewAll();
			}
		});

		return () => {
			cancelled = true;
		};
	}, [consumeInitialReview, parsed, reviewAll]);

	const presentation = getDiffBlockPresentation(controller);
	const busy = controller.busy !== null;
	const total = controller.files.length;

	return (
		<>
			<DiffApplyActions
				className="app-text-code font-mono"
				onReview={() => {
					void controller.reviewAll(controller.hasReviewResult);
				}}
				onDetails={() => {
					setIsDetailsOpen(true);
				}}
				onApply={() => {
					void controller.applyReady();
				}}
				reviewDisabled={busy || total === 0}
				applyDisabled={busy || controller.submittableFileCount === 0}
				reviewing={controller.busy?.kind === 'review'}
				applying={controller.busy?.kind === 'apply'}
				detailsLabel={presentation.label}
				detailsTone={presentation.tone}
				reviewLabel={controller.hasReviewResult ? 'Re-review' : 'Review'}
				applyLabel={total === 1 ? 'Apply' : `Apply ${controller.submittableFileCount}/${total}`}
			/>

			<DiffApplyModal
				isOpen={isDetailsOpen}
				onClose={() => {
					setIsDetailsOpen(false);
				}}
				controller={controller}
			/>
		</>
	);
}

function StandaloneDiffApplyControl({ language, diffText, pathCache, pathCacheReady = true }: DiffApplyControlProps) {
	const [session, setSession] = useState<{
		language: string;
		diffText: string;
		parsed: ParsedInteractiveDiff;
		openInitially: boolean;
	} | null>(null);

	const pendingInitialReviewRef = useRef<ParsedInteractiveDiff | null>(null);
	const consumeInitialReview = useCallback((parsed: ParsedInteractiveDiff): boolean => {
		if (pendingInitialReviewRef.current !== parsed) {
			return false;
		}
		pendingInitialReviewRef.current = null;
		return true;
	}, []);

	if (!pathCacheReady || !session || session.language !== language || session.diffText !== diffText) {
		const initialize = (review: boolean): void => {
			const parsed = parseInteractiveDiff(diffText, language);
			pendingInitialReviewRef.current = review ? parsed : null;
			setSession({
				language,
				diffText,
				parsed,
				openInitially: !review,
			});
		};

		return (
			<DiffApplyActions
				className="app-text-code font-mono"
				onReview={() => {
					initialize(true);
				}}
				onDetails={() => {
					initialize(false);
				}}
				onApply={() => {}}
				reviewDisabled={!pathCacheReady}
				detailsDisabled={!pathCacheReady}
				applyDisabled
				reviewTitle={
					pathCacheReady
						? 'Parse this patch and run a backend dry-run review. No files are changed.'
						: 'Preparing trusted diff path evidence for this patch.'
				}
			/>
		);
	}

	return (
		<DiffApplySession
			parsed={session.parsed}
			pathCache={pathCache}
			openInitially={session.openInitially}
			consumeInitialReview={consumeInitialReview}
		/>
	);
}

function MessageOwnedDiffApplyControl({
	messageDiffID,
	language,
	diffText,
}: DiffApplyControlProps & { messageDiffID: string }) {
	const store = useMessageDiffScope();
	const snapshot = useMessageDiffSnapshot(store);

	if (!store) {
		return null;
	}

	const block = snapshot.blocks.find(candidate => candidate.id === messageDiffID);

	// An occurrence ID must still refer to the displayed source.
	if (!block || block.language !== language || block.diffText !== diffText) {
		return null;
	}

	const controller = store.getControllerForUI(messageDiffID);
	const rawController = snapshot.controllers.get(messageDiffID);
	const total = block?.parsed?.files.length;
	const eligible = controller?.submittableFileCount ?? 0;
	const presentation = controller
		? getDiffBlockPresentation(controller)
		: { label: 'Details / targets', tone: 'neutral' as const };

	const operation = snapshot.operation;
	const active = operation?.activeBlockID === messageDiffID;
	const disabled = !snapshot.targetsReady || snapshot.isBusy || Boolean(operation);

	return (
		<DiffApplyActions
			className="app-text-code font-mono"
			onReview={() => {
				void store.reviewBlock(messageDiffID, controller?.hasReviewResult ?? false);
			}}
			onDetails={() => {
				store.openDetails(messageDiffID);
			}}
			onApply={() => {
				void store.applyBlock(messageDiffID);
			}}
			reviewDisabled={disabled || total === 0}
			detailsDisabled={!snapshot.targetsReady}
			applyDisabled={disabled || eligible === 0}
			reviewing={active && operation?.kind.startsWith('review')}
			applying={active && operation?.kind.startsWith('apply')}
			detailsLabel={presentation.label}
			detailsTone={presentation.tone}
			reviewLabel={controller?.hasReviewResult ? 'Re-review' : 'Review'}
			applyLabel={total === undefined || total === 1 ? 'Apply' : `Apply ${eligible}/${total}`}
			applyTitle={
				rawController?.files.some(file => file.targetPath)
					? 'Submit eligible unfinished changes. Explicit targets can permit submission without review.'
					: 'Submit eligible unfinished changes with successful backend reviews.'
			}
		/>
	);
}

export function DiffApplyControl(props: DiffApplyControlProps) {
	const store = useMessageDiffScope();

	if (props.isBusy) {
		return null;
	}

	if (store && props.messageDiffID) {
		return <MessageOwnedDiffApplyControl {...props} messageDiffID={props.messageDiffID} />;
	}

	return <StandaloneDiffApplyControl {...props} />;
}
