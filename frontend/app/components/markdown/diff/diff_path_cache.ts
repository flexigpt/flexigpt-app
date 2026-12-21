// oxlint-disable max-classes-per-file
import { isRecord } from '@/lib/obj_utils';

import type { Attachment } from '@/appsdk/contexts/attachment';
import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import { RoleEnum, Status } from '@/appsdk/models/inference';

const DEV_NULL = '/dev/null';
const MAX_CANDIDATES = 1024;
const MAX_PATH_CHARACTERS = 4096;
const MAX_TEXT_CHARACTERS = 128_000;
const MAX_STRUCTURED_CHARACTERS = 256_000;
const MAX_STRUCTURED_ITEMS = 4096;
const MAX_STRUCTURED_DEPTH = 8;
const MAX_CONVERSATION_CACHES = 8;

const ABSOLUTE_PATH_TOKEN_PATTERN = /(?:[A-Za-z]:[\\/][^\s"'`<>|]+|\\\\[^\s"'`<>|]+|\/[^\s"'`<>|]+)/g;
const PATH_KEY_PATTERN = /(?:path|file|dir|directory|root|workspace)/i;
const DIRECTORY_KEY_PATTERN = /(?:dir|directory|root|workspace)/i;
const EMBEDDED_PATH_PREFIX_PATTERN = /[A-Za-z0-9_%+.-]/;
const DIFF_PAYLOAD_PATTERN =
	/```(?:diff|patch|udiff)\b|^diff --git\s|^Index:\s+|^@@|^\*\*\*\s+(?:Begin Patch|(?:Add|Update|Delete)\s+File:)|^---[ \t].+\n\+\+\+[ \t]/im;

interface PathEvidenceSource {
	path: string;
	isDirectory: boolean;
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

interface TraversalBudget {
	items: number;
	characters: number;
	seen: WeakSet<object>;
}

interface CachedMessageEvidence {
	source: WeakRef<UIConversationMessage>;
	sources: PathEvidenceSource[];
}

interface OrderedEvidence {
	id: string;
	sources: PathEvidenceSource[];
}

interface IndexedPath {
	path: string;
	match: MatchableDiffPath;
}

interface IndexedSnapshot {
	filesByBasename: Map<string, IndexedPath[]>;
	directories: IndexedPath[];
}

export interface DiffPathCacheSnapshot {
	readonly filePaths: readonly string[];
	readonly directoryPaths: readonly string[];

	/**
	 * Runtime-cache namespace only. It is not path evidence.
	 * Snapshots from different conversations must not share controller state.
	 */
	readonly scopeKey?: string;
}

interface InteractiveDiffTargetSuggestion {
	targetPath: string;
	candidates: string[];
	groundedTargetPath?: string;
}

export const EMPTY_DIFF_PATH_CACHE: DiffPathCacheSnapshot = Object.freeze({
	filePaths: Object.freeze([]) as readonly string[],
	directoryPaths: Object.freeze([]) as readonly string[],
});

const EMPTY_EVIDENCE: PathEvidenceSource[] = [];
const snapshotIndexes = new WeakMap<DiffPathCacheSnapshot, IndexedSnapshot>();

function newTraversalBudget(): TraversalBudget {
	return {
		items: MAX_STRUCTURED_ITEMS,
		characters: MAX_STRUCTURED_CHARACTERS,
		seen: new WeakSet(),
	};
}

function normalizeDiffAbsolutePath(value: string | undefined | null): string {
	if (!value || value.length > MAX_PATH_CHARACTERS) {
		return '';
	}

	const raw = value.trim();
	if (!raw || raw === DEV_NULL || /[\u0000-\u001F\u007F]/.test(raw)) {
		return '';
	}

	const forward = raw.replaceAll('\\', '/');
	const isUNC = forward.startsWith('//');
	const normalized = isUNC ? `//${forward.slice(2).replaceAll(/\/+/g, '/')}` : forward.replaceAll(/\/+/g, '/');
	const drive = /^([A-Za-z]):\//.exec(normalized);

	if (drive) {
		const parts = normalized.slice(3).split('/').filter(Boolean);
		if (parts.some(part => part === '.' || part === '..')) {
			return '';
		}
		return `${drive[1].toUpperCase()}:/${parts.join('/')}`;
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

function isFilesystemRootPath(path: string): boolean {
	return path === '/' || /^[A-Z]:\/$/.test(path) || /^\/\/[^/]+\/[^/]+$/.test(path);
}

function isCaseInsensitivePath(path: string): boolean {
	return path.startsWith('//') || /^[A-Z]:\//.test(path);
}

function diffPathIdentity(path: string): string {
	return isCaseInsensitivePath(path) ? path.toLowerCase() : path;
}

function dirnameDiffAbsolutePath(path: string): string {
	if (!path || isFilesystemRootPath(path)) {
		return '';
	}
	if (/^[A-Z]:\/[^/]+$/.test(path)) {
		return path.slice(0, 3);
	}

	const index = path.lastIndexOf('/');
	if (index === 0) {
		return '/';
	}
	return index > 0 ? normalizeDiffAbsolutePath(path.slice(0, index)) : '';
}

export function normalizeDiffTargetPaths(values: readonly (string | undefined | null)[]): string[] {
	const paths: string[] = [];
	const seen = new Set<string>();

	for (const value of values) {
		const path = normalizeDiffAbsolutePath(value);
		const key = diffPathIdentity(path);
		if (!path || isFilesystemRootPath(path) || seen.has(key)) {
			continue;
		}
		seen.add(key);
		paths.push(path);
	}

	return paths;
}

class DiffPathCache {
	private readonly files = new Map<string, string>();
	private readonly directories = new Map<string, string>();
	private cachedSnapshot: DiffPathCacheSnapshot | undefined;

	public constructor(private readonly scopeKey?: string) {}

	public addFilePath(value: string | undefined | null): boolean {
		const path = normalizeDiffAbsolutePath(value);
		if (!path || isFilesystemRootPath(path)) {
			return false;
		}

		const fileChanged = this.addFile(path);
		const directoriesChanged = this.addContainingDirectories(path, false);
		return fileChanged || directoriesChanged;
	}

	public addDirectoryPath(value: string | undefined | null): boolean {
		const path = normalizeDiffAbsolutePath(value);
		return path && !isFilesystemRootPath(path) ? this.addContainingDirectories(path, true) : false;
	}

	public addSources(sources: readonly PathEvidenceSource[]): void {
		for (const source of sources) {
			if (source.isDirectory) {
				this.addDirectoryPath(source.path);
			} else {
				this.addFilePath(source.path);
			}
		}
	}

	public snapshot(): DiffPathCacheSnapshot {
		if (!this.cachedSnapshot) {
			this.cachedSnapshot = Object.freeze({
				filePaths: Object.freeze([...this.files.values()]),
				directoryPaths: Object.freeze([...this.directories.values()]),
				...(this.scopeKey !== undefined ? { scopeKey: this.scopeKey } : {}),
			});
		}
		return this.cachedSnapshot;
	}

	private addFile(path: string): boolean {
		const key = diffPathIdentity(path);
		if (this.files.has(key) || this.files.size >= MAX_CANDIDATES) {
			return false;
		}
		this.files.set(key, path);
		this.cachedSnapshot = undefined;
		return true;
	}

	private addDirectory(path: string): boolean {
		const key = diffPathIdentity(path);
		if (this.directories.has(key) || this.directories.size >= MAX_CANDIDATES) {
			return false;
		}
		this.directories.set(key, path);
		this.cachedSnapshot = undefined;
		return true;
	}

	private addContainingDirectories(path: string, includePath: boolean): boolean {
		let changed = false;
		let directory = includePath ? path : dirnameDiffAbsolutePath(path);

		// Preserve ancestor anchors. Stop once no additional directory can fit.
		while (directory && !isFilesystemRootPath(directory) && this.directories.size < MAX_CANDIDATES) {
			changed = this.addDirectory(directory) || changed;
			directory = dirnameDiffAbsolutePath(directory);
		}
		return changed;
	}
}

function cleanPathMention(value: string): string {
	return value.replace(/^[`"'<({[]+/, '').replace(/[`"'>)}\].,;:!?]+$/, '');
}

function looksLikeRegexLiteral(value: string): boolean {
	if (!value.startsWith('/')) {
		return false;
	}

	const finalSlash = value.lastIndexOf('/');
	if (finalSlash <= 0) {
		return false;
	}

	const pattern = value.slice(1, finalSlash);
	const flags = value.slice(finalSlash + 1);
	if (!/^[dgimsuvy]*$/.test(flags)) {
		return false;
	}

	return (
		flags.length > 0 ||
		/\\(?:[AbBdDsSwWZz]|[0-9])/.test(pattern) ||
		/\(\?:|\(\?=|\(\?!|\[\^/.test(pattern) ||
		/[()[\]{}*+?|^$]/.test(pattern)
	);
}

function appendEvidence(
	target: Map<string, PathEvidenceSource>,
	value: string | undefined | null,
	isDirectory = false
): void {
	if (!value || value.length > MAX_PATH_CHARACTERS || target.size >= MAX_CANDIDATES) {
		return;
	}

	const path = normalizeDiffAbsolutePath(value);
	if (!path || isFilesystemRootPath(path)) {
		return;
	}

	const directory = isDirectory || value.endsWith('/') || value.endsWith('\\');
	const key = `${directory ? 'directory' : 'file'}\u0000${diffPathIdentity(path)}`;
	if (!target.has(key)) {
		target.set(key, { path, isDirectory: directory });
	}
}

function appendTextMentions(
	text: string | undefined,
	target: Map<string, PathEvidenceSource>,
	limit = MAX_TEXT_CHARACTERS
): void {
	if (!text || limit <= 0 || target.size >= MAX_CANDIDATES) {
		return;
	}

	const bounded = text.slice(0, Math.min(limit, MAX_TEXT_CHARACTERS));
	for (const match of bounded.matchAll(ABSOLUTE_PATH_TOKEN_PATTERN)) {
		if (target.size >= MAX_CANDIDATES) {
			break;
		}

		const raw = match[0];
		const index = match.index ?? 0;
		const previous = index > 0 ? bounded[index - 1] : '';

		if (
			(bounded.length < text.length && index + raw.length === bounded.length) ||
			previous === ':' ||
			previous === '/' ||
			previous === '\\' ||
			(raw.startsWith('/') && EMBEDDED_PATH_PREFIX_PATTERN.test(previous))
		) {
			continue;
		}

		const path = cleanPathMention(raw);
		if (!looksLikeRegexLiteral(path)) {
			appendEvidence(target, path);
		}
	}
}

function visitStructuredArguments(
	value: unknown,
	target: Map<string, PathEvidenceSource>,
	budget: TraversalBudget,
	keyHint = '',
	depth = 0
): void {
	if (
		depth > MAX_STRUCTURED_DEPTH ||
		budget.items-- <= 0 ||
		target.size >= MAX_CANDIDATES ||
		value === null ||
		value === undefined
	) {
		return;
	}

	if (typeof value === 'string') {
		const limit = Math.min(MAX_TEXT_CHARACTERS, budget.characters);
		if (limit <= 0) {
			return;
		}

		const bounded = value.slice(0, limit);
		budget.characters -= bounded.length;

		// Preserve the existing exclusion of generated patch payload strings.
		if (DIFF_PAYLOAD_PATTERN.test(bounded)) {
			return;
		}

		if (PATH_KEY_PATTERN.test(keyHint)) {
			appendEvidence(target, value, DIRECTORY_KEY_PATTERN.test(keyHint));
		}
		appendTextMentions(value, target, limit);
		return;
	}

	if (typeof value !== 'object' || budget.seen.has(value)) {
		return;
	}
	budget.seen.add(value);

	if (Array.isArray(value)) {
		for (let index = 0; index < value.length && budget.items > 0 && target.size < MAX_CANDIDATES; index += 1) {
			visitStructuredArguments(value[index], target, budget, keyHint, depth + 1);
		}
		return;
	}

	if (!isRecord(value)) {
		return;
	}

	// oxlint-disable-next-line guard-for-in
	for (const key in value) {
		if (budget.items <= 0 || target.size >= MAX_CANDIDATES) {
			break;
		}
		if (Object.hasOwn(value, key)) {
			visitStructuredArguments(value[key], target, budget, key, depth + 1);
		}
	}
}

function appendToolArguments(value: unknown, target: Map<string, PathEvidenceSource>, budget: TraversalBudget): void {
	let parsed = value;

	if (typeof value === 'string') {
		if (value.length > MAX_TEXT_CHARACTERS || value.length > budget.characters) {
			const limit = Math.min(MAX_TEXT_CHARACTERS, budget.characters);
			if (limit > 0) {
				const bounded = value.slice(0, limit);
				budget.characters -= bounded.length;
				if (!DIFF_PAYLOAD_PATTERN.test(bounded)) {
					appendTextMentions(value, target, limit);
				}
			}
			return;
		}

		try {
			parsed = JSON.parse(value);
			budget.characters -= value.length;
		} catch {
			parsed = value;
		}
	}

	visitStructuredArguments(parsed, target, budget);
}

function appendAttachment(attachment: Attachment, target: Map<string, PathEvidenceSource>): void {
	if (attachment.fileRef) {
		appendEvidence(target, attachment.fileRef.origPath || attachment.fileRef.path, attachment.fileRef.isDir);
	}
	if (attachment.imageRef) {
		appendEvidence(target, attachment.imageRef.origPath || attachment.imageRef.path, attachment.imageRef.isDir);
	}

	const block = (attachment as { contentBlock?: { filePath?: unknown } }).contentBlock;
	if (typeof block?.filePath === 'string') {
		appendEvidence(target, block.filePath);
	}
}

function visitAttachmentReferences(
	value: unknown,
	target: Map<string, PathEvidenceSource>,
	budget: TraversalBudget,
	depth = 0
): void {
	if (
		depth > MAX_STRUCTURED_DEPTH ||
		budget.items-- <= 0 ||
		target.size >= MAX_CANDIDATES ||
		value === null ||
		typeof value !== 'object' ||
		budget.seen.has(value)
	) {
		return;
	}
	budget.seen.add(value);

	if (Array.isArray(value)) {
		for (let index = 0; index < value.length && budget.items > 0 && target.size < MAX_CANDIDATES; index += 1) {
			visitAttachmentReferences(value[index], target, budget, depth + 1);
		}
		return;
	}

	if (!isRecord(value)) {
		return;
	}

	if (Array.isArray(value.attachmentReferences)) {
		for (const reference of value.attachmentReferences) {
			if (budget.items-- <= 0 || target.size >= MAX_CANDIDATES) {
				break;
			}
			if (!isRecord(reference)) {
				continue;
			}

			const local = isRecord(reference.file) ? reference.file : isRecord(reference.image) ? reference.image : undefined;
			if (!local) {
				continue;
			}

			appendEvidence(
				target,
				typeof local.originalPath === 'string'
					? local.originalPath
					: typeof local.path === 'string'
						? local.path
						: undefined,
				local.isDirectory === true || local.isDir === true
			);
		}
	}

	// oxlint-disable-next-line guard-for-in
	for (const key in value) {
		if (budget.items <= 0 || target.size >= MAX_CANDIDATES) {
			break;
		}
		if (key !== 'attachmentReferences' && Object.hasOwn(value, key)) {
			visitAttachmentReferences(value[key], target, budget, depth + 1);
		}
	}
}

function messageInputs(message: UIConversationMessage): unknown {
	return (message as UIConversationMessage & { inputs?: unknown }).inputs;
}

function settledToolCalls(message: UIConversationMessage) {
	return message.status === Status.InProgress || !message.uiToolCalls?.length ? undefined : message.uiToolCalls;
}

function sameToolArguments(left: UIConversationMessage, right: UIConversationMessage): boolean {
	const first = settledToolCalls(left);
	const second = settledToolCalls(right);
	return (
		first === second ||
		Boolean(
			first &&
			second &&
			first.length === second.length &&
			first.every(
				(call, index) =>
					call.id === second[index].id &&
					call.callID === second[index].callID &&
					call.arguments === second[index].arguments
			)
		)
	);
}

function sameEvidenceInput(left: UIConversationMessage, right: UIConversationMessage): boolean {
	return (
		left.role === right.role &&
		sameToolArguments(left, right) &&
		(left.role !== RoleEnum.User ||
			(left.uiContent === right.uiContent &&
				left.attachments === right.attachments &&
				messageInputs(left) === messageInputs(right)))
	);
}

function sameSources(left: PathEvidenceSource[], right: PathEvidenceSource[]): boolean {
	return (
		left.length === right.length &&
		left.every((source, index) => source.path === right[index].path && source.isDirectory === right[index].isDirectory)
	);
}

function collectMessageEvidence(message: UIConversationMessage): PathEvidenceSource[] {
	const target = new Map<string, PathEvidenceSource>();

	if (message.role === RoleEnum.User) {
		const attachments = message.attachments ?? [];
		for (
			let index = 0;
			index < Math.min(attachments.length, MAX_STRUCTURED_ITEMS) && target.size < MAX_CANDIDATES;
			index += 1
		) {
			appendAttachment(attachments[index], target);
		}

		visitAttachmentReferences(messageInputs(message), target, newTraversalBudget());
		appendTextMentions(message.uiContent, target);
	}

	const budget = newTraversalBudget();
	for (const call of settledToolCalls(message) ?? []) {
		if (budget.items-- <= 0 || target.size >= MAX_CANDIDATES) {
			break;
		}
		appendToolArguments(call.arguments, target, budget);
	}

	// Deliberately do not inspect uiToolChoices, uiToolOutputs, Tool-role text,
	// result summaries, result errors, or attachment contents.
	return target.size > 0 ? [...target.values()] : EMPTY_EVIDENCE;
}

/**
 * A conversation owns the cumulative candidate set.
 *
 * Evidence is retained per source message so an edit/removal can replace that
 * contribution. Source references are weak; the cache does not keep message,
 * attachment-content, or tool-result object graphs alive.
 */
export class ConversationDiffPathCache {
	private readonly evidence = new Map<string, CachedMessageEvidence>();
	private ordered: OrderedEvidence[] = [];
	private currentSnapshot: DiffPathCacheSnapshot;

	public constructor(private readonly scopeKey?: string) {
		this.currentSnapshot = new DiffPathCache(scopeKey).snapshot();
	}

	public update(messages: readonly UIConversationMessage[]): DiffPathCacheSnapshot {
		const next: OrderedEvidence[] = [];
		const retained = new Set<string>();

		for (const message of messages) {
			if (message.role !== RoleEnum.User && !settledToolCalls(message)) {
				continue;
			}

			retained.add(message.id);
			const cached = this.evidence.get(message.id);
			const previousSource = cached?.source.deref();
			let sources: PathEvidenceSource[];

			if (cached && previousSource && sameEvidenceInput(previousSource, message)) {
				sources = cached.sources;
			} else {
				const collected = collectMessageEvidence(message);
				sources = cached && sameSources(cached.sources, collected) ? cached.sources : collected;
			}

			if (previousSource !== message || !cached || cached.sources !== sources) {
				this.evidence.set(message.id, {
					source: new WeakRef(message),
					sources,
				});
			}
			next.push({ id: message.id, sources });
		}

		for (const id of this.evidence.keys()) {
			if (!retained.has(id)) {
				this.evidence.delete(id);
			}
		}

		const unchanged =
			next.length === this.ordered.length &&
			next.every(
				(entry, index) => entry.id === this.ordered[index].id && entry.sources === this.ordered[index].sources
			);

		if (unchanged) {
			return this.currentSnapshot;
		}

		const cache = new DiffPathCache(this.scopeKey);
		for (const entry of next) {
			cache.addSources(entry.sources);
		}
		const snapshot = cache.snapshot();

		this.ordered = next;
		if (!sameDiffPathCacheSnapshot(this.currentSnapshot, snapshot)) {
			this.currentSnapshot = snapshot;
		}
		return this.currentSnapshot;
	}
}

interface ConversationCacheEntry {
	ownerID: string;
	cache: ConversationDiffPathCache;
}

const conversationCaches = new Map<string, ConversationCacheEntry>();

export function getConversationDiffPathCache(ownerID: string, conversationID: string): ConversationDiffPathCache {
	const key = JSON.stringify([ownerID, conversationID]);
	const existing = conversationCaches.get(key);

	if (existing) {
		conversationCaches.delete(key);
		conversationCaches.set(key, existing);
		return existing.cache;
	}

	const cache = new ConversationDiffPathCache(key);
	conversationCaches.set(key, { ownerID, cache });

	while (conversationCaches.size > MAX_CONVERSATION_CACHES) {
		const oldest = conversationCaches.keys().next().value;
		if (oldest === undefined) {
			break;
		}
		conversationCaches.delete(oldest);
	}

	return cache;
}

export function disposeConversationDiffPathCaches(ownerID: string): void {
	for (const [key, entry] of conversationCaches) {
		if (entry.ownerID === ownerID) {
			conversationCaches.delete(key);
		}
	}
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

function normalizeDiffPatchPath(value: string | undefined | null): string {
	if (!value || value.length > MAX_PATH_CHARACTERS) {
		return '';
	}

	const raw = value.trim();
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
		.replace(/\/+$/, '');
	const parts = normalized.split('/').filter(Boolean);
	return parts.length > 0 && !parts.some(part => part === '.' || part === '..') ? parts.join('/') : '';
}

function pathSegments(path: string, absolute: boolean): string[] {
	const drive = /^([A-Z]):\//.exec(path);
	if (drive) {
		return [`${drive[1]}:`, ...path.slice(3).split('/').filter(Boolean)];
	}

	if (path.startsWith('//')) {
		const parts = path.slice(2).split('/').filter(Boolean);
		return parts.length >= 2 ? [`//${parts[0]}/${parts[1]}`, ...parts.slice(2)] : [];
	}

	return (absolute ? path.slice(1) : path).split('/').filter(Boolean);
}

function parseDiffPathForMatching(value: string | undefined | null): MatchableDiffPath | undefined {
	const normalized = normalizeDiffPatchPath(value);
	if (!normalized) {
		return undefined;
	}

	const absolute = normalizeDiffAbsolutePath(normalized);
	const path = absolute || normalized;
	const segments = pathSegments(path, Boolean(absolute));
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
		basename: segments.at(-1) ?? '',
		directory,
		parentIsFilesystemRoot: Boolean(absolute && directory && isFilesystemRootPath(directory)),
	};
}

function pathsEqual(left: MatchableDiffPath, right: MatchableDiffPath): boolean {
	return left.caseInsensitive || right.caseInsensitive
		? left.normalized.toLowerCase() === right.normalized.toLowerCase()
		: left.normalized === right.normalized;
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

	const insensitive = available.caseInsensitive || requested.caseInsensitive;
	const offset = available.segments.length - requested.segments.length;
	return requested.segments.every((segment, index) => {
		const candidate = available.segments[offset + index] ?? '';
		return insensitive ? candidate.toLowerCase() === segment.toLowerCase() : candidate === segment;
	});
}

function getSnapshotIndex(snapshot: DiffPathCacheSnapshot): IndexedSnapshot {
	const existing = snapshotIndexes.get(snapshot);
	if (existing) {
		return existing;
	}

	// Normalize external snapshots once, preserving ancestor-directory behavior.
	const cache = new DiffPathCache();
	for (const path of snapshot.filePaths.slice(0, MAX_CANDIDATES)) {
		cache.addFilePath(path);
	}
	for (const path of snapshot.directoryPaths.slice(0, MAX_CANDIDATES)) {
		cache.addDirectoryPath(path);
	}
	const normalized = cache.snapshot();

	const filesByBasename = new Map<string, IndexedPath[]>();
	for (const path of normalized.filePaths) {
		const match = parseDiffPathForMatching(path);
		if (!match) {
			continue;
		}
		const key = match.basename.toLowerCase();
		const group = filesByBasename.get(key) ?? [];
		group.push({ path, match });
		filesByBasename.set(key, group);
	}

	const directories: IndexedPath[] = [];
	for (const path of normalized.directoryPaths) {
		const match = parseDiffPathForMatching(path);
		if (match) {
			directories.push({ path, match });
		}
	}

	const index = { filesByBasename, directories };
	snapshotIndexes.set(snapshot, index);
	return index;
}

export function inferInteractiveDiffTargets(
	files: readonly DiffPathFileLike[],
	pathCache: DiffPathCacheSnapshot | undefined = EMPTY_DIFF_PATH_CACHE
): Map<string, InteractiveDiffTargetSuggestion> {
	const index = getSnapshotIndex(pathCache ?? EMPTY_DIFF_PATH_CACHE);
	const suggestions = new Map<string, InteractiveDiffTargetSuggestion>();

	for (const file of files) {
		const requested = parseDiffPathForMatching(getDiffPathForFile(file));
		const matches = new Map<string, string>();

		if (requested?.basename) {
			for (const candidate of index.filesByBasename.get(requested.basename.toLowerCase()) ?? []) {
				if (pathSuffixMatches(candidate.match, requested, true)) {
					matches.set(diffPathIdentity(candidate.path), candidate.path);
				}
			}

			if (file.kind === 'add' && matches.size === 0 && requested.directory) {
				const requestedDirectory = parseDiffPathForMatching(requested.directory);
				if (
					requestedDirectory &&
					!(requestedDirectory.absolute && isFilesystemRootPath(requestedDirectory.normalized))
				) {
					for (const directory of index.directories) {
						if (!pathSuffixMatches(directory.match, requestedDirectory, false)) {
							continue;
						}

						const target = normalizeDiffTargetPaths([`${directory.path}/${requested.basename}`])[0];
						if (target) {
							matches.set(diffPathIdentity(target), target);
						}
					}
				}
			}
		}

		const candidates = [...matches.values()];
		const groundedTargetPath = candidates.length === 1 ? candidates[0] : undefined;
		suggestions.set(file.id, {
			targetPath: groundedTargetPath ?? '',
			candidates,
			...(groundedTargetPath ? { groundedTargetPath } : {}),
		});
	}

	return suggestions;
}
