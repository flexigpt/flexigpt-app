import { findAnchorHunk } from '@/appsdk/app/components/diff/unified_diff';

import type { RemoteReviewIdentity, ReviewBoard, ReviewItem, ReviewOperation } from '@/codereviews/spec';
import { validReviewAnchor } from '@/codereviews/lib/annotations';
import { selectedStagedItems } from '@/codereviews/lib/review_exports';

function suggestionFence(value: string, marker: string): string {
	const longest = Math.max(2, ...[...value.matchAll(/`+/gu)].map(match => match[0].length));

	const delimiter = '`'.repeat(longest + 1);

	return `${delimiter}${marker}\n${value}\n${delimiter}`;
}

function commentBody(item: ReviewItem, provider: 'github' | 'gitlab'): string {
	const parts: string[] = [];

	if (item.severity) {
		parts.push(`**${item.severity.toUpperCase()}**`);
	}

	if (item.body.trim()) {
		parts.push(item.body.trim());
	}

	if (item.suggestion !== undefined) {
		if (item.anchor.side !== 'new') {
			throw new Error('Native suggestions require a new-side target.');
		}

		const span = item.anchor.end - item.anchor.start;

		const marker = provider === 'gitlab' ? `suggestion:-${span}+0` : 'suggestion';

		parts.push(suggestionFence(item.suggestion, marker));
	}

	if (parts.length === 0) {
		throw new Error('A provider comment must have content.');
	}

	return parts.join('\n\n');
}

function publishItems(board: ReviewBoard, operation: ReviewOperation): ReviewItem[] {
	if (operation.kind !== 'publish' || operation.snapshotID !== board.snapshot.id || !board.snapshot.remote) {
		throw new Error('The publication source is invalid.');
	}

	const selected = selectedStagedItems(board, operation.itemIDs);

	if (
		selected.length === 0 ||
		selected.length !== new Set(operation.itemIDs).size ||
		selected.some(item => item.outdated || !validReviewAnchor(board.snapshot, item.anchor))
	) {
		throw new Error('The publication selection changed or contains outdated comments.');
	}

	return selected;
}

function githubEvent(verdict: ReviewOperation['verdict']) {
	switch (verdict) {
		case 'approve':
			return 'APPROVE';
		case 'request-changes':
			return 'REQUEST_CHANGES';
		case 'pending':
			return undefined;
		default:
			return 'COMMENT';
	}
}

export function buildGitHubPublication(board: ReviewBoard, operation: ReviewOperation) {
	const remote = board.snapshot.remote;

	if (!remote || remote.provider !== 'github' || remote.host !== 'github.com') {
		throw new Error('This source is not an authenticated GitHub pull request.');
	}

	const items = publishItems(board, operation);

	const comments = items.map(item => {
		const side = item.anchor.side === 'new' ? 'RIGHT' : 'LEFT';

		return {
			path: item.anchor.path,
			body: commentBody(item, 'github'),
			line: item.anchor.end,
			side,
			...(item.anchor.start !== item.anchor.end
				? {
						start_line: item.anchor.start,
						start_side: side,
					}
				: {}),
		};
	});

	const event = githubEvent(operation.verdict);

	return {
		operationID: operation.id,
		itemIDs: items.map(item => item.id),
		method: 'POST',
		endpoint: `repos/${remote.repository}/pulls/${remote.number}/reviews`,
		body: {
			commit_id: remote.headSHA,
			...(event ? { event } : {}),
			...(operation.summary?.trim() ? { body: operation.summary.trim() } : {}),
			comments,
		},
	};
}

async function gitLabPathCode(path: string): Promise<string> {
	if (!globalThis.crypto?.subtle) {
		throw new Error('Native multiline GitLab discussions require Web Crypto support.');
	}

	const digest = await globalThis.crypto.subtle.digest('SHA-1', new TextEncoder().encode(path));

	return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function gitLabPosition(board: ReviewBoard, remote: RemoteReviewIdentity, item: ReviewItem) {
	const file = board.snapshot.files.find(candidate => candidate.path === item.anchor.path);

	if (!file || !remote.startSHA) {
		throw new Error('The GitLab position is incomplete.');
	}

	const common = {
		position_type: 'text',
		base_sha: remote.baseSHA,
		start_sha: remote.startSHA,
		head_sha: remote.headSHA,
		old_path: file.oldPath ?? file.path,
		new_path: file.newPath ?? file.path,
	};
	const hunk = findAnchorHunk(file, item.anchor);

	if (!hunk) {
		throw new Error('The GitLab target hunk is unavailable.');
	}

	const coordinate = (number: number) => {
		const line = hunk.lines.find(candidate => candidate[item.anchor.side] === number);

		if (!line) {
			throw new Error('The GitLab target line is unavailable.');
		}

		return {
			...(line.old === undefined ? {} : { old_line: line.old }),
			...(line.new === undefined ? {} : { new_line: line.new }),
		};
	};

	const end = coordinate(item.anchor.end);

	if (item.anchor.start === item.anchor.end) {
		return { ...common, ...end };
	}

	const pathCode = await gitLabPathCode(file.newPath ?? file.oldPath ?? file.path);

	const positionLine = (number: number) => {
		const line = coordinate(number);

		return {
			...line,
			type: item.anchor.side,
			line_code: `${pathCode}_${line.old_line ?? 0}_${line.new_line ?? 0}`,
		};
	};

	return {
		...common,
		...end,
		line_range: {
			start: positionLine(item.anchor.start),
			end: positionLine(item.anchor.end),
		},
	};
}

export async function buildGitLabPublications(board: ReviewBoard, operation: ReviewOperation) {
	const remote = board.snapshot.remote;

	if (!remote || remote.provider !== 'gitlab') {
		throw new Error('This source is not an authenticated GitLab merge request.');
	}

	if (operation.verdict === 'pending') {
		throw new Error('GitHub pending reviews are not supported on GitLab.');
	}

	if (operation.verdict === 'request-changes') {
		throw new Error('This integration does not support the GitLab request-changes action.');
	}

	const items = publishItems(board, operation);

	const endpoint = `projects/${encodeURIComponent(remote.repository)}/merge_requests/${remote.number}`;

	return {
		operationID: operation.id,
		host: remote.host,

		discussions: await Promise.all(
			items.map(async item => ({
				itemID: item.id,
				method: 'POST',
				endpoint: `${endpoint}/discussions`,
				body: {
					body: commentBody(item, 'gitlab'),
					position: await gitLabPosition(board, remote, item),
				},
			}))
		),

		...(operation.summary?.trim()
			? {
					summary: {
						method: 'POST',
						endpoint: `${endpoint}/notes`,
						body: { body: operation.summary.trim() },
					},
				}
			: {}),

		...(operation.verdict === 'approve'
			? {
					approval: {
						method: 'POST',
						endpoint: `${endpoint}/approve`,
						body: { sha: remote.headSHA },
					},
				}
			: {}),
	};
}
