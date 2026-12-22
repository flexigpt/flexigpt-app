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
const MAX_CONVERSATION_CACHES = 16;

// These limits apply to retained contributions, staged send metadata, and
// manual evidence together. No message or attachment payload is retained.
const MAX_RETAINED_PATH_CHARACTERS = 1_048_576;
const MAX_RETAINED_PATH_REFERENCES = 8192;

const PATH_MENTION_PATTERN = /`([^`\r\n]+)`|"([^"\r\n]+)"|'([^'\r\n]+)'|(?:[A-Za-z]:[\\/]|\\\\|\/)[^\s"'`<>|]+/g;
const PATH_KEY_PATTERN =
	/^(?:path|paths|file|files|filename|filenames|file_?paths?|directory|directories|dir|dirs|cwd|root|workspace|workspace_?path)$/i;
const DIRECTORY_KEY_PATTERN = /^(?:directory|directories|dir|dirs|cwd|root|workspace|workspace_?path)$/i;
const IGNORED_ARGUMENT_KEY_PATTERN =
	/^(?:pattern|patterns|regex|regexp|glob|globs|query|diff|patch|content|contents|text|source|result|results|output|outputs|toolChoices|uiToolChoices|uiToolOutputs)$/i;
const PATTERN_CHARACTERS = /[*?[\]{}|^$]/;
const DIFF_PAYLOAD_PATTERN =
	/^diff --git\s|^Index:\s+|^@@|^\*\*\*\s+(?:Begin Patch|(?:Add|Update|Delete)\s+File:)|^---[ \t].+\r?\n\+\+\+[ \t]/im;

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

interface InteractiveDiffTargetSuggestion {
	targetPath: string;
	candidates: string[];
	groundedTargetPath?: string;
}

interface TraversalBudget {
	items: number;
	characters: number;
	seen: WeakSet<object>;
}

interface MessageEvidenceInput {
	key: string;
	attachments: readonly DiffPathEvidenceSource[];
}

interface CachedMessageEvidence {
	key: string;
	sources: readonly DiffPathEvidenceSource[];
}

interface StagedMessageEvidence {
	key: string;
	sources: readonly DiffPathEvidenceSource[];
	seenInHistory: boolean;
}

interface ManualMessageEvidence {
	ownerID: string;
	ownerKey: string;
	sources: DiffPathEvidenceSource[];
}

interface IndexedSnapshot {
	files: Map<string, string>;
	filesByBasename: Map<string, string[]>;
	directories: Map<string, string>;
}

export const EMPTY_DIFF_PATH_CACHE: DiffPathCacheSnapshot = Object.freeze({
	filePaths: Object.freeze([]) as readonly string[],
	directoryPaths: Object.freeze([]) as readonly string[],
	populated: false,
});

const messageEvidenceInputs = new WeakMap<UIConversationMessage, MessageEvidenceInput>();
const snapshotIndexes = new WeakMap<DiffPathCacheSnapshot, IndexedSnapshot>();

function newTraversalBudget(): TraversalBudget {
	return {
		items: MAX_STRUCTURED_ITEMS,
		characters: MAX_STRUCTURED_CHARACTERS,
		seen: new WeakSet(),
	};
}

