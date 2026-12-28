import { useCallback, useEffect, useRef, useState } from 'react';

import type { MarkdownDiffControlProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import type { DiffApplyController } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_controller';
import type { ParsedInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import {
	getDiffBlockPresentation,
	getDiffControllerOutcomeSummary,
	getDiffOutcomeSummaryLabel,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_action_presentation';
import { DiffApplyActions } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_actions';
import { useDiffApplyController } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_controller';
import { DiffApplyModal } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_modal';
import { parseInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import {
	useMessageDiffScope,
	useMessageDiffSnapshot,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_store';

interface DiffApplySessionProps {
	parsed: ParsedInteractiveDiff;
	openInitially: boolean;
	consumeInitialReview: (parsed: ParsedInteractiveDiff) => boolean;
}

function getApplyLabel(controller: DiffApplyController): string {
	const total = controller.files.length;

	if (controller.submittableFileCount > 0) {
		return total === 1 ? 'Apply' : `Apply ${controller.submittableFileCount}/${total}`;
	}

	const hasOutcome =
		controller.hasReviewResult ||
		controller.appliedFileCount > 0 ||
		controller.alreadyAppliedFileCount > 0 ||
		controller.blockedFileCount > 0 ||
		controller.needsInfoFileCount > 0 ||
		controller.partialFileCount > 0;

	if (!hasOutcome) {
		return total <= 1 ? 'Apply' : `Apply 0/${total}`;
	}

	return getDiffOutcomeSummaryLabel(getDiffControllerOutcomeSummary(controller), false);
}

function DiffApplySession({ parsed, openInitially, consumeInitialReview }: DiffApplySessionProps) {
	const controller = useDiffApplyController(parsed);
	const [isDetailsOpen, setIsDetailsOpen] = useState(openInitially);
	const { reviewAll } = controller;

	// The user has already requested Review. Start it after the lazy
	// controller is mounted and subscribed, including Strict Mode replay.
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
	const applyLabel = getApplyLabel(controller);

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
				applyLabel={applyLabel}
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

interface StandaloneSession {
	language: string;
	diffText: string;
	parsed: ParsedInteractiveDiff;
	openInitially: boolean;
}

function StandaloneDiffApplyControl({ language, diffText }: MarkdownDiffControlProps) {
	const [session, setSession] = useState<StandaloneSession | null>(null);
	const pendingInitialReviewRef = useRef<ParsedInteractiveDiff | null>(null);

	const consumeInitialReview = useCallback((parsed: ParsedInteractiveDiff): boolean => {
		if (pendingInitialReviewRef.current !== parsed) {
			return false;
		}

		pendingInitialReviewRef.current = null;

		return true;
	}, []);

	if (!session || session.language !== language || session.diffText !== diffText) {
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
				applyDisabled
				reviewTitle="Parse this patch and run a backend dry-run review. No files are changed."
			/>
		);
	}

	return (
		<DiffApplySession
			parsed={session.parsed}
			openInitially={session.openInitially}
			consumeInitialReview={consumeInitialReview}
		/>
	);
}

function MessageOwnedDiffApplyControl({
	messageDiffID,
	language,
	diffText,
}: MarkdownDiffControlProps & { messageDiffID: string }) {
	const store = useMessageDiffScope();
	const snapshot = useMessageDiffSnapshot(store);

	if (!store) {
		return null;
	}

	const block = snapshot.blocks.find(candidate => candidate.id === messageDiffID);

	// An inventory occurrence must correspond to the displayed source.
	// This is UI identity, not patch validation.
	if (!block || block.language !== language || block.diffText !== diffText) {
		return null;
	}

	const controller = store.getControllerForUI(messageDiffID);
	const total = block.parsed?.files.length;
	const eligible = controller?.submittableFileCount ?? 0;

	const presentation = controller
		? getDiffBlockPresentation(controller)
		: { label: 'Details / targets', tone: 'neutral' as const };
	const applyLabel = controller
		? getApplyLabel(controller)
		: total === undefined || total === 1
			? 'Apply'
			: `Apply 0/${total}`;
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
			applyLabel={applyLabel}
			applyTitle="Submit backend-reviewed unfinished changes. Use patch details to submit one explicitly targeted file."
		/>
	);
}

export function DiffApplyControl(props: MarkdownDiffControlProps) {
	const store = useMessageDiffScope();

	if (store && props.messageDiffID) {
		return <MessageOwnedDiffApplyControl {...props} messageDiffID={props.messageDiffID} />;
	}

	return <StandaloneDiffApplyControl {...props} />;
}
