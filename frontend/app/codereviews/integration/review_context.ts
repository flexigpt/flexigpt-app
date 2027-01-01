import type { DiffFile, DiffSide } from '@/appsdk/app/components/diff/unified_diff';
import { diffSideLines, parseUnifiedDiff } from '@/appsdk/app/components/diff/unified_diff';

import type { ReviewSnapshot } from '@/codereviews/spec';
import { reviewCommands } from '@/codereviews/integration/review_commands';
import { readReviewFile } from '@/codereviews/integration/review_text';

const expandedGitSnapshots = new WeakMap<
	ReviewSnapshot,
	{
		context: number;
		files: DiffFile[];
	}
>();

const providerFiles = new WeakMap<ReviewSnapshot, Map<string, string[]>>();

function sourceLines(text: string): string[] {
	if (text.includes('\0')) {
		throw new Error('The surrounding source is binary.');
	}

	const lines = text.replaceAll('\r\n', '\n').split('\n');

	if (lines.at(-1) === '') {
		lines.pop();
	}

	return lines;
}

function validateKnownLines(file: DiffFile, side: DiffSide, lines: string[]): void {
	for (const hunk of file.hunks) {
		for (const line of diffSideLines(hunk, side)) {
			const number = line[side];

			if (number !== undefined && lines[number - 1] !== line.text) {
				throw new Error('The source changed. Refresh the review before expanding context.');
			}
		}
	}
}

function changes(file: DiffFile): string {
	return JSON.stringify(
		file.hunks.flatMap(hunk =>
			hunk.lines.flatMap(line => (line.kind === 'context' ? [] : [[line.kind, line.old, line.new, line.text]]))
		)
	);
}

async function expandedGitFile(
	snapshot: ReviewSnapshot,
	file: DiffFile,
	context: number,
	signal?: AbortSignal
): Promise<DiffFile> {
	if (snapshot.source.kind !== 'git') {
		throw new Error('A local Git snapshot is required.');
	}

	let cached = expandedGitSnapshots.get(snapshot);

	if (!cached || cached.context < context) {
		const nextContext = Math.min(2000, Math.max(context, cached ? cached.context * 2 : 60));

		const diff = await reviewCommands.gitDiff(snapshot.source, signal, nextContext);
		const files = parseUnifiedDiff(diff);

		signal?.throwIfAborted();

		const current = files.find(candidate => candidate.path === file.path);

		if (!current || changes(current) !== changes(file)) {
			throw new Error('The Git source changed. Refresh the review first.');
		}

		cached = { context: nextContext, files };
		expandedGitSnapshots.set(snapshot, cached);
	}

	const expanded = cached.files.find(candidate => candidate.path === file.path);

	if (!expanded || changes(expanded) !== changes(file)) {
		throw new Error('The requested Git context is no longer available.');
	}

	return expanded;
}

export async function readReviewContext(
	snapshot: ReviewSnapshot,
	path: string,
	side: DiffSide,
	start: number,
	count: number,
	signal?: AbortSignal
): Promise<{ snapshotID: string; start: number; lines: string[] }> {
	if (!Number.isSafeInteger(start) || !Number.isSafeInteger(count) || start < 1 || count < 1 || count > 100) {
		throw new Error('Invalid surrounding context range.');
	}

	const file = snapshot.files.find(candidate => candidate.path === path);

	if (!file) {
		throw new Error('The requested file does not belong to this review.');
	}

	signal?.throwIfAborted();

	if (snapshot.source.kind === 'git') {
		const existing = file.hunks.flatMap(hunk => diffSideLines(hunk, side));

		let distance = Number.POSITIVE_INFINITY;

		for (const line of existing) {
			const number = line[side];

			if (number !== undefined) {
				distance = Math.min(distance, Math.abs(number - start));
			}
		}

		if (distance + count > 2000) {
			throw new Error('Open the source file to inspect more distant context.');
		}

		const expanded = await expandedGitFile(snapshot, file, distance + count + 3, signal);

		const indexed = new Map(
			expanded.hunks.flatMap(hunk => diffSideLines(hunk, side).map(line => [line[side], line.text] as const))
		);

		const lines: string[] = [];

		for (let line = start; line < start + count; line += 1) {
			const text = indexed.get(line);

			if (text === undefined) {
				break;
			}

			lines.push(text);
		}

		return { snapshotID: snapshot.id, start, lines };
	}

	let lines: string[];

	if (snapshot.source.kind === 'compare') {
		const filePath = side === 'old' ? snapshot.source.beforePath : snapshot.source.afterPath;

		lines = sourceLines(await readReviewFile(filePath, signal));
	} else if (snapshot.remote) {
		const sourcePath = side === 'old' ? file.oldPath : file.newPath;

		if (!sourcePath) {
			throw new Error('The requested side has no source file.');
		}

		const key = `${side}:${sourcePath}`;
		const cache = providerFiles.get(snapshot) ?? new Map<string, string[]>();

		const cached = cache.get(key);

		if (cached) {
			lines = cached;
		} else {
			const text = await reviewCommands.file(snapshot.remote, sourcePath, side, signal);

			if (text.length > 2 * 1024 * 1024) {
				throw new Error('The context file exceeds the preview budget.');
			}

			lines = sourceLines(text);

			validateKnownLines(file, side, lines);

			if (cache.size >= 8) {
				const oldest = cache.keys().next().value;

				if (oldest !== undefined) {
					cache.delete(oldest);
				}
			}

			cache.set(key, lines);
			providerFiles.set(snapshot, cache);
		}
	} else {
		throw new Error('This review source has no surrounding file context.');
	}

	signal?.throwIfAborted();

	validateKnownLines(file, side, lines);

	return {
		snapshotID: snapshot.id,
		start,
		lines: lines.slice(start - 1, start - 1 + count),
	};
}
