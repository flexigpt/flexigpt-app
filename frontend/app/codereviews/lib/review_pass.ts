import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import type { DiffHunk, DiffLine } from '@/appsdk/app/components/diff/unified_diff';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';

import type { ReviewAIKind, ReviewBoard, ReviewPassPart } from '@/codereviews/spec';

interface ReviewInputHunk {
	path: string;
	header: string;
	lines: Array<{
		old?: number;
		new?: number;
		text: string;
	}>;
}

export interface PlannedReviewPart {
	part: ReviewPassPart;
	hunks: ReviewInputHunk[];
}

interface PassPlanOptions {
	board: ReviewBoard;
	model: UIModelOption;
	kind: ReviewAIKind;
	path?: string;
	hunkID?: string;
	request: string;
}

const encoder = new TextEncoder();

const MAX_REVIEW_PARTS = 128;

function byteSize(value: unknown): number {
	return encoder.encode(JSON.stringify(value)).byteLength;
}

export function reviewModelBudget(model: UIModelOption): number {
	const tokens = model.requestPatch?.defaults?.maxPromptTokens ?? model.maxPromptLength;

	if (!Number.isSafeInteger(tokens) || tokens <= 0) {
		return 48 * 1024;
	}

	// This is a conservative planning heuristic, not a provider tokenizer.
	return Math.max(4096, Math.min(96 * 1024, Math.floor(tokens * 1.5)));
}

function lineValue(line: DiffLine) {
	return {
		old: line.old,
		new: line.new,
		text: line.text,
	};
}

function partitionHunk(path: string, hunk: DiffHunk, budget: number): ReviewInputHunk[] {
	const fragments: ReviewInputHunk[] = [];

	const prefix = {
		path,
		header: hunk.header,
	};

	const overhead = byteSize({ ...prefix, lines: [] });
	let used = overhead;
	let lines: ReviewInputHunk['lines'] = [];

	for (const original of hunk.lines) {
		const line = lineValue(original);
		const cost = byteSize(line) + 1;

		if (cost + overhead > budget) {
			throw new Error(`A line in ${path} is too large for this model. Select another model or a smaller source.`);
		}

		if (lines.length > 0 && used + cost > budget) {
			fragments.push({ ...prefix, lines });

			lines = [];
			used = overhead;
		}

		lines.push(line);
		used += cost;
	}

	if (lines.length > 0) {
		fragments.push({ ...prefix, lines });
	}

	return fragments;
}

export function planReviewPass(options: PassPlanOptions): PlannedReviewPart[] {
	const passID = getUUIDv7();

	if (options.kind === 'ask' || options.kind === 'staged-summary') {
		return [
			{
				part: { passID, index: 1, total: 1 },
				hunks: [],
			},
		];
	}

	const instructions = (options.board.instructions ?? []).map(item => item.text);

	const overhead =
		byteSize({
			request: options.request,
			instructions,
		}) + 2048;

	const budget = reviewModelBudget(options.model) - overhead;

	if (budget < 2048) {
		throw new Error(
			'The selected review instructions leave insufficient room for source. Reduce instructions or select a larger-context model.'
		);
	}

	const hunkBudget = Math.floor(budget * 0.8);
	const chunks: ReviewInputHunk[][] = [];

	let current: ReviewInputHunk[] = [];
	let used = 0;

	for (const file of options.board.snapshot.files) {
		if ((options.kind === 'file' || options.kind === 'hunk') && file.path !== options.path) {
			continue;
		}

		for (const hunk of file.hunks) {
			if (options.kind === 'hunk' && hunk.id !== options.hunkID) {
				continue;
			}

			for (const fragment of partitionHunk(file.path, hunk, hunkBudget)) {
				const cost = byteSize(fragment) + 1;

				if (current.length > 0 && used + cost > hunkBudget) {
					chunks.push(current);
					current = [];
					used = 0;
				}

				current.push(fragment);
				used += cost;

				if (chunks.length >= MAX_REVIEW_PARTS) {
					throw new Error(`This scope exceeds ${MAX_REVIEW_PARTS} AI parts. Select individual files instead.`);
				}
			}
		}
	}

	if (current.length > 0) {
		chunks.push(current);
	}

	if (chunks.length === 0) {
		throw new Error('The selected scope contains no reviewable text.');
	}

	if (options.kind === 'summary' && chunks.length > 1) {
		// Each answer is a partial summary. The document combines them
		// without pretending that a separate synthesis request was made.
	}

	return chunks.map((hunks, index) => ({
		hunks,
		part: {
			passID,
			index: index + 1,
			total: chunks.length,
		},
	}));
}
