import type { DiffApplyController } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_controller';
import type { Status } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';

export type DiffActionTone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'content';

export interface DiffOutcomeSummary {
	total: number;
	completed: number;
	applied: number;
	alreadyApplied: number;
	ready: number;
	blocked: number;
	needsInfo: number;
	partial: number;
	pending: number;
}

export function getDiffControllerOutcomeSummary(controller: DiffApplyController): DiffOutcomeSummary {
	return {
		total: controller.files.length,
		completed: controller.appliedFileCount + controller.alreadyAppliedFileCount,
		applied: controller.appliedFileCount,
		alreadyApplied: controller.alreadyAppliedFileCount,
		ready: controller.readyFileCount,
		blocked: controller.blockedFileCount,
		needsInfo: controller.needsInfoFileCount,
		partial: controller.partialFileCount,
		pending: controller.pendingFileCount,
	};
}

export function getDiffOutcomeSummaryLabel(summary: Readonly<DiffOutcomeSummary>, includeCompletion = true): string {
	if (summary.total === 0) {
		return 'No file changes';
	}

	const parts: string[] = [];

	if (summary.applied > 0) {
		parts.push(`Applied ${summary.applied}`);
	}
	if (summary.alreadyApplied > 0) {
		parts.push(`Already present ${summary.alreadyApplied}`);
	}
	if (summary.ready > 0) {
		parts.push(`Ready ${summary.ready}`);
	}
	if (summary.blocked > 0) {
		parts.push(`Blocked ${summary.blocked}`);
	}
	if (summary.needsInfo > 0) {
		parts.push(`Needs info ${summary.needsInfo}`);
	}
	if (summary.partial > 0) {
		parts.push(`Partial ${summary.partial}`);
	}
	if (summary.pending > 0) {
		parts.push(`Pending ${summary.pending}`);
	}

	const label = parts.length > 0 ? parts.join(' · ') : 'No changes ready';

	return includeCompletion ? `${label} · ${summary.completed}/${summary.total} complete` : label;
}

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

		return getDiffFilePresentation(view.status, view.hasExplicitTarget);
	}

	const summary = getDiffControllerOutcomeSummary(controller);
	const completed = summary.completed;
	const attention = controller.blockedFileCount + controller.needsInfoFileCount + controller.partialFileCount;

	const label =
		completed === summary.total && completed > 0
			? getDiffOutcomeSummaryLabel(summary, false)
			: controller.readyFileCount > 0
				? attention > 0
					? `${controller.readyFileCount} ready · ${attention} need attention`
					: `${controller.readyFileCount} ready`
				: controller.hasReviewResult
					? getDiffOutcomeSummaryLabel(summary, false)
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
