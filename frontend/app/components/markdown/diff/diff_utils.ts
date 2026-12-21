import type { InteractiveDiffFile } from '@/components/markdown/diff/diff_apply_model';
import { parseInteractiveDiff } from '@/components/markdown/diff/diff_apply_model';
import { ApplyUnifiedDiffDiagnosticLevel } from '@/components/markdown/diff/unified_diff';

import type {
	DiffFileChange,
	DiffHunk,
	DiffLine,
	DiffParseIssue,
	DiffParseResult,
	IDiffUtilities,
} from '@/appsdk/utils/diff/diff_utils_interface';
import {
	DiffChangeKind,
	DiffLineKind,
	DiffParseState,
	DiffSyntax as Syntax,
} from '@/appsdk/utils/diff/diff_utils_interface';

type InteractiveDiffHunk = InteractiveDiffFile['hunks'][number];

interface SourceRange {
	readonly start: number;
	readonly end: number;
}

const DEV_NULL = '/dev/null';
const NO_SECTION_CODES = new Set(['no_file_sections', 'no_openai_file_sections']);

function normalizeDiffPath(path: string | undefined): string | undefined {
	const value = path?.trim();
	if (!value || value === DEV_NULL) {
		return undefined;
	}
	return value;
}

function changeKind(
	file: InteractiveDiffFile,
	oldPath: string | undefined,
	newPath: string | undefined
): DiffChangeKind {
	if (file.id === 'unsplit-section') {
		return DiffChangeKind.Unknown;
	}
	if (file.kind === 'rename') {
		return DiffChangeKind.Rename;
	}
	if (!oldPath && newPath) {
		return DiffChangeKind.Create;
	}
	if (oldPath && !newPath) {
		return DiffChangeKind.Delete;
	}
	if (oldPath || newPath) {
		return DiffChangeKind.Modify;
	}
	return DiffChangeKind.Unknown;
}

function parseHunkCoordinates(header: string): {
	readonly oldStart: number;
	readonly oldCount: number;
	readonly newStart: number;
	readonly newCount: number;
} {
	const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(header);
	if (!match) {
		return { oldStart: 0, oldCount: 0, newStart: 0, newCount: 0 };
	}

	return {
		oldStart: Number(match[1] ?? 0),
		oldCount: match[2] === undefined ? 1 : Number(match[2]),
		newStart: Number(match[3] ?? 0),
		newCount: match[4] === undefined ? 1 : Number(match[4]),
	};
}

function toDiffHunk(hunk: InteractiveDiffHunk): DiffHunk {
	const coordinates = parseHunkCoordinates(hunk.header);
	const lines: DiffLine[] = [];

	for (const raw of hunk.sourceText.split('\n').slice(1)) {
		if (raw.length === 0 || raw.startsWith('\\')) {
			continue;
		}
		const prefix = raw[0];
		if (prefix !== ' ' && prefix !== '+' && prefix !== '-') {
			break;
		}
		lines.push({
			kind: prefix === '+' ? DiffLineKind.Added : prefix === '-' ? DiffLineKind.Removed : DiffLineKind.Context,
			text: raw.slice(1),
		});
	}

	return {
		id: hunk.id,
		...coordinates,
		lines,
	};
}

function sourceRanges(source: string, files: readonly InteractiveDiffFile[]): Map<string, SourceRange> {
	const ranges = new Map<string, SourceRange>();
	let cursor = 0;

	for (const file of files) {
		if (file.id === 'unsplit-section') {
			ranges.set(file.id, { start: 0, end: source.length });
			cursor = source.length;
			continue;
		}
		const body = file.sourceText.endsWith('\n') ? file.sourceText.slice(0, -1) : file.sourceText;
		const start = body.length === 0 ? cursor : source.indexOf(body, cursor);
		if (start < 0) {
			const end = Math.min(source.length, cursor + body.length);
			ranges.set(file.id, { start: cursor, end });
			cursor = end;
			continue;
		}
		const end = start + body.length;
		ranges.set(file.id, { start, end });
		cursor = end;
	}

	return ranges;
}

function hasNoSectionFallback(parsed: ReturnType<typeof parseInteractiveDiff>): boolean {
	if (parsed.files.length !== 1 || parsed.files[0]?.id !== 'unsplit-section') {
		return false;
	}
	const diagnostics = [...parsed.diagnostics, ...(parsed.files[0]?.diagnostics ?? [])];
	return diagnostics.some(diagnostic => NO_SECTION_CODES.has(diagnostic.code ?? ''));
}

function parseIssues(parsed: ReturnType<typeof parseInteractiveDiff>): DiffParseIssue[] {
	const issues: DiffParseIssue[] = [];
	const seen = new Set<string>();
	const diagnostics = [...parsed.diagnostics, ...parsed.files.flatMap(file => file.diagnostics)];

	for (const diagnostic of diagnostics) {
		if (diagnostic.level === ApplyUnifiedDiffDiagnosticLevel.Info) {
			continue;
		}
		const code = diagnostic.code?.trim() ?? '';
		if (NO_SECTION_CODES.has(code)) {
			continue;
		}
		const issueCode = code || 'diff-parse';
		const key = `${diagnostic.level}\u0000${issueCode}\u0000${diagnostic.message}`;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		issues.push({ code: issueCode, message: diagnostic.message });
	}

	return issues;
}

function toFileChange(file: InteractiveDiffFile, range: SourceRange): DiffFileChange {
	const oldPath = normalizeDiffPath(file.oldPath);
	const newPath = normalizeDiffPath(file.newPath);
	return {
		id: file.id,
		kind: changeKind(file, oldPath, newPath),
		...(oldPath !== undefined ? { oldPath } : {}),
		...(newPath !== undefined ? { newPath } : {}),
		hunks: file.hunks.map(hunk => toDiffHunk(hunk)),
		range,
	};
}

/**
 * Component-owned implementation of the public application diff utility.
 * This module does read-only parsing only.
 */
export const diffUtilities: IDiffUtilities = {
	supportedSyntaxes: [Syntax.Auto, Syntax.Unified, Syntax.Git, Syntax.ApplyPatch],

	parse(request): DiffParseResult {
		const language =
			request.syntax === Syntax.ApplyPatch
				? 'patch'
				: request.syntax === Syntax.Unified || request.syntax === Syntax.Git
					? 'diff'
					: '';
		const parsed = parseInteractiveDiff(request.source, language);
		const sourceFiles = hasNoSectionFallback(parsed) ? [] : parsed.files;
		const issues = parseIssues(parsed);

		if (sourceFiles.length === 0) {
			issues.push({
				code: 'no-files',
				message: 'No file changes were found in the diff source.',
			});
		}

		const ranges = sourceRanges(request.source, sourceFiles);
		const files = sourceFiles.map(file =>
			toFileChange(file, ranges.get(file.id) ?? { start: 0, end: request.source.length })
		);

		const state =
			files.length === 0
				? DiffParseState.Invalid
				: issues.length > 0
					? DiffParseState.Partial
					: DiffParseState.Complete;

		return {
			state,
			source: request.source,
			files,
			issues,
		};
	},
};
