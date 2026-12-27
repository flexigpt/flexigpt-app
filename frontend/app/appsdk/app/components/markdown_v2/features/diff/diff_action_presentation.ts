import type { DiffApplyController } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_controller';
import type { Status } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';

export type DiffActionTone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'content';

export function getDiffActionButtonClassName(tone: DiffActionTone = 'neutral'): string {
	const toneClassName = {
		neutral: 'app-text-code',
		success: 'text-success',
		warning: 'text-warning',
		error: 'text-error',
		info: 'text-info',
		content: 'text-base-content',
	}[tone];

	return [
		'inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-full',
		'border px-2 text-[11px] font-medium leading-none',
		'whitespace-nowrap tabular-nums transition-colors hover:bg-base-300/40',
		'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
		'focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 shadow-none',
		toneClassName,
	].join(' ');
}

export function getDiffFilePresentation(
	status: Status,
	hasExplicitTarget = false
): {
	label: string;
	tone: DiffActionTone;
} {
	switch (status) {
		case 'ready':
			return {
				label: 'Ready',
				tone: 'success',
			};

		case 'needs-info':
			return {
				label: 'Needs info',
				tone: 'warning',
			};

		case 'blocked':
			return {
				label: 'Blocked',
				tone: 'error',
			};

		case 'applied':
			return {
				label: 'Applied',
				tone: 'success',
			};

		case 'already-applied':
			return {
				label: 'Already present',
				tone: 'info',
			};

		case 'partial':
			return {
				label: 'Partially applied',
				tone: 'warning',
			};

		default:
			return hasExplicitTarget
				? {
						label: 'Target set',
						tone: 'info',
					}
				: {
						label: 'Details / target',
						tone: 'neutral',
					};
	}
}

export function getDiffBlockPresentation(controller: DiffApplyController): {
	label: string;
	tone: DiffActionTone;
} {
	if (controller.files.length === 1) {
		const view = controller.files[0];

		return getDiffFilePresentation(view.status, Boolean(view.targetPath));
	}

	const completed = controller.appliedFileCount + controller.alreadyAppliedFileCount;

	const attention = controller.blockedFileCount + controller.needsInfoFileCount + controller.partialFileCount;

	const label =
		completed === controller.files.length && completed > 0
			? `${completed} completed`
			: attention > 0
				? `${controller.readyFileCount} ready · ${attention} need attention`
				: controller.readyFileCount > 0
					? `${controller.readyFileCount} ready`
					: controller.hasReviewResult
						? `${controller.reviewedFileCount} reviewed`
						: controller.files.length > 0
							? 'Details / targets'
							: 'Patch notes';

	const tone: DiffActionTone =
		controller.blockedFileCount > 0
			? 'error'
			: attention > 0
				? 'warning'
				: controller.readyFileCount > 0 || completed > 0
					? 'success'
					: 'neutral';

	return {
		label,
		tone,
	};
}
