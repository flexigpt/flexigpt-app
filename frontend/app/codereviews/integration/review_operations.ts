import { isRecord } from '@/appsdk/app/lib/obj_utils';
import {
	diffPathIdentity,
	normalizeDiffAbsolutePath,
} from '@/appsdk/app/components/markdown/features/diff/diff_path_cache';

import { ApplyUnifiedDiffStatus } from '@/appsdk/host/spec/unified_diff';

import type { PreparedLocalApplication } from '@/codereviews/integration/local_application';
import type { RemoteReviewIdentity, ReviewBoard, ReviewOperation, ReviewOperationResult } from '@/codereviews/spec';
import {
	commitLocalApplication,
	prepareLocalApplication,
	selectLocalReviewTargets,
} from '@/codereviews/integration/local_application';
import { buildGitHubPublication, buildGitLabPublications } from '@/codereviews/integration/provider_publication';
import { parseProviderURL } from '@/codereviews/integration/provider_sources';
import { reviewCommands } from '@/codereviews/integration/review_commands';

type Confirmation = ReviewOperationResult['confirmed'][number];

interface ReviewOperationProgress {
	operation: ReviewOperation;
	confirmed: Confirmation[];
}

export interface ReviewOperationCallbacks {
	checkpoint: (progress: ReviewOperationProgress) => Promise<void>;
	assertCurrent: () => void;
}

export type PreparedReviewOperation =
	| {
			kind: 'apply';
			plan: PreparedLocalApplication;
	  }
	| {
			kind: 'github';
			remote: RemoteReviewIdentity;
			plan: ReturnType<typeof buildGitHubPublication>;
	  }
	| {
			kind: 'gitlab';
			remote: RemoteReviewIdentity;
			plan: Awaited<ReturnType<typeof buildGitLabPublications>>;
	  };

function providerID(value: unknown): string {
	if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
		return String(value);
	}

	if (typeof value === 'string' && value.length > 0 && value.length <= 256) {
		return value;
	}

	throw new Error('The provider did not return a valid receipt identity.');
}

async function verifyProviderSource(board: ReviewBoard, remote: RemoteReviewIdentity): Promise<void> {
	const source = board.snapshot.source;

	if (source.kind !== 'url') {
		throw new Error('Publication requires a provider source.');
	}

	const address = parseProviderURL(source.url);

	if (
		!address ||
		address.provider !== remote.provider ||
		address.host !== remote.host ||
		address.repository !== remote.repository ||
		address.number !== remote.number
	) {
		throw new Error('The selected provider identity does not match the review URL.');
	}

	const metadata = await reviewCommands.metadata(address);

	if (remote.provider === 'github') {
		if (
			!isRecord(metadata.head) ||
			!isRecord(metadata.base) ||
			metadata.head.sha !== remote.headSHA ||
			metadata.base.sha !== remote.baseSHA ||
			metadata.state !== 'open'
		) {
			throw new Error('The pull request changed or closed. Refresh the review.');
		}

		return;
	}

	if (
		!isRecord(metadata.diff_refs) ||
		metadata.diff_refs.head_sha !== remote.headSHA ||
		metadata.diff_refs.base_sha !== remote.baseSHA ||
		metadata.diff_refs.start_sha !== remote.startSHA ||
		metadata.project_id !== remote.projectID ||
		metadata.state !== 'opened'
	) {
		throw new Error('The merge request changed or closed. Refresh the review.');
	}
}

export async function prepareReviewOperation(
	board: ReviewBoard,
	operation: ReviewOperation
): Promise<PreparedReviewOperation> {
	if (operation.snapshotID !== board.snapshot.id) {
		throw new Error('The review source changed.');
	}

	if (operation.kind === 'apply') {
		const targets = await selectLocalReviewTargets(board, operation);
		const plan = await prepareLocalApplication(board, operation, targets);

		return { kind: 'apply', plan };
	}

	const remote = board.snapshot.remote;

	if (!remote) {
		throw new Error('This review has no authenticated provider identity.');
	}

	await verifyProviderSource(board, remote);

	if (remote.provider === 'github') {
		return {
			kind: 'github',
			remote,
			plan: buildGitHubPublication(board, operation),
		};
	}

	return {
		kind: 'gitlab',
		remote,
		plan: await buildGitLabPublications(board, operation),
	};
}

