import { createTwoFilesPatch } from 'diff';

import type { DiffSide } from '@/appsdk/app/components/diff/unified_diff';
import {
	assertRelativeDiffPath,
	diffLocationLabel,
	diffSideLines,
	findAnchorHunk,
} from '@/appsdk/app/components/diff/unified_diff';

import type { ReviewBoard, ReviewItem } from '@/codereviews/spec';
import { validReviewAnchor } from '@/codereviews/lib/annotations';

export function selectedStagedItems(board: ReviewBoard, selectedIDs?: readonly string[]): ReviewItem[] {
	const selected = selectedIDs ? new Set(selectedIDs) : undefined;

	return board.items.filter(item => item.state === 'staged' && (!selected || selected.has(item.id)));
}

function fence(value: string, language = ''): string {
	const longest = Math.max(2, ...[...value.matchAll(/`+/gu)].map(match => match[0].length));

	const delimiter = '`'.repeat(longest + 1);

	return `${delimiter}${language}\n${value}\n${delimiter}`;
}

function title(value: string): string {
	return value.replaceAll(/[\r\n]/gu, ' ').trim();
}

function sortedItems(items: readonly ReviewItem[]): ReviewItem[] {
	return [...items].toSorted(
		(left, right) =>
			left.anchor.path.localeCompare(right.anchor.path) ||
			left.anchor.start - right.anchor.start ||
			left.anchor.end - right.anchor.end
	);
}

export function exportReviewMarkdown(board: ReviewBoard, selectedIDs?: readonly string[], summary = ''): string {
	const items = sortedItems(selectedStagedItems(board, selectedIDs));

	if (items.length === 0) {
		throw new Error('There are no selected staged comments.');
	}

	const lines = ['# Code review', '', title(board.snapshot.title), ''];

	if (summary.trim()) {
		lines.push(summary.trim(), '');
	}

	for (const [path, group] of Map.groupBy(items, item => item.anchor.path)) {
		lines.push(`## ${title(path)}`, '');

		for (const item of group) {
			const severity = item.severity ? `[${item.severity.toUpperCase()}] ` : '';

			lines.push(`### ${severity}${title(diffLocationLabel(item.anchor))}`, '');

			if (item.outdated) {
				lines.push('Original source location is outdated.', '');
			}

			if (item.body) {
				lines.push(item.body, '');
			}

			lines.push('Reviewed source:', '', fence(item.anchor.lines.join('\n')), '');

			if (item.suggestion !== undefined) {
				lines.push('Suggested replacement:', '', fence(item.suggestion, 'suggestion'), '');
			}
		}
	}

	return `${lines.join('\n').trimEnd()}\n`;
}

export function exportReviewFixPrompt(board: ReviewBoard, selectedIDs?: readonly string[]): string {
	const items = sortedItems(selectedStagedItems(board, selectedIDs));

	if (items.length === 0) {
		throw new Error('There are no selected staged comments.');
	}

	return [
		'Address the following explicitly selected code review comments.',
		'Inspect the current source before making changes.',
		'Preserve unrelated behavior.',
		'If the current source no longer matches, explain the conflict instead of guessing.',
		'',
		...items.flatMap((item, index) => [
			`${index + 1}. ${diffLocationLabel(item.anchor)}`,
			...(item.severity ? [`Severity: ${item.severity}`] : []),
			...(item.outdated ? ['Location: outdated. Recheck before editing.'] : []),
			item.body,
			'Original:',
			fence(item.anchor.lines.join('\n')),
			...(item.suggestion !== undefined ? ['Suggested replacement:', fence(item.suggestion)] : []),
			'',
		]),
	].join('\n');
}

function quotePath(path: string): string {
	assertRelativeDiffPath(path);

	if (/[\\"]/u.test(path)) {
		throw new Error('Patch export does not support backslashes or quotation marks in file paths.');
	}

	return path;
}

function coordinate(line: number, count: number): string {
	return `${line},${count}`;
}

interface Replacement {
	start: number;
	end: number;
	lines: string[];
}

function replacementLines(value: string): string[] {
	if (value === '') {
		return [];
	}

	const normalized = value.replaceAll('\r\n', '\n');

	return normalized.endsWith('\n') ? normalized.slice(0, -1).split('\n') : normalized.split('\n');
}

function assertNonOverlapping(items: readonly ReviewItem[]): void {
	let end = 0;

	for (const item of items) {
		if (item.anchor.start <= end) {
			throw new Error(`Overlapping suggestions in ${item.anchor.path}.`);
		}

		end = item.anchor.end;
	}
}

export function exportReviewPatch(board: ReviewBoard, selectedIDs?: readonly string[]): string {
	const items = sortedItems(selectedStagedItems(board, selectedIDs).filter(item => item.suggestion !== undefined));

	if (items.length === 0) {
		throw new Error('Select at least one staged code suggestion.');
	}

	const output: string[] = [];

	for (const [path, group] of Map.groupBy(items, item => item.anchor.path)) {
		const file = board.snapshot.files.find(candidate => candidate.path === path);

		if (!file || !file.newPath || file.kind === 'binary') {
			throw new Error(`No editable new-side source exists for ${path}.`);
		}

		assertNonOverlapping(group);

		const byHunk = new Map<string, Replacement[]>();

		for (const item of group) {
			if (item.outdated || item.anchor.side !== 'new' || !validReviewAnchor(board.snapshot, item.anchor)) {
				throw new Error(`Re-anchor the suggestion at ${diffLocationLabel(item.anchor)}.`);
			}

			const hunk = findAnchorHunk(file, item.anchor);

			if (!hunk || item.suggestion === undefined) {
				throw new Error('The suggestion has no current source hunk.');
			}

			const existing = byHunk.get(hunk.id) ?? [];

			existing.push({
				start: item.anchor.start,
				end: item.anchor.end,
				lines: replacementLines(item.suggestion),
			});

			byHunk.set(hunk.id, existing);
		}

		const name = quotePath(file.newPath);

		const fileOutput = [`diff --git a/${name} b/${name}`, `--- a/${name}`, `+++ b/${name}`];

		let offset = 0;
		let changed = false;

		for (const hunk of file.hunks) {
			const replacements = byHunk.get(hunk.id);

			if (!replacements?.length) {
				continue;
			}

			const side: DiffSide = 'new';
			const original = diffSideLines(hunk, side);

			if (original.length === 0) {
				throw new Error(`The selected hunk in ${path} has no new-side content.`);
			}

			const lines: string[] = [];
			let position = 0;
			let delta = 0;

			const append = (prefix: ' ' | '-' | '+', text: string, noNewline = false) => {
				lines.push(`${prefix}${text}`);

				if (noNewline) {
					lines.push('\\ No newline at end of file');
				}
			};

			for (const replacement of replacements) {
				const start = original.findIndex(line => line.new === replacement.start);
				const end = original.findIndex(line => line.new === replacement.end);

				if (start < position || end < start) {
					throw new Error(`The replacement range in ${path} is invalid.`);
				}

				while (position < start) {
					append(' ', original[position].text, original[position].noNewline);
					position += 1;
				}

				const removed = original.slice(start, end + 1);
				const unchanged =
					removed.length === replacement.lines.length &&
					removed.every((line, index) => line.text === replacement.lines[index]);

				if (unchanged) {
					for (const line of removed) {
						append(' ', line.text, line.noNewline);
					}

					position = end + 1;
					continue;
				}

				for (const line of removed) {
					append('-', line.text, line.noNewline);
				}

				for (const [index, line] of replacement.lines.entries()) {
					append('+', line, Boolean(index === replacement.lines.length - 1 && removed.at(-1)?.noNewline));
				}

				delta += replacement.lines.length - removed.length;
				position = end + 1;
			}

			while (position < original.length) {
				append(' ', original[position].text, original[position].noNewline);
				position += 1;
			}

			if (!lines.some(line => line.startsWith('+') || line.startsWith('-'))) {
				continue;
			}

			const start = original[0].new;

			if (start === undefined) {
				throw new Error('A source line is missing its coordinate.');
			}

			const newCount = original.length + delta;
			const newStart = start + offset - (newCount === 0 ? 1 : 0);

			fileOutput.push(`@@ -${coordinate(start, original.length)} +${coordinate(newStart, newCount)} @@`, ...lines);

			offset += delta;
			changed = true;
		}

		if (changed) {
			output.push(...fileOutput);
		}
	}

	if (output.length === 0) {
		throw new Error('The selected suggestions do not change the reviewed source.');
	}

	return `${output.join('\n')}\n`;
}

export function suggestionPreview(item: Pick<ReviewItem, 'anchor' | 'suggestion'>): string {
	if (item.suggestion === undefined) {
		return '';
	}

	const original = item.anchor.lines.join('\n');
	const replacement = item.suggestion;

	return createTwoFilesPatch(
		`a/${item.anchor.path}`,
		`b/${item.anchor.path}`,
		`${original}\n`,
		replacement === '' ? '' : `${replacement.replace(/\n$/u, '')}\n`,
		'',
		'',
		{ context: 3 }
	);
}
