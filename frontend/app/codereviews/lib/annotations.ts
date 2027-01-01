import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import type { DiffAnchor, DiffFile } from '@/appsdk/app/components/diff/unified_diff';
import { makeDiffAnchor, relocateDiffAnchor } from '@/appsdk/app/components/diff/unified_diff';

import type {
	ReviewBoard,
	ReviewEdit,
	ReviewItem,
	ReviewOperationResult,
	ReviewSeverity,
	ReviewSnapshot,
} from '@/codereviews/spec';

export function generatedFile(path: string): boolean {
	return (
		/(?:^|\/)(?:go\.sum|yarn\.lock|pnpm-lock\.yaml|package-lock\.json|Cargo\.lock|composer\.lock)$/iu.test(path) ||
		/\.(?:pb\.go|generated\.[a-z0-9]+|min\.(?:css|js)|snap)$/iu.test(path) ||
		/(?:^|\/)(?:generated|vendor|dist|node_modules)\//iu.test(path)
	);
}

export function severityRank(value?: ReviewSeverity): number {
	switch (value) {
		case 'blocker':
			return 0;
		case 'issue':
			return 1;
		case 'nit':
			return 2;
		default:
			return 3;
	}
}

export function validReviewAnchor(snapshot: ReviewSnapshot, anchor: DiffAnchor): boolean {
	const file = snapshot.files.find(candidate => candidate.path === anchor.path);

	if (!file) {
		return false;
	}

	try {
		const current = makeDiffAnchor(file, anchor);

		return (
			current.lines.length === anchor.lines.length && current.lines.every((line, index) => line === anchor.lines[index])
		);
	} catch {
		return false;
	}
}

export function reviewFindingKey(anchor: DiffAnchor, body: string): string {
	return JSON.stringify([
		anchor.path,
		anchor.side,
		anchor.start,
		anchor.end,
		body.replaceAll(/\s+/gu, ' ').trim().toLocaleLowerCase(),
	]);
}

function editValues(edit: ReviewEdit): ReviewEdit {
	const body = edit.body.trim();

	if (!body && edit.suggestion === undefined) {
		throw new Error('Write a comment or add a code suggestion.');
	}

	if (body.length > 32_000 || (edit.suggestion?.length ?? 0) > 128_000) {
		throw new Error('The comment or suggestion is too large.');
	}

	if (edit.suggestion !== undefined && edit.anchor.side !== 'new') {
		throw new Error('Code suggestions require a selection on the new side.');
	}

	return {
		anchor: structuredClone(edit.anchor),
		body,
		severity: edit.severity,
		category: edit.category?.trim() || undefined,
		suggestion: edit.suggestion,
	};
}

export function stageReviewEdit(
	board: ReviewBoard,
	edit: ReviewEdit,
	existingID?: string,
	followUp = false
): ReviewBoard {
	if (!validReviewAnchor(board.snapshot, edit.anchor)) {
		throw new Error('The selected source changed. Select the target again.');
	}

	const values = editValues(edit);
	const existing = board.items.find(item => item.id === existingID);

	if (existingID && !existing) {
		throw new Error('This comment is no longer available.');
	}

	const now = new Date().toISOString();

	if (existing && existing.state !== 'sent' && !followUp) {
		return {
			...board,
			items: board.items.map(item =>
				item.id === existing.id
					? {
							...item,
							...values,
							state: 'staged',
							outdated: false,
							updatedAt: now,
						}
					: item
			),
		};
	}

	const item: ReviewItem = {
		id: getUUIDv7(),
		...values,
		originalAnchor: structuredClone(values.anchor),
		state: 'staged',
		origin: 'manual',
		createdAt: now,
		updatedAt: now,
		...(existing?.state === 'sent' ? { parentSentID: existing.id } : {}),
	};

	return {
		...board,
		items: [...board.items, item],
	};
}

export function stageFinding(board: ReviewBoard, id: string): ReviewBoard {
	const item = board.items.find(candidate => candidate.id === id);

	if (!item || item.state !== 'ai' || item.outdated) {
		throw new Error('The finding is unavailable or outdated.');
	}

	return stageReviewEdit(board, item, id);
}

export function unstageFinding(board: ReviewBoard, id: string): ReviewBoard {
	return {
		...board,
		items: board.items.map(item =>
			item.id === id && item.state === 'staged' && item.origin === 'ai'
				? {
						...item,
						state: 'ai',
						updatedAt: new Date().toISOString(),
					}
				: item
		),
	};
}

export function removeReviewItems(board: ReviewBoard, ids: readonly string[]): ReviewBoard {
	const selected = new Set(ids);
	const dismissed = new Set(board.dismissedFindingKeys);

	for (const item of board.items) {
		if (selected.has(item.id) && item.findingKey) {
			dismissed.add(item.findingKey);
		}
	}

	return {
		...board,
		items: board.items.filter(item => !selected.has(item.id)),
		dismissedFindingKeys: [...dismissed],
	};
}

export function refreshReviewBoard(board: ReviewBoard, snapshot: ReviewSnapshot): ReviewBoard {
	if (board.pendingOperation) {
		throw new Error('Resolve the previous action before refreshing the review.');
	}

	const previous = board.snapshot;

	const identical = previous.diff === snapshot.diff;

	const items = board.items.map(item => {
		if (identical && validReviewAnchor(snapshot, item.anchor)) {
			return item;
		}

		const relocated = relocateDiffAnchor(item.anchor, snapshot.files);

		if (!relocated) {
			return {
				...item,
				outdated: true,
			};
		}

		return {
			...item,
			anchor: relocated,
			outdated: false,
		};
	});

	return {
		...board,
		snapshot: identical ? { ...snapshot, id: previous.id } : snapshot,
		items,
	};
}

export function applyReviewOperationResult(board: ReviewBoard, result: ReviewOperationResult): ReviewBoard {
	const operation = board.pendingOperation;

	if (!operation || operation.id !== result.operationID) {
		throw new Error('The result belongs to another review action.');
	}

	const requestedIDs = new Set(operation.itemIDs);
	const confirmed = new Map(result.confirmed.map(item => [item.itemID, item]));

	if (
		result.confirmed.some(item => !requestedIDs.has(item.itemID)) ||
		result.failures.some(item => !requestedIDs.has(item.itemID)) ||
		result.failures.some(item => confirmed.has(item.itemID))
	) {
		throw new Error('The review action returned inconsistent item identities.');
	}

	const now = new Date().toISOString();

	return {
		...board,
		items: board.items.map(item => {
			const success = confirmed.get(item.id);

			if (!success || item.state !== 'staged') {
				return item;
			}

			return {
				...item,
				state: 'sent',
				updatedAt: now,
				delivery: {
					kind:
						success.delivery ??
						(operation.kind === 'apply' ? 'applied' : operation.verdict === 'pending' ? 'pending' : 'published'),
					at: now,
					operationID: operation.id,
					remoteID: success.remoteID,
				},
			};
		}),
		pendingOperation: result.uncertain ? operation : undefined,
	};
}

export function fileReviewCounts(file: DiffFile, items: readonly ReviewItem[]) {
	const relevant = items.filter(item => item.anchor.path === file.path);

	return {
		ai: relevant.filter(item => item.state === 'ai').length,
		staged: relevant.filter(item => item.state === 'staged').length,
		sent: relevant.filter(item => item.state === 'sent').length,
		outdated: relevant.filter(item => item.outdated).length,
	};
}
