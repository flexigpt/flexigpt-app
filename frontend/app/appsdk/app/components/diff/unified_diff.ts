export type DiffSide = 'old' | 'new';

export interface DiffLine {
	kind: 'context' | 'addition' | 'deletion';
	text: string;
	old?: number;
	new?: number;
	noNewline?: boolean;
}

export interface DiffHunk {
	id: string;
	header: string;
	oldStart: number;
	oldCount: number;
	newStart: number;
	newCount: number;
	lines: DiffLine[];
}

export interface DiffFile {
	id: string;
	path: string;
	oldPath?: string;
	newPath?: string;
	kind: 'create' | 'delete' | 'modify' | 'rename' | 'binary';
	hunks: DiffHunk[];
	additions: number;
	deletions: number;
}

export interface DiffLocation {
	path: string;
	side: DiffSide;
	start: number;
	end: number;
}

export interface DiffAnchor extends DiffLocation {
	lines: string[];
	before?: string;
	after?: string;
}

export const MAX_DIFF_BYTES = 32 * 1024 * 1024;
const MAX_DIFF_FILES = 8000;
const MAX_DIFF_LINES = 600_000;
const MAX_ANNOTATION_LINES = 500;

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?:.*)$/;

function count(value: string | undefined): number {
	const result = value === undefined ? 1 : Number(value);

	if (!Number.isSafeInteger(result) || result < 0 || result > 100_000_000) {
		throw new Error('The diff contains an invalid line coordinate.');
	}

	return result;
}

function decodeGitPath(value: string): string {
	if (!value.startsWith('"')) {
		return value;
	}

	if (!value.endsWith('"')) {
		throw new Error('The diff contains an incomplete quoted file path.');
	}

	const input = value.slice(1, -1);
	const bytes: number[] = [];

	const escapes: Record<string, number> = {
		t: 9,
		n: 10,
		r: 13,
		b: 8,
		f: 12,
		v: 11,
		a: 7,
		'"': 34,
		'\\': 92,
	};

	const encoder = new TextEncoder();

	for (let index = 0; index < input.length;) {
		if (input[index] !== '\\') {
			const code = input.codePointAt(index);

			if (code === undefined) {
				break;
			}

			const character = String.fromCodePoint(code);
			bytes.push(...encoder.encode(character));
			index += character.length;
			continue;
		}

		index += 1;

		const octal = /^[0-7]{3}/.exec(input.slice(index));

		if (octal) {
			const byte = Number.parseInt(octal[0], 8);

			if (byte > 255) {
				throw new Error('The diff contains an invalid file path escape.');
			}

			bytes.push(byte);
			index += 3;
			continue;
		}

		const escaped = input[index];

		if (!Object.hasOwn(escapes, escaped)) {
			throw new Error('The diff contains an unsupported file path escape.');
		}

		bytes.push(escapes[escaped]);
		index += 1;
	}

	return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
}

function parsePath(value: string, prefix: 'a/' | 'b/'): string | undefined {
	const raw = value.startsWith('"') ? /^"(?:\\.|[^"\\])*"/.exec(value)?.[0] : value.split('\t')[0];

	if (!raw) {
		throw new Error('The diff contains an empty file path.');
	}

	const path = decodeGitPath(raw);

	if (path === '/dev/null') {
		return undefined;
	}

	const normalized = path.startsWith(prefix) ? path.slice(prefix.length) : path;

	assertRelativeDiffPath(normalized);

	return normalized;
}

export function assertRelativeDiffPath(path: string): void {
	if (
		!path ||
		path.length > 4096 ||
		/[\u0000-\u001F\u007F]/u.test(path) ||
		/^[\\/]/u.test(path) ||
		/^[a-z]:/iu.test(path) ||
		path.split(/[\\/]/u).some(part => part === '..' || part === '.' || !part)
	) {
		throw new Error('The diff contains an unsafe or unsupported relative path.');
	}
}

function assertDiffSize(value: string): void {
	if (new TextEncoder().encode(value).byteLength > MAX_DIFF_BYTES) {
		throw new Error('The diff exceeds the 8 MiB review limit.');
	}
}

function newFile(): DiffFile {
	return {
		id: '',
		path: '',
		kind: 'modify',
		hunks: [],
		additions: 0,
		deletions: 0,
	};
}

function parseGitHeader(value: string): [string, string] | undefined {
	const match = /^diff --git ("(?:\\.|[^"\\])*"|a\/.*?) ("(?:\\.|[^"\\])*"|b\/.*)$/u.exec(value);

	if (!match) {
		return undefined;
	}

	const oldPath = parsePath(match[1], 'a/');
	const newPath = parsePath(match[2], 'b/');

	return oldPath && newPath ? [oldPath, newPath] : undefined;
}