function normalizeAbsolutePath(value: string | undefined | null): string {
	if (!value || value.length > MAX_PATH_CHARACTERS) {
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

function isCaseInsensitivePath(path: string): boolean {
	return path.startsWith('//') || /^[A-Z]:\//.test(path);
}

function pathIdentity(path: string): string {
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

export function normalizeDiffTargetPaths(values: readonly (string | undefined | null)[]): string[] {
	const result: string[] = [];
	const seen = new Set<string>();

	for (const value of values) {
		const path = normalizeAbsolutePath(value);
		const key = pathIdentity(path);
		if (!path || isFilesystemRoot(path) || seen.has(key)) {
			continue;
		}
		seen.add(key);
		result.push(path);
	}

	return result;
}

export function normalizeManualDiffTargetPath(value: string): string {
	// A manual target is a literal path, never a glob or regular expression.
	return PATTERN_CHARACTERS.test(value) ? '' : (normalizeDiffTargetPaths([value])[0] ?? '');
}

class PathSet {
	private readonly files = new Map<string, string>();
	private readonly directories = new Map<string, string>();

	public addFile(value: string): void {
		const path = normalizeDiffTargetPaths([value])[0];
		if (!path) {
			return;
		}
		if (this.files.size < MAX_CANDIDATES || this.files.has(pathIdentity(path))) {
			this.files.set(pathIdentity(path), path);
		}
		this.addDirectory(dirname(path));
	}

	public addDirectory(value: string): void {
		let path = normalizeAbsolutePath(value);
		while (path && !isFilesystemRoot(path)) {
			const key = pathIdentity(path);
			if (this.directories.has(key)) {
				break;
			}
			if (this.directories.size >= MAX_CANDIDATES) {
				break;
			}
			this.directories.set(key, path);
			path = dirname(path);
		}
	}

	public addSources(sources: readonly DiffPathEvidenceSource[]): void {
		for (const source of sources) {
			if (source.isDirectory) {
				this.addDirectory(source.path);
			} else {
				this.addFile(source.path);
			}
		}
	}

	public hasExactTargets(files: readonly DiffPathFileLike[]): boolean {
		return (
			files.length > 0 &&
			files.every(file => {
				const path = normalizeAbsolutePath(getDiffPathForFile(file));
				return (
					Boolean(path) &&
					(this.files.has(pathIdentity(path)) ||
						(file.kind === 'add' && this.directories.has(pathIdentity(dirname(path)))))
				);
			})
		);
	}

	public snapshot(scopeKey?: string, populated = true): DiffPathCacheSnapshot {
		return Object.freeze({
			filePaths: Object.freeze([...this.files.values()]),
			directoryPaths: Object.freeze([...this.directories.values()]),
			scopeKey,
			populated,
		});
	}
}

export function withManualDiffTarget(snapshot: DiffPathCacheSnapshot, value: string): DiffPathCacheSnapshot {
	const paths = new PathSet();
	for (const path of snapshot.filePaths) {
		paths.addFile(path);
	}
	for (const path of snapshot.directoryPaths) {
		paths.addDirectory(path);
	}
	paths.addFile(value);
	return paths.snapshot(snapshot.scopeKey, snapshot.populated === true);
}

function appendEvidence(
	target: Map<string, DiffPathEvidenceSource>,
	value: string | undefined | null,
	isDirectory = false
): void {
	if (!value || target.size >= MAX_CANDIDATES) {
		return;
	}
	const path = normalizeDiffTargetPaths([value])[0];
	if (!path) {
		return;
	}

	const directory = isDirectory || value.endsWith('/') || value.endsWith('\\');
	const key = `${directory ? 'directory' : 'file'}\u0000${pathIdentity(path)}`;
	target.set(key, { path, isDirectory: directory });
}

function looksLikePattern(value: string): boolean {
	if (PATTERN_CHARACTERS.test(value)) {
		return true;
	}
	if (!value.startsWith('/')) {
		return false;
	}

	const lastSlash = value.lastIndexOf('/');
	return (
		lastSlash > 0 &&
		(/^[dgimsuvy]+$/.test(value.slice(lastSlash + 1)) ||
			/\\(?:[AbBdDsSwWZz]|[0-9])|\(\?:|\(\?=|\(\?!/.test(value.slice(1, lastSlash)))
	);
}

function appendTextMentions(
	text: string | undefined,
	target: Map<string, DiffPathEvidenceSource>,
	limit = MAX_TEXT_CHARACTERS
): void {
	if (!text || target.size >= MAX_CANDIDATES || limit <= 0) {
		return;
	}

	const bounded = text.slice(0, Math.min(limit, MAX_TEXT_CHARACTERS));
	for (const match of bounded.matchAll(PATH_MENTION_PATTERN)) {
		if (target.size >= MAX_CANDIDATES) {
			break;
		}

		const quoted = match[1] ?? match[2] ?? match[3];
		const raw = quoted ?? match[0];
		const index = match.index ?? 0;
		const previous = index > 0 ? bounded[index - 1] : '';

		if (
			(bounded.length < text.length && index + match[0].length === bounded.length) ||
			previous === ':' ||
			previous === '/' ||
			previous === '\\' ||
			(quoted === undefined && /[A-Za-z0-9_%+.-]/.test(previous))
		) {
			continue;
		}

		// Strip prose punctuation only from an unquoted token. Quoted names
		// remain literal, including spaces and punctuation.
		const path = quoted === undefined ? raw.replace(/[),.;:!]+$/, '') : raw;
		if (!looksLikePattern(path)) {
			appendEvidence(target, path);
		}
	}
}

function appendAttachment(attachment: Attachment, target: Map<string, DiffPathEvidenceSource>): void {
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
	target: Map<string, DiffPathEvidenceSource>,
	budget: TraversalBudget,
	depth = 0
): void {
	if (
		depth > MAX_STRUCTURED_DEPTH ||
		budget.items-- <= 0 ||
		budget.characters <= 0 ||
		target.size >= MAX_CANDIDATES ||
		value === null ||
		typeof value !== 'object' ||
		budget.seen.has(value)
	) {
		return;
	}
	budget.seen.add(value);

	if (Array.isArray(value)) {
		for (let index = 0; index < value.length && budget.items > 0; index += 1) {
			visitAttachmentReferences(value[index], target, budget, depth + 1);
		}
		return;
	}
	if (!isRecord(value)) {
		return;
	}

	if (Array.isArray(value.attachmentReferences)) {
		for (const reference of value.attachmentReferences) {
			if (budget.items-- <= 0 || budget.characters <= 0 || target.size >= MAX_CANDIDATES) {
				break;
			}
			if (!isRecord(reference)) {
				continue;
			}

			const local = isRecord(reference.file) ? reference.file : isRecord(reference.image) ? reference.image : undefined;
			if (!local) {
				continue;
			}

			const path =
				typeof local.originalPath === 'string' ? local.originalPath : typeof local.path === 'string' ? local.path : '';
			budget.characters -= Math.min(path.length, MAX_PATH_CHARACTERS);
			appendEvidence(target, path, local.isDirectory === true || local.isDir === true);
		}
	}

	// Inspect attachment-reference containers only. Never inspect text,
	// attachment contents, Tool choices, or Tool results.
	// oxlint-disable-next-line guard-for-in
	for (const key in value) {
		if (budget.items <= 0 || budget.characters <= 0 || target.size >= MAX_CANDIDATES) {
			break;
		}
		if (key !== 'attachmentReferences' && !IGNORED_ARGUMENT_KEY_PATTERN.test(key) && Object.hasOwn(value, key)) {
			visitAttachmentReferences(value[key], target, budget, depth + 1);
		}
	}
}

export function captureDiffAttachmentPathEvidence(
	attachments: readonly Attachment[],
	referenceContainers?: unknown
): DiffPathEvidenceSource[] {
	const target = new Map<string, DiffPathEvidenceSource>();
	for (let index = 0; index < Math.min(attachments.length, MAX_STRUCTURED_ITEMS); index += 1) {
		appendAttachment(attachments[index], target);
		if (target.size >= MAX_CANDIDATES) {
			break;
		}
	}
	visitAttachmentReferences(referenceContainers, target, newTraversalBudget());
	return [...target.values()];
}

function visitArguments(
	value: unknown,
	target: Map<string, DiffPathEvidenceSource>,
	budget: TraversalBudget,
	keyHint = '',
	depth = 0
): void {
	if (
		depth > MAX_STRUCTURED_DEPTH ||
		budget.items-- <= 0 ||
		budget.characters <= 0 ||
		target.size >= MAX_CANDIDATES ||
		value === null ||
		value === undefined ||
		IGNORED_ARGUMENT_KEY_PATTERN.test(keyHint)
	) {
		return;
	}

	if (typeof value === 'string') {
		const limit = Math.min(value.length, MAX_TEXT_CHARACTERS, budget.characters);
		budget.characters -= limit;
		const bounded = value.slice(0, limit);
		if (DIFF_PAYLOAD_PATTERN.test(bounded)) {
			return;
		}

		if (value.length <= limit && PATH_KEY_PATTERN.test(keyHint) && !looksLikePattern(value)) {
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
		for (let index = 0; index < value.length && budget.items > 0; index += 1) {
			visitArguments(value[index], target, budget, keyHint, depth + 1);
		}
		return;
	}
	if (!isRecord(value)) {
		return;
	}

	// oxlint-disable-next-line guard-for-in
	for (const key in value) {
		if (budget.items <= 0 || budget.characters <= 0 || target.size >= MAX_CANDIDATES) {
			break;
		}
		if (Object.hasOwn(value, key)) {
			visitArguments(value[key], target, budget, key, depth + 1);
		}
	}
}

function settledToolCalls(message: UIConversationMessage) {
	return message.status === Status.InProgress ? [] : (message.uiToolCalls ?? []);
}

function appendToolArguments(
	value: string,
	target: Map<string, DiffPathEvidenceSource>,
	budget: TraversalBudget
): void {
	if (budget.items-- <= 0 || budget.characters <= 0) {
		return;
	}

	const limit = Math.min(value.length, MAX_TEXT_CHARACTERS, budget.characters);
	const bounded = value.slice(0, limit);
	budget.characters -= limit;

	if (DIFF_PAYLOAD_PATTERN.test(bounded)) {
		return;
	}

	if (bounded.length !== value.length) {
		// A partial JSON object cannot establish which field contains a path.
		if (!/^[ \t\r\n]*[{[]/.test(bounded)) {
			appendTextMentions(value, target, limit);
		}
		return;
	}

	try {
		visitArguments(JSON.parse(value), target, budget);
	} catch {
		if (!/^[ \t\r\n]*[{[]/.test(value)) {
			appendTextMentions(value, target, limit);
		}
	}
}

function fingerprint(parts: readonly string[]): string {
	// A small cache-change fingerprint, not a security or authorization hash.
	let first = 0x811c9dc5;
	let second = 0x9e3779b9;
	let length = 0;

	for (const part of parts) {
		length += part.length;
		for (let index = 0; index < part.length; index += 1) {
			const code = part.charCodeAt(index);
			first = Math.imul(first ^ code, 0x01000193);
			second = Math.imul(second ^ code, 0x85ebca6b);
		}
		first = Math.imul(first ^ 0xffff, 0x01000193);
		second = Math.imul(second ^ part.length, 0xc2b2ae35);
	}
	return `${length}:${first >>> 0}:${second >>> 0}`;
}

function sourceKey(sources: readonly DiffPathEvidenceSource[]): string {
	return fingerprint(sources.flatMap(source => [source.isDirectory ? 'directory' : 'file', source.path]));
}

function messageEvidenceInput(message: UIConversationMessage): MessageEvidenceInput {
	const cached = messageEvidenceInputs.get(message);
	if (cached) {
		return cached;
	}

	const attachments =
		message.role === RoleEnum.User
			? captureDiffAttachmentPathEvidence(
					message.attachments ?? [],
					(message as UIConversationMessage & { inputs?: unknown }).inputs
				)
			: [];
	const parts = [
		message.role,
		message.role === RoleEnum.User ? (message.uiContent ?? '').slice(0, MAX_TEXT_CHARACTERS) : '',
		sourceKey(attachments),
	];
	let remaining = MAX_STRUCTURED_CHARACTERS;

	for (const call of settledToolCalls(message).slice(0, MAX_STRUCTURED_ITEMS)) {
		if (remaining <= 0) {
			break;
		}
		const args = typeof call.arguments === 'string' ? call.arguments : '';
		const bounded = args.slice(0, Math.min(MAX_TEXT_CHARACTERS, remaining));
		remaining -= bounded.length;
		parts.push(call.id, call.callID, String(args.length), bounded);
	}

	const input = { key: fingerprint(parts), attachments };
	messageEvidenceInputs.set(message, input);
	return input;
}

function collectMessageEvidence(message: UIConversationMessage, input: MessageEvidenceInput): DiffPathEvidenceSource[] {
	const target = new Map<string, DiffPathEvidenceSource>();
	for (const source of input.attachments) {
		appendEvidence(target, source.path, source.isDirectory);
	}
	if (message.role === RoleEnum.User) {
		appendTextMentions(message.uiContent, target);
	}

	const budget = newTraversalBudget();
	for (const call of settledToolCalls(message)) {
		if (budget.items <= 0 || budget.characters <= 0 || target.size >= MAX_CANDIDATES) {
			break;
		}
		if (typeof call.arguments === 'string') {
			appendToolArguments(call.arguments, target, budget);
		}
	}

	return [...target.values()];
}

/**
 * Stores independent, path-only timeline contributions.
 *
 * Rendering does not call prepare(). A review folds cached contributions
 * from its history prefix and extracts only missing/edited contributions.
 * No cumulative snapshot is retained for every message.
 */
export class ConversationDiffPathCache {
	private readonly evidence = new Map<string, CachedMessageEvidence>();
	private readonly staged = new Map<string, StagedMessageEvidence>();
	private readonly manual = new Map<string, ManualMessageEvidence>();
	private retainedCharacters = 0;
	private retainedReferences = 0;
	private parsedMessages = 0;

	public constructor(
		public readonly scopeKey = '',
		public readonly ownerID = ''
	) {}

	public getStats() {
		return {
			parsedMessages: this.parsedMessages,
			cachedMessages: this.evidence.size,
			stagedMessages: this.staged.size,
			retainedPathCharacters: this.retainedCharacters,
			retainedPathReferences: this.retainedReferences,
		};
	}

	private release(sources: readonly DiffPathEvidenceSource[]): void {
		for (const source of sources) {
			this.retainedCharacters -= source.path.length;
			this.retainedReferences -= 1;
		}
	}

	private retain(sources: readonly DiffPathEvidenceSource[]): DiffPathEvidenceSource[] {
		const retained: DiffPathEvidenceSource[] = [];
		for (const source of sources) {
			if (
				this.retainedReferences >= MAX_RETAINED_PATH_REFERENCES ||
				this.retainedCharacters + source.path.length > MAX_RETAINED_PATH_CHARACTERS
			) {
				break;
			}
			retained.push({ path: source.path, isDirectory: source.isDirectory });
			this.retainedCharacters += source.path.length;
			this.retainedReferences += 1;
		}
		return retained;
	}

	public stageMessageEvidence(messageID: string, sources: readonly DiffPathEvidenceSource[]): void {
		if (!messageID || sources.length === 0) {
			return;
		}

		const normalized = new Map<string, DiffPathEvidenceSource>();
		for (const source of sources) {
			appendEvidence(normalized, source.path, source.isDirectory);
		}
		const values = [...normalized.values()];
		const key = sourceKey(values);
		const previous = this.staged.get(messageID);
		if (previous?.key === key) {
			return;
		}

		if (previous) {
			this.release(previous.sources);
		}
		const retained = this.retain(values);
		this.staged.set(messageID, {
			key: sourceKey(retained),
			sources: retained,
			seenInHistory: previous?.seenInHistory ?? false,
		});
	}

	private inputKey(message: UIConversationMessage, input: MessageEvidenceInput): string {
		const staged = message.role === RoleEnum.User ? this.staged.get(message.id) : undefined;
		if (staged) {
			staged.seenInHistory = true;
		}
		return `${input.key}\u0000${staged?.key ?? ''}`;
	}

	private prune(messages: readonly UIConversationMessage[]): void {
		const live = new Set(messages.map(message => message.id));

		for (const [id, entry] of this.evidence) {
			if (!live.has(id)) {
				this.release(entry.sources);
				this.evidence.delete(id);
			}
		}
		for (const [id, entry] of this.staged) {
			if (entry.seenInHistory && !live.has(id)) {
				this.release(entry.sources);
				this.staged.delete(id);
			}
		}
		for (const [id, entry] of this.manual) {
			if (!live.has(id) || !live.has(entry.ownerID)) {
				this.release(entry.sources);
				this.manual.delete(id);
			}
		}
	}

	public registerManualPath(messages: readonly UIConversationMessage[], throughMessageID: string, value: string): void {
		const path = normalizeManualDiffTargetPath(value);
		const end = messages.findIndex(message => message.id === throughMessageID);
		if (!path || end < 0) {
			throw new Error('A manual target needs an absolute literal path and an owning message.');
		}

		let owner = messages[end];
		for (let index = end; index >= 0; index -= 1) {
			if (messages[index].role === RoleEnum.User) {
				owner = messages[index];
				break;
			}
		}

		const ownerInput = messageEvidenceInput(owner);
		const ownerKey = this.inputKey(owner, ownerInput);
		let entry = this.manual.get(throughMessageID);
		if (entry && (entry.ownerID !== owner.id || entry.ownerKey !== ownerKey)) {
			this.release(entry.sources);
			this.manual.delete(throughMessageID);
			entry = undefined;
		}
		if (entry?.sources.some(source => pathIdentity(source.path) === pathIdentity(path))) {
			return;
		}

		const retained = this.retain([{ path, isDirectory: false }]);
		if (retained.length === 0) {
			throw new Error('The conversation path-evidence limit has been reached.');
		}

		if (entry) {
			entry.sources.push(...retained);
		} else {
			this.manual.set(throughMessageID, {
				ownerID: owner.id,
				ownerKey,
				sources: retained,
			});
		}
	}

	public prepare(
		messages: readonly UIConversationMessage[],
		throughMessageID: string,
		files: readonly DiffPathFileLike[] = []
	): DiffPathCacheSnapshot {
		const end = messages.findIndex(message => message.id === throughMessageID);
		if (end < 0) {
			throw new Error('The reviewed message is no longer in this conversation.');
		}

		this.prune(messages);
		const paths = new PathSet();
		const positions = new Map<string, number>();
		const owners = new Map<string, string>();
		let ownerID = '';

		for (let index = 0; index <= end; index += 1) {
			const message = messages[index];
			if (message.role === RoleEnum.User) {
				ownerID = message.id;
			}
			positions.set(message.id, index);
			owners.set(message.id, ownerID || message.id);
		}

		for (const [messageID, entry] of this.manual) {
			const ownerPosition = positions.get(entry.ownerID);
			if (!positions.has(messageID) || ownerPosition === undefined || owners.get(messageID) !== entry.ownerID) {
				continue;
			}
			const owner = messages[ownerPosition];
			if (entry.ownerKey === this.inputKey(owner, messageEvidenceInput(owner))) {
				paths.addSources(entry.sources);
			} else {
				this.release(entry.sources);
				this.manual.delete(messageID);
			}
		}

		const missing: UIConversationMessage[] = [];
		for (let index = end; index >= 0; index -= 1) {
			const message = messages[index];
			if (message.role !== RoleEnum.User && settledToolCalls(message).length === 0) {
				continue;
			}

			const cached = this.evidence.get(message.id);
			if (!cached) {
				missing.push(message);
				continue;
			}

			const input = messageEvidenceInput(message);
			if (cached.key === this.inputKey(message, input)) {
				paths.addSources(cached.sources);
			} else {
				this.release(cached.sources);
				this.evidence.delete(message.id);
				missing.push(message);
			}
		}

		if (!paths.hasExactTargets(files)) {
			for (const message of missing) {
				const input = messageEvidenceInput(message);
				const collected = collectMessageEvidence(message, input);
				const staged = message.role === RoleEnum.User ? (this.staged.get(message.id)?.sources ?? []) : [];
				const unique = new Map<string, DiffPathEvidenceSource>();
				for (const source of [...staged, ...collected]) {
					appendEvidence(unique, source.path, source.isDirectory);
				}

				const sources = this.retain([...unique.values()]);
				this.evidence.set(message.id, {
					key: this.inputKey(message, input),
					sources,
				});
				this.parsedMessages += 1;
				paths.addSources(sources);

				if (paths.hasExactTargets(files)) {
					break;
				}
			}
		}

		return paths.snapshot(this.scopeKey, true);
	}
}

const conversationCaches = new Map<string, ConversationDiffPathCache>();

export function getConversationDiffPathCache(ownerID: string, conversationID: string): ConversationDiffPathCache {
	const key = JSON.stringify([ownerID, conversationID]);
	const existing = conversationCaches.get(key);
	if (existing) {
		conversationCaches.delete(key);
		conversationCaches.set(key, existing);
		return existing;
	}

	const cache = new ConversationDiffPathCache(key, ownerID);
	conversationCaches.set(key, cache);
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
	for (const [key, cache] of conversationCaches) {
		if (cache.ownerID === ownerID) {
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
	if (!value || value.length > MAX_PATH_CHARACTERS || /[\u0000-\u001F\u007F]/.test(value)) {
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

function basename(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

function literalSuffixMatches(available: string, requested: string): boolean {
	const left = isCaseInsensitivePath(available) ? available.toLowerCase() : available;
	const right = isCaseInsensitivePath(available) ? requested.toLowerCase() : requested;
	return left === right || left.endsWith(`/${right}`);
}

function getSnapshotIndex(snapshot: DiffPathCacheSnapshot): IndexedSnapshot {
	const cached = snapshotIndexes.get(snapshot);
	if (cached) {
		return cached;
	}

	const paths = new PathSet();
	for (const path of snapshot.filePaths.slice(0, MAX_CANDIDATES)) {
		paths.addFile(path);
	}
	for (const path of snapshot.directoryPaths.slice(0, MAX_CANDIDATES)) {
		paths.addDirectory(path);
	}
	const normalized = paths.snapshot();
	const files = new Map(normalized.filePaths.map(path => [pathIdentity(path), path]));
	const directories = new Map(normalized.directoryPaths.map(path => [pathIdentity(path), path]));
	const filesByBasename = new Map<string, string[]>();

	for (const path of normalized.filePaths) {
		const key = basename(path).toLowerCase();
		const group = filesByBasename.get(key) ?? [];
		group.push(path);
		filesByBasename.set(key, group);
	}

	const index = { files, filesByBasename, directories };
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
		const requested = normalizePatchPath(getDiffPathForFile(file));
		const absolute = normalizeAbsolutePath(requested);
		const name = basename(requested);
		const matches = new Map<string, string>();
		const exact = absolute ? index.files.get(pathIdentity(absolute)) : undefined;

		if (exact) {
			matches.set(pathIdentity(exact), exact);
		} else if (requested && !absolute) {
			for (const candidate of index.filesByBasename.get(name.toLowerCase()) ?? []) {
				if (literalSuffixMatches(candidate, requested)) {
					matches.set(pathIdentity(candidate), candidate);
				}
			}
		}

		if (file.kind === 'add' && matches.size === 0 && requested.includes('/')) {
			const requestedDirectory = absolute ? dirname(absolute) : requested.slice(0, requested.lastIndexOf('/'));

			if (requestedDirectory && !isFilesystemRoot(requestedDirectory)) {
				for (const directory of index.directories.values()) {
					const matchesDirectory = absolute
						? pathIdentity(directory) === pathIdentity(requestedDirectory)
						: literalSuffixMatches(directory, requestedDirectory);
					if (!matchesDirectory) {
						continue;
					}

					const target = normalizeDiffTargetPaths([`${directory}/${name}`])[0];
					if (target) {
						matches.set(pathIdentity(target), target);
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
