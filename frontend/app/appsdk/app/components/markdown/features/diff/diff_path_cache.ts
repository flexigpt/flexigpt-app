const DEV_NULL = '/dev/null';

export const DIFF_PATH_LIMITS = Object.freeze({
	maxCandidates: 1024,
	maxPathCharacters: 4096,
	maxSnapshotCharacters: 1_048_576,
});

const PATTERN_CHARACTERS = /[*?[\]{}|^$]/;

export interface DiffPathEvidenceSource {
	readonly path: string;
	readonly isDirectory: boolean;
}

export interface DiffPathFileLike {
	readonly id: string;
	readonly kind: string;
	readonly oldPath?: string;
	readonly newPath?: string;
}

export interface DiffPathCacheSnapshot {
	readonly filePaths: readonly string[];
	readonly directoryPaths: readonly string[];
	readonly scopeKey?: string;
	readonly populated?: boolean;
}

/**
 * A consumer-owned source of candidate evidence.
 *
 * The source belongs to the mounted document scope. Cached diff
 * controllers receive snapshots, never the source or its object graph.
 */
export interface DiffPathReviewSource {
	readonly scopeKey: string;
	readonly ownerID: string;
	prepare: (files: readonly DiffPathFileLike[]) => DiffPathCacheSnapshot;
	isCurrent: () => boolean;
	registerManualPath: (path: string) => void;
}

export interface InteractiveDiffTargetSuggestion {
	candidates: string[];
	groundedTargetPath?: string;
}

interface IndexedSnapshot {
	files: Map<string, string>;
	filesByBasename: Map<string, string[]>;
	directories: Map<string, string>;
}

interface ParsedPatchTargetPath {
	normalized: string;
	absolute: boolean;
	basename: string;
	directory: string;
}

export const EMPTY_DIFF_PATH_CACHE: DiffPathCacheSnapshot = Object.freeze({
	filePaths: Object.freeze([]) as readonly string[],
	directoryPaths: Object.freeze([]) as readonly string[],
	populated: false,
});

const snapshotIndexes = new WeakMap<DiffPathCacheSnapshot, IndexedSnapshot>();

function normalizeAbsolutePath(value: string | undefined | null): string {
	if (!value || value.length > DIFF_PATH_LIMITS.maxPathCharacters) {
		return '';
	}

	const raw = value.trim();

	if (!raw || raw === DEV_NULL || /[\u0000-\u001F\u007F]/.test(raw)) {
		return '';
	}

	const forward = raw.replaceAll('\\', '/');
	const unc = forward.startsWith('//');
	const normalized = unc ? `//${forward.slice(2).replaceAll(/\/+/g, '/')}` : forward.replaceAll(/\/+/g, '/');
	const drive = /^([A-Za-z]):\//.exec(normalized);

	if (drive) {
		const parts = normalized.slice(3).split('/').filter(Boolean);

		if (parts.some(part => part === '.' || part === '..')) {
			return '';
		}

		return `${drive[1].toUpperCase()}:/${parts.join('/')}`;
	}

	if (unc) {
		const parts = normalized.slice(2).split('/').filter(Boolean);

		if (parts.length < 2 || parts.some(part => part === '.' || part === '..')) {
			return '';
		}

		return `//${parts.join('/')}`;
	}

	if (!normalized.startsWith('/')) {
		return '';
	}

	const parts = normalized.slice(1).split('/').filter(Boolean);

	if (parts.some(part => part === '.' || part === '..')) {
		return '';
	}

	return parts.length > 0 ? `/${parts.join('/')}` : '/';
}

function isFilesystemRoot(path: string): boolean {
	return path === '/' || /^[A-Z]:\/$/.test(path) || /^\/\/[^/]+\/[^/]+$/.test(path);
}

export function normalizeDiffAbsolutePath(value: string | undefined | null): string {
	const path = normalizeAbsolutePath(value);
	return path && !isFilesystemRoot(path) ? path : '';
}

function isCaseInsensitivePath(path: string): boolean {
	return path.startsWith('//') || /^[A-Z]:\//.test(path);
}

export function diffPathIdentity(path: string): string {
	return isCaseInsensitivePath(path) ? path.toLowerCase() : path;
}

function dirname(path: string): string {
	if (!path || isFilesystemRoot(path)) {
		return '';
	}

	if (/^[A-Z]:\/[^/]+$/.test(path)) {
		return path.slice(0, 3);
	}

	const index = path.lastIndexOf('/');

	return index === 0 ? '/' : index > 0 ? normalizeAbsolutePath(path.slice(0, index)) : '';
}