export async function executeReviewOperation(
	board: ReviewBoard,
	initial: ReviewOperation,
	prepared: PreparedReviewOperation,
	callbacks: ReviewOperationCallbacks
): Promise<ReviewOperationResult> {
	let operation = initial;
	const confirmed: Confirmation[] = [];
	let dispatched = false;

	const checkpoint = async (phase: ReviewOperation['phase'], dispatchedItemIDs: string[] = []) => {
		callbacks.assertCurrent();

		operation = {
			...operation,
			phase,
			dispatchedItemIDs,
			confirmedItemIDs: confirmed.map(item => item.itemID),
		};

		await callbacks.checkpoint({
			operation,
			confirmed: [...confirmed],
		});

		callbacks.assertCurrent();
	};

	const outcome = (
		uncertain: boolean,
		message?: string,
		failures: ReviewOperationResult['failures'] = []
	): ReviewOperationResult => ({
		operationID: initial.id,
		confirmed: [...confirmed],
		failures,
		uncertain,
		message,
	});

	try {
		if (prepared.kind === 'apply') {
			await checkpoint('dispatching', initial.itemIDs);

			dispatched = true;

			const result = await commitLocalApplication(prepared.plan);
			const targets = prepared.plan.args.fileTargets ?? [];

			const failures: ReviewOperationResult['failures'] = [];

			if (
				result.ok &&
				result.status === ApplyUnifiedDiffStatus.Applied &&
				result.summary.files === targets.length &&
				result.summary.hunks === result.summary.appliedHunks
			) {
				for (const itemID of initial.itemIDs) {
					confirmed.push({ itemID, delivery: 'applied' });
				}

				return outcome(false, 'Selected suggestions were applied.');
			}

			for (const itemID of initial.itemIDs) {
				const item = board.items.find(candidate => candidate.id === itemID);

				const target = targets.find(candidate => candidate.newPath === item?.anchor.path);

				const expected = normalizeDiffAbsolutePath(target?.targetPath);

				const matches =
					result.files?.filter(file => {
						const resolved = normalizeDiffAbsolutePath(file.resolvedPath ?? file.targetPath);

						return expected && resolved && diffPathIdentity(expected) === diffPathIdentity(resolved);
					}) ?? [];

				const file = matches.length === 1 ? matches[0] : undefined;

				if (
					file?.ok &&
					file.status === ApplyUnifiedDiffStatus.Applied &&
					file.hunks > 0 &&
					file.hunks === file.appliedHunks
				) {
					confirmed.push({ itemID, delivery: 'applied' });
				} else {
					failures.push({
						itemID,
						message: file?.message ?? 'The file was not completely applied.',
					});
				}
			}

			return outcome(true, 'The application was incomplete. Inspect the working tree before continuing.', failures);
		}

		await verifyProviderSource(board, prepared.remote);

		if (prepared.kind === 'github') {
			await checkpoint('dispatching', initial.itemIDs);

			dispatched = true;

			const receipt = await reviewCommands.githubPublish(prepared.remote, prepared.plan.body);

			if (!isRecord(receipt)) {
				throw new Error('GitHub did not return a review receipt.');
			}

			const id = providerID(receipt.id);

			if (receipt.commit_id !== prepared.remote.headSHA || typeof receipt.state !== 'string') {
				throw new Error('GitHub returned a receipt for an unexpected source revision.');
			}

			const expectedState =
				initial.verdict === 'approve'
					? 'APPROVED'
					: initial.verdict === 'request-changes'
						? 'CHANGES_REQUESTED'
						: initial.verdict === 'pending'
							? 'PENDING'
							: 'COMMENTED';

			if (receipt.state.toUpperCase() !== expectedState) {
				throw new Error('GitHub returned an unexpected review state.');
			}

			for (const itemID of initial.itemIDs) {
				confirmed.push({
					itemID,
					remoteID: id,
					delivery: initial.verdict === 'pending' ? 'pending' : 'published',
				});
			}

			return outcome(
				false,
				initial.verdict === 'pending' ? 'The GitHub pending review was created.' : 'The GitHub review was published.'
			);
		}

		for (const discussion of prepared.plan.discussions) {
			await checkpoint('dispatching', [discussion.itemID]);

			dispatched = true;

			const result = await reviewCommands.gitlabDiscussion(prepared.remote, discussion.body);

			if (!isRecord(result) || !Array.isArray(result.notes)) {
				throw new Error('GitLab did not confirm the discussion.');
			}

			confirmed.push({
				itemID: discussion.itemID,
				remoteID: providerID(result.id),
				delivery: 'published',
			});

			await checkpoint('prepared');
		}

		if (prepared.plan.summary) {
			await checkpoint('summary');

			dispatched = true;

			const result = await reviewCommands.gitlabNote(prepared.remote, prepared.plan.summary.body);

			if (!isRecord(result)) {
				throw new Error('GitLab did not confirm the summary.');
			}

			providerID(result.id);

			operation = { ...operation, summaryConfirmed: true };

			await checkpoint('prepared');
		}

		if (prepared.plan.approval) {
			await verifyProviderSource(board, prepared.remote);
			await checkpoint('approval');

			dispatched = true;

			const result = await reviewCommands.gitlabApprove(prepared.remote);

			if (!isRecord(result) || !Array.isArray(result.approved_by)) {
				throw new Error('GitLab did not confirm the approval.');
			}

			const user = await reviewCommands.gitlabUser(prepared.remote.host);

			if (
				!isRecord(user) ||
				!result.approved_by.some(value => isRecord(value) && isRecord(value.user) && value.user.id === user.id)
			) {
				throw new Error('The approval could not be verified for the current GitLab account.');
			}

			operation = { ...operation, approvalConfirmed: true };

			await checkpoint('prepared');
		}

		return outcome(false, 'The GitLab review was published.');
	} catch (cause) {
		if (!dispatched) {
			throw cause;
		}

		return outcome(true, cause instanceof Error ? cause.message : 'The external review action has an unknown outcome.');
	}
}
