import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { withDiffWriteSlot } from '@/appsdk/app/components/diff/diff_write_queue';
import { assertRelativeDiffPath } from '@/appsdk/app/components/diff/unified_diff';
import {
	diffPathIdentity,
	normalizeDiffAbsolutePath,
} from '@/appsdk/app/components/markdown/features/diff/diff_path_cache';

import type { ApplyUnifiedDiffArgs } from '@/appsdk/host/spec/unified_diff';
import { ApplyUnifiedDiffStatus } from '@/appsdk/host/spec/unified_diff';

import type { ReviewBoard, ReviewOperation } from '@/codereviews/spec';
import { exportReviewPatch, selectedStagedItems } from '@/codereviews/lib/review_exports';

export interface ApprovedReviewTarget {
	relativePath: string;
	absolutePath: string;
	snapshotID: string;
}

export interface PreparedLocalApplication {
	operationID: string;
	snapshotID: string;
	itemIDs: string[];
	args: ApplyUnifiedDiffArgs;
}

export async function selectLocalReviewTargets(
	board: ReviewBoard,
	operation: ReviewOperation
): Promise<ApprovedReviewTarget[]> {
	const source = board.snapshot.source;

	if (source.kind !== 'git' && source.kind !== 'compare') {
		throw new Error('Only local review sources can be modified.');
	}

	const items = selectedStagedItems(board, operation.itemIDs);
	const requested = [...new Set(items.map(item => item.anchor.path))];

	const picked = await hostAppAPI.pickFilePaths(requested.length > 1);

	if (picked.length === 0) {
		throw new Error('No local targets were selected.');
	}

	const selected = picked.map(value => ({
		path: value,
		normalized: normalizeDiffAbsolutePath(value),
	}));

	if (selected.some(item => !item.normalized) || selected.length !== requested.length) {
		throw new Error('Select exactly the files shown in the review sheet.');
	}

	return requested.map(path => {
		assertRelativeDiffPath(path);

		const expected =
			source.kind === 'compare'
				? normalizeDiffAbsolutePath(source.afterPath)
				: normalizeDiffAbsolutePath(`${normalizeDiffAbsolutePath(source.root)}/${path}`);

		if (!expected) {
			throw new Error('The selected review has an invalid target path.');
		}

		const matches = selected.filter(item => diffPathIdentity(item.normalized) === diffPathIdentity(expected));

		if (matches.length !== 1) {
			throw new Error(`Select the reviewed working-tree file for ${path}.`);
		}

		return {
			relativePath: path,
			absolutePath: matches[0].path,
			snapshotID: board.snapshot.id,
		};
	});
}

export async function prepareLocalApplication(
	board: ReviewBoard,
	operation: ReviewOperation,
	targets: readonly ApprovedReviewTarget[]
): Promise<PreparedLocalApplication> {
	const source = board.snapshot.source;

	if (
		operation.kind !== 'apply' ||
		operation.snapshotID !== board.snapshot.id ||
		(source.kind !== 'git' && source.kind !== 'compare')
	) {
		throw new Error('This source cannot be modified locally.');
	}

	const selected = selectedStagedItems(board, operation.itemIDs);

	if (
		selected.length === 0 ||
		selected.length !== new Set(operation.itemIDs).size ||
		selected.some(item => item.outdated || item.suggestion === undefined || item.anchor.side !== 'new')
	) {
		throw new Error('The local application selection is invalid.');
	}

	const diffText = exportReviewPatch(board, operation.itemIDs);
	const paths = new Set(selected.map(item => item.anchor.path));

	const fileTargets = [...paths].map(path => {
		assertRelativeDiffPath(path);

		const approved = targets.filter(target => target.relativePath === path && target.snapshotID === board.snapshot.id);

		if (approved.length !== 1 || !approved[0].absolutePath) {
			throw new Error(`An approved local target is required for ${path}.`);
		}

		return {
			oldPath: path,
			newPath: path,
			targetPath: approved[0].absolutePath,
		};
	});

	const args: ApplyUnifiedDiffArgs = {
		diffText,
		strict: true,
		dryRun: true,
		fileTargets,
		candidatePaths: fileTargets.map(target => target.targetPath),
	};

	const preview = await hostAppAPI.applyUnifiedDiff(args);

	if (
		!preview.ok ||
		!preview.dryRun ||
		preview.status !== ApplyUnifiedDiffStatus.Applicable ||
		preview.summary.files !== fileTargets.length
	) {
		throw new Error(preview.message || 'The suggested changes no longer apply cleanly.');
	}

	return {
		operationID: operation.id,
		snapshotID: board.snapshot.id,
		itemIDs: selected.map(item => item.id),
		args,
	};
}

export async function commitLocalApplication(plan: PreparedLocalApplication) {
	if (!plan.args.dryRun || plan.args.strict !== true) {
		throw new Error('A successful strict preview is required before applying changes.');
	}

	return withDiffWriteSlot(undefined, async () => {
		const preview = await hostAppAPI.applyUnifiedDiff({
			...plan.args,
			dryRun: true,
			strict: true,
		});

		if (
			!preview.ok ||
			!preview.dryRun ||
			preview.status !== ApplyUnifiedDiffStatus.Applicable ||
			preview.summary.files !== plan.args.fileTargets?.length
		) {
			throw new Error(preview.message || 'The source changed after the initial preview.');
		}

		const result = await hostAppAPI.applyUnifiedDiff({
			...plan.args,
			dryRun: false,
			strict: true,
		});

		if (result.dryRun) {
			throw new Error('The backend returned a preview instead of an application receipt.');
		}

		return result;
	});
}