function basename(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

export function normalizeDiffTargetPaths(values: readonly (string | undefined | null)[]): string[] {
	const result: string[] = [];
	const seen = new Set<string>();

	for (const value of values) {
		const path = normalizeDiffAbsolutePath(value);
		const key = diffPathIdentity(path);

		if (!path || seen.has(key)) {
			continue;
		}

		seen.add(key);
		result.push(path);
	}

	return result;
}

export function looksLikeDiffPathPattern(value: string): boolean {
	if (PATTERN_CHARACTERS.test(value)) {
		return true;
	}

	if (!value.startsWith('/')) {
		return false;
	}

	const lastSlash = value.lastIndexOf('/');

	if (lastSlash <= 0) {
		return false;
	}

	const pattern = value.slice(1, lastSlash);
	const flags = value.slice(lastSlash + 1);

	if (!/^[dgimsuvy]*$/.test(flags)) {
		return false;
	}

	return flags.length > 0 || /\\(?:[AbBdDsSwWZz]|[0-9])|\(\?:|\(\?=|\(\?!|\[[^\]]+\]|[+{}|^$]/.test(pattern);
}

export function normalizeManualDiffTargetPath(value: string): string {
	const literal = value.trim();

	return looksLikeDiffPathPattern(literal) ? '' : normalizeDiffAbsolutePath(literal);
}

/**
 * Build one bounded path-only snapshot.
 *
 * Evidence acquisition belongs to the consumer. No filesystem access
 * or patch applicability decisions occur here.
 */
export function createDiffPathSet() {
	const files = new Map<string, string>();
	const directories = new Map<string, string>();
	const filesByBasename = new Map<string, string[]>();
	const index: IndexedSnapshot = { files, directories, filesByBasename };
	let characters = 0;

	function hasRoom(path: string): boolean {
		return (
			files.size + directories.size < DIFF_PATH_LIMITS.maxCandidates &&
			characters + path.length <= DIFF_PATH_LIMITS.maxSnapshotCharacters
		);
	}

	function addDirectory(value: string): void {
		let path = normalizeAbsolutePath(value);

		while (path && !isFilesystemRoot(path)) {
			const key = diffPathIdentity(path);

			if (directories.has(key) || !hasRoom(path)) {
				break;
			}

			directories.set(key, path);
			characters += path.length;
			path = dirname(path);
		}
	}

	function addFile(value: string): void {
		const path = normalizeDiffAbsolutePath(value);

		if (!path) {
			return;
		}

		const key = diffPathIdentity(path);

		if (!files.has(key)) {
			if (!hasRoom(path)) {
				return;
			}

			files.set(key, path);
			characters += path.length;

			const basenameKey = basename(path).toLowerCase();
			const group = filesByBasename.get(basenameKey) ?? [];

			group.push(path);
			filesByBasename.set(basenameKey, group);
		}

		addDirectory(dirname(path));
	}

	function addSources(sources: readonly DiffPathEvidenceSource[]): void {
		for (const source of sources) {
			if (source.isDirectory) {
				addDirectory(source.path);
			} else {
				addFile(source.path);
			}
		}
	}

	function hasTerminalTargets(targets: readonly DiffPathFileLike[]): boolean {
		return (
			targets.length > 0 &&
			targets.every(
				file =>
					hasTerminalTarget(file, index) &&
					(file.kind !== 'rename' || hasTerminalTarget({ id: file.id, kind: 'add', newPath: file.newPath }, index))
			)
		);
	}

	function snapshot(scopeKey = ''): DiffPathCacheSnapshot {
		return Object.freeze({
			filePaths: Object.freeze([...files.values()]),
			directoryPaths: Object.freeze([...directories.values()]),
			populated: true,
			scopeKey,
		});
	}

	return {
		addFile,
		addDirectory,
		addSources,
		hasTerminalTargets,
		snapshot,
		index,
	};
}

export function sameDiffPathCacheSnapshot(
	left: DiffPathCacheSnapshot | undefined,
	right: DiffPathCacheSnapshot | undefined
): boolean {
	if (left === right) {
		return true;
	}

	const first = left ?? EMPTY_DIFF_PATH_CACHE;
	const second = right ?? EMPTY_DIFF_PATH_CACHE;

	return (
		first.scopeKey === second.scopeKey &&
		Boolean(first.populated) === Boolean(second.populated) &&
		first.filePaths.length === second.filePaths.length &&
		first.directoryPaths.length === second.directoryPaths.length &&
		first.filePaths.every((path, index) => path === second.filePaths[index]) &&
		first.directoryPaths.every((path, index) => path === second.directoryPaths[index])
	);
}

export function getDiffPathForFile(file: DiffPathFileLike): string {
	if (file.kind === 'add') {
		return file.newPath ?? '';
	}

	if (file.kind === 'delete' || file.kind === 'rename') {
		return file.oldPath ?? '';
	}

	return file.newPath ?? file.oldPath ?? '';
}

function normalizePatchPath(value: string): string {
	const absolute = normalizeAbsolutePath(value);

	if (absolute) {
		return isFilesystemRoot(absolute) ? '' : absolute;
	}

	if (!value || value.length > DIFF_PATH_LIMITS.maxPathCharacters || /[\u0000-\u001F\u007F]/.test(value)) {
		return '';
	}

	const normalized = value
		.trim()
		.replaceAll('\\', '/')
		.replaceAll(/\/+/g, '/')
		.replace(/^(?:\.\/)+/, '')
		.replace(/\/+$/, '');

	const parts = normalized.split('/');

	return parts.length > 0 && !parts.some(part => !part || part === '.' || part === '..') ? normalized : '';
}

function literalSuffixMatches(available: string, requested: string): boolean {
	const insensitive = isCaseInsensitivePath(available);
	const left = insensitive ? available.toLowerCase() : available;
	const right = insensitive ? requested.toLowerCase() : requested;

	return left === right || left.endsWith(`/${right}`);
}

function parsePatchTargetPath(value: string): ParsedPatchTargetPath | undefined {
	const normalized = normalizePatchPath(value);

	if (!normalized) {
		return undefined;
	}

	const absolute = Boolean(normalizeAbsolutePath(normalized));
	const slash = normalized.lastIndexOf('/');
	const basenameValue = slash >= 0 ? normalized.slice(slash + 1) : normalized;
	const directory = absolute ? dirname(normalized) : slash > 0 ? normalized.slice(0, slash) : '';

	if (!basenameValue) {
		return undefined;
	}

	return {
		normalized,
		absolute,
		basename: basenameValue,
		directory,
	};
}

function targetFromDirectory(directory: string, basenameValue: string): string {
	return normalizeDiffAbsolutePath(`${directory}/${basenameValue}`);
}

/**
 * Candidate priority:
 *
 * 1. Exact absolute known file.
 * 2. Exact absolute known parent directory.
 * 3. Literal relative file suffix.
 * 4. Literal relative parent-directory suffix.
 *
 * A nonempty phase stops lower-priority phases.
 */
function targetCandidatesForFile(file: DiffPathFileLike, index: IndexedSnapshot): string[] {
	const requested = parsePatchTargetPath(getDiffPathForFile(file));

	if (!requested) {
		return [];
	}

	if (requested.absolute) {
		const exactFile = index.files.get(diffPathIdentity(requested.normalized));

		if (exactFile) {
			return [exactFile];
		}

		if (requested.directory && !isFilesystemRoot(requested.directory)) {
			const exactDirectory = index.directories.get(diffPathIdentity(requested.directory));
			const target = exactDirectory ? targetFromDirectory(exactDirectory, requested.basename) : '';

			if (target) {
				return [target];
			}
		}

		return [];
	}

	const suffixFiles = (index.filesByBasename.get(requested.basename.toLowerCase()) ?? []).filter(candidate =>
		literalSuffixMatches(candidate, requested.normalized)
	);

	if (suffixFiles.length > 0) {
		return suffixFiles;
	}

	if (!requested.directory) {
		return [];
	}

	const targets = new Map<string, string>();

	for (const directory of index.directories.values()) {
		if (!literalSuffixMatches(directory, requested.directory)) {
			continue;
		}

		const target = targetFromDirectory(directory, requested.basename);

		if (target) {
			targets.set(diffPathIdentity(target), target);
		}
	}

	return [...targets.values()];
}

function hasTerminalTarget(file: DiffPathFileLike, index: IndexedSnapshot): boolean {
	const requested = parsePatchTargetPath(getDiffPathForFile(file));

	if (!requested?.absolute) {
		// Older evidence can contain another equal-priority relative match.
		return false;
	}

	return (
		index.files.has(diffPathIdentity(requested.normalized)) ||
		(Boolean(requested.directory) &&
			!isFilesystemRoot(requested.directory) &&
			index.directories.has(diffPathIdentity(requested.directory)))
	);
}

function getSnapshotIndex(snapshot: DiffPathCacheSnapshot): IndexedSnapshot {
	const cached = snapshotIndexes.get(snapshot);

	if (cached) {
		return cached;
	}

	const paths = createDiffPathSet();

	for (const path of snapshot.filePaths.slice(0, DIFF_PATH_LIMITS.maxCandidates)) {
		paths.addFile(path);
	}

	for (const path of snapshot.directoryPaths.slice(0, DIFF_PATH_LIMITS.maxCandidates)) {
		paths.addDirectory(path);
	}

	snapshotIndexes.set(snapshot, paths.index);

	return paths.index;
}

export function inferInteractiveDiffTargets(
	files: readonly DiffPathFileLike[],
	pathCache: DiffPathCacheSnapshot = EMPTY_DIFF_PATH_CACHE
): Map<string, InteractiveDiffTargetSuggestion> {
	const index = getSnapshotIndex(pathCache);
	const suggestions = new Map<string, InteractiveDiffTargetSuggestion>();

	for (const file of files) {
		const candidates = targetCandidatesForFile(file, index);

		suggestions.set(file.id, {
			candidates,
			groundedTargetPath: candidates.length === 1 ? candidates[0] : undefined,
		});
	}

	return suggestions;
}
