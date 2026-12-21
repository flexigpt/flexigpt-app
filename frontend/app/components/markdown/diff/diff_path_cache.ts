import { isRecord } from '@/lib/obj_utils';

import type { Attachment } from '@/appsdk/contexts/attachment';
import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type { UIToolOutput } from '@/appsdk/tools/ui_tool';
import { RoleEnum } from '@/appsdk/models/inference';
import { UIToolOutputKind } from '@/appsdk/tools/ui_tool';

const DEV_NULL = '/dev/null';
const MAX_DIFF_PATH_CACHE_ENTRIES = 1024;
const MAX_STRUCTURED_PATH_DEPTH = 8;
const MAX_STRUCTURED_PATH_ITEMS = 4096;
const MAX_PATH_EVIDENCE_TEXT_CHARS = 128_000;

const ABSOLUTE_PATH_TOKEN_PATTERN = /(?:[A-Za-z]:[\\/][^\s"'`<>|]+|\\\\[^\s"'`<>|]+|\/[^\s"'`<>|]+)/g;
const PATH_LIKE_KEY_PATTERN = /(?:path|file|dir|directory|root|workspace)/i;
const EMBEDDED_POSIX_PATH_PREFIX_PATTERN = /[A-Za-z0-9_%+.-]/;

const DIFF_PAYLOAD_PATTERN =
	/```(?:diff|patch|udiff)\b|^diff --git\s|^Index:\s+|^@@|^\*\*\*\s+(?:Begin Patch|(?:Add|Update|Delete)\s+File:)\s*$|^---\s+.+\n\+\+\+\s+/im;

interface PathEvidenceSource {
	path: string;
	isDirectory?: boolean;
}

interface CachedMessagePathSources {
	role: UIConversationMessage['role'];
	uiContent: UIConversationMessage['uiContent'];
	attachments: UIConversationMessage['attachments'];
	uiToolCalls: UIConversationMessage['uiToolCalls'];
	uiToolOutputs: UIConversationMessage['uiToolOutputs'];
	inputs: unknown;
	sources: PathEvidenceSource[];
}

interface DiffPathFileLike {
	readonly id: string;
	readonly kind: string;
	readonly oldPath?: string;
	readonly newPath?: string;
}

interface MatchableDiffPath {
	normalized: string;
	absolute: boolean;
	segments: string[];
	caseInsensitive: boolean;
	basename: string;
	directory: string;
	parentIsFilesystemRoot: boolean;
}

const MESSAGE_PATH_SOURCE_CACHE = new WeakMap<UIConversationMessage, CachedMessagePathSources>();

export interface DiffPathCacheSnapshot {
	/**
	 * Absolute paths that identify existing files supplied by conversation
	 * evidence. They can be used as modify, delete, or rename targets.
	 */
	readonly filePaths: readonly string[];

	/**
	 * Explicit directory attachments plus non-root directories observed in
	 * supplied file paths. These are used only for grounded added-file paths.
	 */
	readonly directoryPaths: readonly string[];
}

interface InteractiveDiffTargetSuggestion {
	/**
	 * A target is automatic only when exactly one grounded path exists.
	 * An empty value means the user must select an explicit absolute target or
	 * run backend review without a frontend-resolved target.
	 */
	targetPath: string;
	candidates: string[];
	groundedTargetPath?: string;
}

export const EMPTY_DIFF_PATH_CACHE: DiffPathCacheSnapshot = Object.freeze({
	filePaths: Object.freeze([]) as readonly string[],
	directoryPaths: Object.freeze([]) as readonly string[],
});

/**
 * Diff path behavior:
 *
 * - The cache contains only absolute local paths from prior conversation
 *   evidence. It never learns paths from assistant markdown or diff text.
 * - Existing-file changes resolve only to an observed file whose complete
 *   path segments end with the diff path.
 * - A filesystem root is never a directory anchor. A root-based path such as
 *   `/file.ts` must match a complete observed file path.
 * - New-file targets are the one permitted construction: an observed,
 *   non-root directory plus the new filename, after the diff directory
 *   suffix-matches that observed directory.
 * - No fallback target is manufactured from diff text alone.
 */
class DiffPathCache {
	private readonly files = new Map<string, string>();
	private readonly directories = new Map<string, string>();
	private cachedSnapshot: DiffPathCacheSnapshot | undefined = EMPTY_DIFF_PATH_CACHE;

	public addFilePath(value: string | undefined | null): boolean {
		const path = normalizeDiffAbsolutePath(value);

		if (!path || isFilesystemRootPath(path)) {
			return false;
		}

		const changed = this.addFile(path);
		const directoryChanged = this.addContainingDirectories(path, false);

		return changed || directoryChanged;
	}

	public addDirectoryPath(value: string | undefined | null): boolean {
		const path = normalizeDiffAbsolutePath(value);

		if (!path || isFilesystemRootPath(path)) {
			return false;
		}

		return this.addContainingDirectories(path, true);
	}

	public addPathSource(source: PathEvidenceSource): boolean {
		const cleaned = cleanPathToken(source.path);

		if (!cleaned || looksLikeRegexLiteral(cleaned)) {
			return false;
		}

		const isDirectory = source.isDirectory === true || cleaned.endsWith('/') || cleaned.endsWith('\\');

		return isDirectory ? this.addDirectoryPath(cleaned) : this.addFilePath(cleaned);
	}

	public addMessage(message: UIConversationMessage): boolean {
		let changed = false;

		for (const source of getMessagePathSources(message)) {
			changed = this.addPathSource(source) || changed;
		}

		return changed;
	}

	public snapshot(): DiffPathCacheSnapshot {
		if (this.cachedSnapshot) {
			return this.cachedSnapshot;
		}

		this.cachedSnapshot = Object.freeze({
			filePaths: Object.freeze([...this.files.values()]) as readonly string[],
			directoryPaths: Object.freeze([...this.directories.values()]) as readonly string[],
		});

		return this.cachedSnapshot;
	}

	private addFile(path: string): boolean {
		const key = diffPathIdentity(path);

		if (!key || this.files.has(key) || this.files.size >= MAX_DIFF_PATH_CACHE_ENTRIES) {
			return false;
		}

		this.files.set(key, path);
		this.cachedSnapshot = undefined;
		return true;
	}

	private addDirectory(path: string): boolean {
		const key = diffPathIdentity(path);

		if (!key || this.directories.has(key) || this.directories.size >= MAX_DIFF_PATH_CACHE_ENTRIES) {
			return false;
		}

		this.directories.set(key, path);
		this.cachedSnapshot = undefined;
		return true;
	}

	private addContainingDirectories(path: string, includePath: boolean): boolean {
		let changed = false;
		let directory = includePath ? path : dirnameDiffAbsolutePath(path);

		while (directory && !isFilesystemRootPath(directory)) {
			changed = this.addDirectory(directory) || changed;
			directory = dirnameDiffAbsolutePath(directory);
		}

		return changed;
	}
}

/**
 * Builds the path snapshot available before each rendered message. A user
 * message adds its evidence after its own snapshot, so its attachments are
 * available to the next assistant response but cannot be confused with a
 * diff in that same message.
 *
 * When `snapshotMessageIDs` is supplied, predecessor evidence is still
 * scanned, but snapshots are retained only for requested diff messages.
 */
export function buildDiffPathCacheSnapshotsByMessageID(
	messages: readonly UIConversationMessage[],
	snapshotMessageIDs?: ReadonlySet<string>
): Map<string, DiffPathCacheSnapshot> {
	const cache = new DiffPathCache();
	const snapshots = new Map<string, DiffPathCacheSnapshot>();

	for (const message of messages) {
		if (snapshotMessageIDs === undefined || snapshotMessageIDs.has(message.id)) {
			snapshots.set(message.id, cache.snapshot());
		}
		cache.addMessage(message);
	}

	return snapshots;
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

	return sameStrings(first.filePaths, second.filePaths) && sameStrings(first.directoryPaths, second.directoryPaths);
}

/**
 * Normalizes an absolute local path without resolving it against the local
 * filesystem. Relative paths, traversal segments, controls, and `/dev/null`
 * are rejected.
 */
function normalizeDiffAbsolutePath(value: string | undefined | null): string {
	const raw = value?.trim() ?? '';

	if (!raw || raw === DEV_NULL || /[\u0000-\u001F\u007F]/.test(raw)) {
		return '';
	}

	const withForwardSlashes = raw.replaceAll('\\', '/');
	const isUNC = withForwardSlashes.startsWith('//');
	const normalized = isUNC
		? `//${withForwardSlashes.slice(2).replaceAll(/\/+/g, '/')}`
		: withForwardSlashes.replaceAll(/\/+/g, '/');

	const drive = /^([A-Za-z]):\//.exec(normalized);

	if (drive?.[1]) {
		const parts = normalized.slice(3).split('/').filter(Boolean);

		if (parts.some(part => part === '.' || part === '..')) {
			return '';
		}

		const prefix = `${drive[1].toUpperCase()}:/`;
		return parts.length > 0 ? `${prefix}${parts.join('/')}` : prefix;
	}

	if (isUNC) {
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

function normalizeDiffAbsolutePaths(values: readonly (string | undefined | null)[]): string[] {
	const paths: string[] = [];
	const seen = new Set<string>();

	for (const value of values) {
		const path = normalizeDiffAbsolutePath(value);
		const key = diffPathIdentity(path);

		if (!path || seen.has(key)) {
			continue;
		}

		seen.add(key);
		paths.push(path);
	}

	return paths;
}

/**
 * Targets must name a file. Filesystem roots are not valid patch targets.
 */
export function normalizeDiffTargetPaths(values: readonly (string | undefined | null)[]): string[] {
	return normalizeDiffAbsolutePaths(values).filter(path => !isFilesystemRootPath(path));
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

export function inferInteractiveDiffTargets(
	files: readonly DiffPathFileLike[],
	pathCache: DiffPathCacheSnapshot | undefined = EMPTY_DIFF_PATH_CACHE
): Map<string, InteractiveDiffTargetSuggestion> {
	const cache = normalizeCacheSnapshot(pathCache);
	const suggestions = new Map<string, InteractiveDiffTargetSuggestion>();

	for (const file of files) {
		const requested = parseDiffPathForMatching(getDiffPathForFile(file));
		const candidatePaths = new Map<string, string>();

		if (requested?.basename) {
			for (const candidate of cache.filePaths) {
				const available = parseDiffPathForMatching(candidate);

				if (available && pathSuffixMatches(available, requested, true)) {
					addCandidate(candidatePaths, candidate);
				}
			}
		}

		/*
		 * Existing changes never manufacture a target. For additions, the
		 * filename can be joined to an observed non-root directory only after
		 * the diff directory itself has a complete segment suffix match.
		 */
		if (file.kind === 'add' && candidatePaths.size === 0 && requested?.basename && requested.directory) {
			const requestedDirectory = parseDiffPathForMatching(requested.directory);
			const directoryIsRoot = requestedDirectory?.absolute && isFilesystemRootPath(requestedDirectory.normalized);

			if (requestedDirectory && !directoryIsRoot) {
				for (const directoryPath of cache.directoryPaths) {
					const availableDirectory = parseDiffPathForMatching(directoryPath);

					if (!availableDirectory || !pathSuffixMatches(availableDirectory, requestedDirectory, false)) {
						continue;
					}

					const target = joinObservedDirectoryAndFile(directoryPath, requested.basename);
					if (target) {
						addCandidate(candidatePaths, target);
					}
				}
			}
		}

		const candidates = [...candidatePaths.values()].slice(0, MAX_DIFF_PATH_CACHE_ENTRIES);
		const groundedTargetPath = candidates.length === 1 ? candidates[0] : undefined;

		suggestions.set(file.id, {
			targetPath: groundedTargetPath ?? '',
			candidates,
			...(groundedTargetPath ? { groundedTargetPath } : {}),
		});
	}

	return suggestions;
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
	return left.length === right.length && left.every((value, index) => value === right[index]);
}

function cleanPathToken(value: string): string {
	return value
		.trim()
		.replace(/^[`"'<({[]+/, '')
		.replaceAll(/[`"'>)}\].,;:!?]+$/g, '');
}

function looksLikeRegexLiteral(value: string): boolean {
	const raw = value.trim();

	if (!raw.startsWith('/') || raw.length < 2) {
		return false;
	}

	const finalSlash = raw.lastIndexOf('/');
	if (finalSlash <= 0) {
		return false;
	}

	const pattern = raw.slice(1, finalSlash);
	const flags = raw.slice(finalSlash + 1);

	if (!/^[dgimsuvy]*$/.test(flags)) {
		return false;
	}

	if (flags.length > 0) {
		return true;
	}

	return (
		/\\(?:[AbBdDsSwWZz]|[0-9])/.test(pattern) ||
		/\(\?:|\(\?=|\(\?!|\[\^/.test(pattern) ||
		/[()[\]{}*+?|^$]/.test(pattern)
	);
}

function containsDiffPayload(value: string): boolean {
	return DIFF_PAYLOAD_PATTERN.test(value);
}

function isAbsolutePathToken(value: string): boolean {
	return Boolean(normalizeDiffAbsolutePath(value));
}

function appendPathEvidence(target: PathEvidenceSource[], source: PathEvidenceSource): void {
	if (target.length >= MAX_DIFF_PATH_CACHE_ENTRIES || !source.path) {
		return;
	}

	target.push(source);
}

function appendPathEvidenceList(target: PathEvidenceSource[], sources: readonly PathEvidenceSource[]): void {
	for (const source of sources) {
		appendPathEvidence(target, source);
	}
}

function extractAbsolutePathMentions(text: string | undefined): string[] {
	if (!text || text.length > MAX_PATH_EVIDENCE_TEXT_CHARS || containsDiffPayload(text)) {
		return [];
	}

	const paths: string[] = [];

	for (const match of text.matchAll(ABSOLUTE_PATH_TOKEN_PATTERN)) {
		const raw = match[0] ?? '';
		const index = match.index ?? 0;
		const previous = index > 0 ? text[index - 1] : '';

		if (
			previous === ':' ||
			previous === '/' ||
			previous === '\\' ||
			(raw.startsWith('/') && EMBEDDED_POSIX_PATH_PREFIX_PATTERN.test(previous))
		) {
			continue;
		}

		const cleaned = cleanPathToken(raw);
		if (cleaned && isAbsolutePathToken(cleaned) && !looksLikeRegexLiteral(cleaned)) {
			paths.push(cleaned);
		}
	}

	return paths;
}

function appendStructuredPathSources(value: unknown, target: PathEvidenceSource[], keyHint = '', depth = 0): void {
	if (depth > MAX_STRUCTURED_PATH_DEPTH || target.length >= MAX_DIFF_PATH_CACHE_ENTRIES || value === null) {
		return;
	}

	if (typeof value === 'string') {
		if (containsDiffPayload(value)) {
			return;
		}

		const cleaned = cleanPathToken(value);
		if (PATH_LIKE_KEY_PATTERN.test(keyHint) && isAbsolutePathToken(cleaned) && !looksLikeRegexLiteral(cleaned)) {
			appendPathEvidence(target, {
				path: cleaned,
				isDirectory: cleaned.endsWith('/') || cleaned.endsWith('\\'),
			});
		}

		for (const path of extractAbsolutePathMentions(value)) {
			appendPathEvidence(target, {
				path,
				isDirectory: path.endsWith('/') || path.endsWith('\\'),
			});
		}
		return;
	}

	if (Array.isArray(value)) {
		for (const item of value.slice(0, MAX_STRUCTURED_PATH_ITEMS)) {
			appendStructuredPathSources(item, target, keyHint, depth + 1);
		}
		return;
	}

	if (!isRecord(value)) {
		return;
	}

	for (const [key, item] of Object.entries(value).slice(0, MAX_STRUCTURED_PATH_ITEMS)) {
		appendStructuredPathSources(item, target, key, depth + 1);
	}
}

function pathSourcesFromStructuredValue(value: unknown): PathEvidenceSource[] {
	if (value === undefined || value === null) {
		return [];
	}

	let parsed = value;

	if (typeof value === 'string') {
		const trimmed = value.trim();

		if (!trimmed) {
			return [];
		}

		try {
			parsed = JSON.parse(trimmed);
		} catch {
			parsed = value;
		}
	}

	const sources: PathEvidenceSource[] = [];
	appendStructuredPathSources(parsed, sources);
	return sources;
}

function attachmentPathSources(attachment: Attachment): PathEvidenceSource[] {
	const sources: PathEvidenceSource[] = [];

	if (attachment.fileRef) {
		const path = attachment.fileRef.origPath || attachment.fileRef.path;
		if (path) {
			appendPathEvidence(sources, { path, isDirectory: attachment.fileRef.isDir });
		}
	}

	if (attachment.imageRef) {
		const path = attachment.imageRef.origPath || attachment.imageRef.path;
		if (path) {
			appendPathEvidence(sources, { path, isDirectory: attachment.imageRef.isDir });
		}
	}

	const contentBlock = (attachment as { contentBlock?: { filePath?: unknown } }).contentBlock;
	if (typeof contentBlock?.filePath === 'string') {
		appendPathEvidence(sources, { path: contentBlock.filePath });
	}

	return sources;
}

function appendAttachmentReferenceSource(reference: unknown, target: PathEvidenceSource[]): void {
	if (!isRecord(reference)) {
		return;
	}

	const local =
		(isRecord(reference.file) ? reference.file : undefined) ??
		(isRecord(reference.image) ? reference.image : undefined);

	if (!local) {
		return;
	}

	const path =
		typeof local.originalPath === 'string' ? local.originalPath : typeof local.path === 'string' ? local.path : '';

	if (!path) {
		return;
	}

	appendPathEvidence(target, {
		path,
		isDirectory: local.isDirectory === true || local.isDir === true,
	});
}

function appendAttachmentReferencePathSources(
	value: unknown,
	target: PathEvidenceSource[],
	depth = 0,
	seen = new Set<object>()
): void {
	if (depth > MAX_STRUCTURED_PATH_DEPTH || target.length >= MAX_DIFF_PATH_CACHE_ENTRIES || value === null) {
		return;
	}

	if (Array.isArray(value)) {
		for (const item of value.slice(0, MAX_STRUCTURED_PATH_ITEMS)) {
			appendAttachmentReferencePathSources(item, target, depth + 1, seen);
		}
		return;
	}

	if (!isRecord(value) || seen.has(value)) {
		return;
	}

	seen.add(value);

	if (Array.isArray(value.attachmentReferences)) {
		for (const reference of value.attachmentReferences.slice(0, MAX_STRUCTURED_PATH_ITEMS)) {
			appendAttachmentReferenceSource(reference, target);
		}
	}

	for (const child of Object.values(value).slice(0, MAX_STRUCTURED_PATH_ITEMS)) {
		if (typeof child === 'object' && child !== null) {
			appendAttachmentReferencePathSources(child, target, depth + 1, seen);
		}
	}
}

function toolOutputPathSources(output: UIToolOutput): PathEvidenceSource[] {
	const sources = pathSourcesFromStructuredValue(output.arguments);

	appendPathEvidenceList(sources, pathSourcesFromStructuredValue(output.summary));
	appendPathEvidenceList(sources, pathSourcesFromStructuredValue(output.errorMessage));

	for (const item of output.toolOutputs ?? []) {
		switch (item.kind) {
			case UIToolOutputKind.Text:
				appendPathEvidenceList(sources, pathSourcesFromStructuredValue(item.textItem?.text));
				break;

			case UIToolOutputKind.File:
				if (item.fileItem?.fileName) {
					appendPathEvidence(sources, { path: item.fileItem.fileName });
				}
				break;

			case UIToolOutputKind.Image:
				if (item.imageItem?.imageName) {
					appendPathEvidence(sources, { path: item.imageItem.imageName });
				}
				break;

			default:
				break;
		}
	}

	return sources;
}

function getMessagePathSources(message: UIConversationMessage): PathEvidenceSource[] {
	const cached = MESSAGE_PATH_SOURCE_CACHE.get(message);
	const inputs = (message as UIConversationMessage & { inputs?: unknown }).inputs;

	if (
		cached &&
		cached.role === message.role &&
		cached.uiContent === message.uiContent &&
		cached.attachments === message.attachments &&
		cached.uiToolCalls === message.uiToolCalls &&
		cached.uiToolOutputs === message.uiToolOutputs &&
		cached.inputs === inputs
	) {
		return cached.sources;
	}

	const sources: PathEvidenceSource[] = [];

	for (const attachment of message.attachments ?? []) {
		appendPathEvidenceList(sources, attachmentPathSources(attachment));
	}

	appendAttachmentReferencePathSources(inputs, sources);

	/*
	 * User text and rendered tool-result text are explicit conversation
	 * evidence. Assistant prose is deliberately excluded so an LLM-generated
	 * path, especially one in a diff, cannot seed a later patch target.
	 */
	if (message.role === RoleEnum.User || message.role === RoleEnum.Tool) {
		for (const path of extractAbsolutePathMentions(message.uiContent)) {
			appendPathEvidence(sources, {
				path,
				isDirectory: path.endsWith('/') || path.endsWith('\\'),
			});
		}
	}

	for (const call of message.uiToolCalls ?? []) {
		appendPathEvidenceList(sources, pathSourcesFromStructuredValue(call.arguments));
	}

	for (const output of message.uiToolOutputs ?? []) {
		appendPathEvidenceList(sources, toolOutputPathSources(output));
	}

	MESSAGE_PATH_SOURCE_CACHE.set(message, {
		role: message.role,
		uiContent: message.uiContent,
		attachments: message.attachments,
		uiToolCalls: message.uiToolCalls,
		uiToolOutputs: message.uiToolOutputs,
		inputs,
		sources,
	});

	return sources;
}

function normalizeCacheSnapshot(source: DiffPathCacheSnapshot): DiffPathCacheSnapshot {
	const cache = new DiffPathCache();

	for (const path of source.filePaths) {
		cache.addFilePath(path);
	}
	for (const path of source.directoryPaths) {
		cache.addDirectoryPath(path);
	}

	return cache.snapshot();
}

function normalizeDiffPatchPath(value: string | undefined | null): string {
	const raw = value?.trim() ?? '';

	if (!raw || raw === DEV_NULL || /[\u0000-\u001F\u007F]/.test(raw)) {
		return '';
	}

	const absolute = normalizeDiffAbsolutePath(raw);
	if (absolute) {
		return absolute;
	}

	const normalized = raw
		.replaceAll('\\', '/')
		.replaceAll(/\/+/g, '/')
		.replace(/^(?:\.\/)+/, '')
		.replaceAll(/\/+$/g, '');
	const parts = normalized.split('/').filter(Boolean);

	if (parts.length === 0 || parts.some(part => part === '.' || part === '..')) {
		return '';
	}

	return parts.join('/');
}

function parseDiffPathForMatching(value: string | undefined | null): MatchableDiffPath | undefined {
	const normalized = normalizeDiffPatchPath(value);

	if (!normalized) {
		return undefined;
	}

	const absolute = normalizeDiffAbsolutePath(normalized);
	const path = absolute || normalized;
	const segments = pathSegments(path, Boolean(absolute));
	const basename = segments.at(-1) ?? '';
	const directory = absolute
		? dirnameDiffAbsolutePath(path)
		: path.includes('/')
			? path.slice(0, path.lastIndexOf('/'))
			: '';

	return {
		normalized: path,
		absolute: Boolean(absolute),
		segments,
		caseInsensitive: isCaseInsensitivePath(path),
		basename,
		directory,
		parentIsFilesystemRoot: Boolean(absolute && directory && isFilesystemRootPath(directory)),
	};
}

function pathSegments(path: string, absolute: boolean): string[] {
	const drive = /^([A-Z]):\//.exec(path);

	if (drive?.[1]) {
		return [`${drive[1]}:`, ...path.slice(3).split('/').filter(Boolean)];
	}

	if (path.startsWith('//')) {
		const parts = path.slice(2).split('/').filter(Boolean);

		return parts.length >= 2 ? [`//${parts[0]}/${parts[1]}`, ...parts.slice(2)] : [];
	}

	return (absolute ? path.slice(1) : path).split('/').filter(Boolean);
}

function pathSuffixMatches(
	available: MatchableDiffPath,
	requested: MatchableDiffPath,
	requireExactForRootParent: boolean
): boolean {
	if (requested.segments.length === 0) {
		return false;
	}

	if (requireExactForRootParent && requested.absolute && requested.parentIsFilesystemRoot) {
		return pathsEqual(available, requested);
	}

	if (available.segments.length < requested.segments.length) {
		return false;
	}

	const caseInsensitive = available.caseInsensitive || requested.caseInsensitive;
	const offset = available.segments.length - requested.segments.length;

	return requested.segments.every((segment, index) => {
		const candidate = available.segments[offset + index] ?? '';
		return caseInsensitive ? candidate.toLocaleLowerCase() === segment.toLocaleLowerCase() : candidate === segment;
	});
}

function pathsEqual(left: MatchableDiffPath, right: MatchableDiffPath): boolean {
	return left.caseInsensitive || right.caseInsensitive
		? left.normalized.toLocaleLowerCase() === right.normalized.toLocaleLowerCase()
		: left.normalized === right.normalized;
}

function addCandidate(target: Map<string, string>, path: string): void {
	const normalized = normalizeDiffTargetPaths([path])[0];
	const identity = diffPathIdentity(normalized);

	if (normalized && identity && !target.has(identity)) {
		target.set(identity, normalized);
	}
}

function joinObservedDirectoryAndFile(directory: string, fileName: string): string {
	const normalizedDirectory = normalizeDiffAbsolutePath(directory);

	if (!normalizedDirectory || isFilesystemRootPath(normalizedDirectory) || !fileName || fileName.includes('/')) {
		return '';
	}

	return (
		normalizeDiffTargetPaths([
			normalizedDirectory.endsWith('/') ? `${normalizedDirectory}${fileName}` : `${normalizedDirectory}/${fileName}`,
		])[0] ?? ''
	);
}

function dirnameDiffAbsolutePath(path: string): string {
	if (!path || isFilesystemRootPath(path)) {
		return '';
	}

	if (/^[A-Z]:\/[^/]+$/.test(path)) {
		return path.slice(0, 3);
	}

	const index = path.lastIndexOf('/');

	if (index < 0) {
		return '';
	}
	if (index === 0) {
		return '/';
	}

	return normalizeDiffAbsolutePath(path.slice(0, index));
}

function isFilesystemRootPath(path: string): boolean {
	return path === '/' || /^[A-Z]:\/$/.test(path) || /^\/\/[^/]+\/[^/]+$/.test(path);
}

function isCaseInsensitivePath(path: string): boolean {
	return path.startsWith('//') || /^[A-Z]:\//.test(path);
}

function diffPathIdentity(path: string): string {
	if (!path) {
		return '';
	}

	return isCaseInsensitivePath(path) ? path.toLocaleLowerCase() : path;
}
