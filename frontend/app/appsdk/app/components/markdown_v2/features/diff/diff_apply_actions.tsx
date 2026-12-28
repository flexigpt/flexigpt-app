import { FiGitPullRequest, FiInfo, FiLoader } from 'react-icons/fi';

import type { DiffActionTone } from '@/appsdk/app/components/markdown_v2/features/diff/diff_action_presentation';
import { getDiffActionButtonClassName } from '@/appsdk/app/components/markdown_v2/features/diff/diff_action_presentation';

interface DiffApplyActionsProps {
	onReview: () => void;
	onDetails?: () => void;
	onApply: () => void;
	reviewTone?: DiffActionTone;
	applyTone?: DiffActionTone;
	reviewDisabled?: boolean;
	detailsDisabled?: boolean;
	applyDisabled?: boolean;
	reviewing?: boolean;
	applying?: boolean;
	detailsLabel?: string;
	detailsTone?: DiffActionTone;
	detailsTitle?: string;
	applyLabel?: string;
	reviewLabel?: string;
	reviewTitle?: string;
	applyTitle?: string;
	className?: string;
}

export function DiffApplyActions({
	onReview,
	onDetails,
	onApply,
	reviewDisabled = false,
	detailsDisabled = false,
	applyDisabled = false,
	reviewing = false,
	applying = false,
	reviewTone = 'neutral',
	applyTone = 'success',
	detailsLabel = 'Details / targets',
	detailsTone = 'neutral',
	detailsTitle = 'Inspect targets, source hunks, backend results, and parser notes.',
	applyLabel = 'Apply',
	reviewLabel = 'Review',
	reviewTitle = 'Run a fresh backend dry-run review. No files are changed.',
	applyTitle = 'Submit backend-reviewed unfinished changes. Use patch details to submit one explicitly targeted file.',
	className = '',
}: DiffApplyActionsProps) {
	return (
		<div className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`}>
			<button
				type="button"
				className={getDiffActionButtonClassName(reviewTone)}
				disabled={reviewDisabled}
				onClick={onReview}
				title={reviewTitle}
			>
				{reviewing ? <FiLoader size={12} className="animate-spin" /> : <FiGitPullRequest size={12} />}
				{reviewing ? 'Reviewing' : reviewLabel}
			</button>

			{onDetails ? (
				<button
					type="button"
					className={getDiffActionButtonClassName(detailsTone)}
					disabled={detailsDisabled}
					onClick={onDetails}
					title={detailsTitle}
				>
					<FiInfo size={12} />
					{detailsLabel}
				</button>
			) : null}

			<button
				type="button"
				className={getDiffActionButtonClassName(applyTone)}
				disabled={applyDisabled}
				onClick={onApply}
				title={applyTitle}
			>
				{applying ? <FiLoader size={12} className="animate-spin" /> : <FiGitPullRequest size={12} />}
				{applying ? 'Applying' : applyLabel}
			</button>
		</div>
	);
}