export function parseUnifiedDiff(raw: string): DiffFile[] {
	assertDiffSize(raw);

	const lines = raw.replaceAll('\r\n', '\n').split('\n');

	if (lines.length > MAX_DIFF_LINES) {
		throw new Error('The diff contains too many lines.');
	}

	const files: DiffFile[] = [];
	const paths = new Set<string>();

	let file: DiffFile | undefined;
	let hasHeaders = false;
	let binary = false;

	const finish = () => {
		if (!file) {
			return;
		}

		const path = file.newPath ?? file.oldPath;

		if (!path) {
			throw new Error('The diff does not identify a file.');
		}

		if (paths.has(path)) {
			throw new Error(`The diff contains multiple independent changes for ${path}.`);
		}

		paths.add(path);

		file.path = path;
		file.id = path;

		file.kind = binary
			? 'binary'
			: !file.oldPath
				? 'create'
				: !file.newPath
					? 'delete'
					: file.oldPath !== file.newPath
						? 'rename'
						: 'modify';

		files.push(file);

		if (files.length > MAX_DIFF_FILES) {
			throw new Error('The diff contains too many files.');
		}

		file = undefined;
		hasHeaders = false;
		binary = false;
	};

	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index];

		if (line.startsWith('diff --cc ') || line.startsWith('diff --combined ')) {
			throw new Error('Combined merge diffs are not supported. Select a two-parent comparison.');
		}

		if (line.startsWith('diff --git ')) {
			finish();
			file = newFile();

			const pathsFromHeader = parseGitHeader(line);

			if (pathsFromHeader) {
				file.oldPath = pathsFromHeader[0];
				file.newPath = pathsFromHeader[1];
			}

			continue;
		}

		if (line.startsWith('--- ') && lines[index + 1]?.startsWith('+++ ')) {
			if (file && hasHeaders) {
				finish();
			}

			file ??= newFile();
			file.oldPath = parsePath(line.slice(4), 'a/');
			file.newPath = parsePath(lines[index + 1].slice(4), 'b/');
			hasHeaders = true;
			index += 1;
			continue;
		}

		if (file && line.startsWith('rename from ')) {
			file.oldPath = decodeGitPath(line.slice('rename from '.length));
			assertRelativeDiffPath(file.oldPath);
			continue;
		}

		if (file && line.startsWith('rename to ')) {
			file.newPath = decodeGitPath(line.slice('rename to '.length));
			assertRelativeDiffPath(file.newPath);
			continue;
		}

		if (file && (line.startsWith('Binary files ') || line === 'GIT binary patch')) {
			binary = true;
			continue;
		}

		if (!line.startsWith('@@')) {
			if (file?.hunks.length && !binary && /^[+-]/u.test(line) && line !== '-- ') {
				throw new Error('A hunk contains more lines than its header declares.');
			}

			continue;
		}

		const header = HUNK_HEADER.exec(line);

		if (!header || !file || !hasHeaders) {
			throw new Error('The diff contains an invalid or unsupported hunk header.');
		}

		const hunk: DiffHunk = {
			id: `hunk-${file.hunks.length}`,
			header: line,
			oldStart: count(header[1]),
			oldCount: count(header[2]),
			newStart: count(header[3]),
			newCount: count(header[4]),
			lines: [],
		};

		let oldLine = hunk.oldStart;
		let newLine = hunk.newStart;
		const oldEnd = oldLine + hunk.oldCount;
		const newEnd = newLine + hunk.newCount;

		if ((hunk.oldCount > 0 && oldLine === 0) || (hunk.newCount > 0 && newLine === 0)) {
			throw new Error('The diff contains an invalid zero line number.');
		}

		const previous = file.hunks.at(-1);

		if (
			previous &&
			(hunk.oldStart < previous.oldStart + previous.oldCount || hunk.newStart < previous.newStart + previous.newCount)
		) {
			throw new Error('The diff contains overlapping or unordered hunks.');
		}

		while (oldLine < oldEnd || newLine < newEnd) {
			index += 1;
			const entry = lines[index];

			if (entry === undefined) {
				throw new Error('The diff ends inside a hunk.');
			}

			if (entry === '\\ No newline at end of file') {
				const previousLine = hunk.lines.at(-1);

				if (!previousLine) {
					throw new Error('Invalid end-of-file marker.');
				}

				previousLine.noNewline = true;
				continue;
			}

			const text = entry.slice(1);

			switch (entry[0]) {
				case ' ':
					hunk.lines.push({
						kind: 'context',
						old: oldLine++,
						new: newLine++,
						text,
					});
					break;

				case '-':
					hunk.lines.push({
						kind: 'deletion',
						old: oldLine++,
						text,
					});
					file.deletions += 1;
					break;

				case '+':
					hunk.lines.push({
						kind: 'addition',
						new: newLine++,
						text,
					});
					file.additions += 1;
					break;

				default:
					throw new Error('The diff contains an invalid hunk line.');
			}

			if (oldLine > oldEnd || newLine > newEnd) {
				throw new Error('A hunk does not match its declared line counts.');
			}
		}

		if (lines[index + 1] === '\\ No newline at end of file') {
			const previousLine = hunk.lines.at(-1);

			if (previousLine) {
				previousLine.noNewline = true;
			}

			index += 1;
		}

		file.hunks.push(hunk);
	}

	finish();

	if (files.length === 0) {
		throw new Error('No unified diff files were found.');
	}

	return files;
}

export function diffSideLines(hunk: DiffHunk, side: DiffSide): DiffLine[] {
	return hunk.lines.filter(line => line[side] !== undefined);
}

export function findAnchorHunk(file: DiffFile, location: DiffLocation): DiffHunk | undefined {
	if (
		file.path !== location.path ||
		!Number.isSafeInteger(location.start) ||
		!Number.isSafeInteger(location.end) ||
		location.start < 1 ||
		location.end < location.start ||
		location.end - location.start >= MAX_ANNOTATION_LINES
	) {
		return undefined;
	}

	return file.hunks.find(hunk => {
		const lines = diffSideLines(hunk, location.side);
		const first = lines[0]?.[location.side];
		const last = lines.at(-1)?.[location.side];

		return first !== undefined && last !== undefined && location.start >= first && location.end <= last;
	});
}

export function makeDiffAnchor(file: DiffFile, location: DiffLocation): DiffAnchor {
	const hunk = findAnchorHunk(file, location);

	if (!hunk) {
		throw new Error('Select a valid range on one side of one hunk.');
	}

	const lines = diffSideLines(hunk, location.side);
	const first = lines.findIndex(line => line[location.side] === location.start);
	const size = location.end - location.start + 1;
	const selected = lines.slice(first, first + size);

	if (first < 0 || selected.length !== size) {
		throw new Error('The selected range is not available.');
	}

	return {
		...location,
		lines: selected.map(line => line.text),
		before: lines[first - 1]?.text,
		after: lines[first + size]?.text,
	};
}

export function relocateDiffAnchor(anchor: DiffAnchor, files: readonly DiffFile[]): DiffAnchor | undefined {
	const candidates = files.filter(file => file.path === anchor.path || file.oldPath === anchor.path);

	if (candidates.length !== 1 || anchor.lines.length === 0) {
		return undefined;
	}

	const file = candidates[0];
	const matches: DiffAnchor[] = [];

	for (const hunk of file.hunks) {
		const lines = diffSideLines(hunk, anchor.side);

		for (let index = 0; index <= lines.length - anchor.lines.length; index += 1) {
			if (!anchor.lines.every((text, offset) => lines[index + offset].text === text)) {
				continue;
			}

			const start = lines[index][anchor.side];

			if (start === undefined) {
				continue;
			}

			const candidate = makeDiffAnchor(file, {
				path: file.path,
				side: anchor.side,
				start,
				end: start + anchor.lines.length - 1,
			});

			matches.push(candidate);
		}
	}

	if (matches.length === 1) {
		return matches[0];
	}

	const contextual = matches.filter(
		candidate =>
			(anchor.before === undefined || candidate.before === anchor.before) &&
			(anchor.after === undefined || candidate.after === anchor.after)
	);

	return contextual.length === 1 ? contextual[0] : undefined;
}

export function diffLocationLabel(location: DiffLocation): string {
	const range = location.start === location.end ? `L${location.start}` : `L${location.start}-${location.end}`;

	return `${location.path}:${range}${location.side === 'old' ? ' (old)' : ''}`;
}

export function hunkIsWhitespaceOnly(hunk: DiffHunk): boolean {
	const normalize = (side: DiffSide) =>
		diffSideLines(hunk, side)
			.map(line => line.text.replaceAll(/\s+/gu, ''))
			.join('\n');

	return normalize('old') === normalize('new');
}

export function serializeDiffHunk(file: DiffFile, hunk: DiffHunk): string {
	const oldPath = file.oldPath ? `a/${file.oldPath}` : '/dev/null';
	const newPath = file.newPath ? `b/${file.newPath}` : '/dev/null';

	return [
		`--- ${oldPath}`,
		`+++ ${newPath}`,
		hunk.header,
		...hunk.lines.flatMap(line => [
			`${line.kind === 'addition' ? '+' : line.kind === 'deletion' ? '-' : ' '}${line.text}`,
			...(line.noNewline ? ['\\ No newline at end of file'] : []),
		]),
		'',
	].join('\n');
}
