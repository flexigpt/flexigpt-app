// oxlint-disable max-classes-per-file

import type { Attachment, AttachmentHandle } from '@/appsdk/contexts/spec/attachment';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import { markdownDiffDiagnostics } from '@/appsdk/app/components/markdown_v2/features/diff/markdown_diff_diagnostics';
import { isRecord } from '@/appsdk/app/lib/obj_utils';
import { AttachmentKind } from '@/appsdk/contexts/spec/attachment';
import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

const DEV_NULL = '/dev/null';
const MAX_CANDIDATES = 1024;
const MAX_PATH_CHARACTERS = 4096;
const MAX_TEXT_CHARACTERS = 128_000;
const MAX_STRUCTURED_CHARACTERS = 256_000;
const MAX_STRUCTURED_ITEMS = 4096;
const MAX_STRUCTURED_DEPTH = 64;
const MAX_CONVERSATION_CACHES = 16;
const MAX_RETAINED_MESSAGES = 1024;

// These limits apply to retained path-only message and manual evidence.
// No message, attachment, Tool-result, or input object graph is retained.
const MAX_RETAINED_PATH_CHARACTERS = 1_048_576;
const MAX_RETAINED_PATH_REFERENCES = MAX_CANDIDATES * 4;

export const DIFF_PATH_CACHE_LIMITS = Object.freeze({
	maxCandidates: MAX_CANDIDATES,
	maxConversationCaches: MAX_CONVERSATION_CACHES,
	maxRetainedMessages: MAX_RETAINED_MESSAGES,
	maxSnapshotPathReferences: MAX_CANDIDATES,
	maxSnapshotPathCharacters: MAX_RETAINED_PATH_CHARACTERS,
	maxRetainedPathCharacters: MAX_RETAINED_PATH_CHARACTERS,
	maxRetainedPathReferences: MAX_RETAINED_PATH_REFERENCES,
});

const PATH_MENTION_PATTERN = /`([^`\r\n]+)`|"([^"\r\n]+)"|'([^'\r\n]+)'|(?:[A-Za-z]:[\\/]|\\\\|\/)[^\s"'`<>|]+/g;
const PATH_KEY_PATTERN =
	/^(?:path|paths|file|files|filename|filenames|file_?paths?|directory|directories|dir|dirs|cwd|root|workspace|workspace_?path)$/i;
const DIRECTORY_KEY_PATTERN = /^(?:directory|directories|dir|dirs|cwd|root|workspace|workspace_?path)$/i;
const IGNORED_ARGUMENT_KEY_PATTERN =
	/(?:^|_)(?:patterns?|regex|regexp|globs?|query|queries|diff|patch|contents?|text|source|results?|outputs?|tool_choices|ui_tool_choices|ui_tool_outputs)(?:_|$)/i;
const PATTERN_CHARACTERS = /[*?[\]{}|^$]/;
const DIFF_PAYLOAD_PATTERN =
	/^diff --git\s|^Index:\s+|^@@|^\*\*\*\s+(?:Begin Patch|(?:Add|Update|Delete)\s+File:)|^---[ \t].+\r?\n\+\+\+[ \t]/im;
const DURABLE_ATTACHMENT_REFERENCE_ENVELOPE_KEYS = [
	'submission',
	'input',
	'message',
	'userInput',
	'inputMessage',
	'continuation',
] as const;
const DURABLE_ATTACHMENT_COLLECTION_KEYS = ['attachmentReferences', 'attachmentHandles', 'attachments'] as const;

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
}

type MessageEvidenceMode = 'all' | 'attachment-references-only';

interface CachedMessageEvidence {
	key: string;
	sources: readonly DiffPathEvidenceSource[];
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

interface PreparedPathSnapshot {
	messages: WeakRef<readonly UIConversationMessage[]>;
	throughMessageID: string;
	filesKey: string;
	snapshot: DiffPathCacheSnapshot;
}

export const EMPTY_DIFF_PATH_CACHE: DiffPathCacheSnapshot = Object.freeze({
	filePaths: Object.freeze([]) as readonly string[],
	directoryPaths: Object.freeze([]) as readonly string[],
	populated: false,
});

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

export function normalizeDiffAbsolutePath(value: string | undefined | null): string {
	const path = normalizeAbsolutePath(value);
	return path && !isFilesystemRoot(path) ? path : '';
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
		const path = normalizeDiffAbsolutePath(value);
		const key = pathIdentity(path);
		if (!path || seen.has(key)) {
			continue;
		}
		seen.add(key);
		result.push(path);
	}

	return result;
}

export function normalizeManualDiffTargetPath(value: string): string {
	// A manual target is a literal path, never a glob or regular expression.
	const literal = value.trim();
	return looksLikePattern(literal) ? '' : normalizeDiffAbsolutePath(literal);
}

class PathSet {
	private readonly files = new Map<string, string>();
	private readonly directories = new Map<string, string>();
	private characters = 0;

	private readonly filesByBasename = new Map<string, string[]>();

	public addFile(value: string): void {
		const path = normalizeDiffAbsolutePath(value);
		if (!path) {
			return;
		}

		const key = pathIdentity(path);
		if (!this.files.has(key)) {
			if (
				this.files.size + this.directories.size >= MAX_CANDIDATES ||
				this.characters + path.length > MAX_RETAINED_PATH_CHARACTERS
			) {
				return;
			}

			this.files.set(key, path);
			this.characters += path.length;
			const basenameKey = basename(path).toLowerCase();
			const group = this.filesByBasename.get(basenameKey) ?? [];
			group.push(path);
			this.filesByBasename.set(basenameKey, group);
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

			if (
				this.files.size + this.directories.size >= MAX_CANDIDATES ||
				this.characters + path.length > MAX_RETAINED_PATH_CHARACTERS
			) {
				break;
			}

			this.directories.set(key, path);
			this.characters += path.length;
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

	public hasTerminalTargets(files: readonly DiffPathFileLike[]): boolean {
		const index = this.index();
		return (
			files.length > 0 &&
			files.every(
				file =>
					hasTerminalTarget(file, index) &&
					(file.kind !== 'rename' || hasTerminalTarget({ id: file.id, kind: 'add', newPath: file.newPath }, index))
			)
		);
	}

	public snapshot(populated = true, scopeKey = ''): DiffPathCacheSnapshot {
		return Object.freeze({
			filePaths: Object.freeze([...this.files.values()]),
			directoryPaths: Object.freeze([...this.directories.values()]),
			populated,
			scopeKey,
		});
	}

	public index(): IndexedSnapshot {
		return {
			files: this.files,
			filesByBasename: this.filesByBasename,
			directories: this.directories,
		};
	}
}

function appendEvidence(
	target: Map<string, DiffPathEvidenceSource>,
	value: string | undefined | null,
	isDirectory = false
): void {
	if (!value || target.size >= MAX_CANDIDATES) {
		return;
	}
	const path = normalizeDiffAbsolutePath(value);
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

function isIgnoredArgumentKey(value: string): boolean {
	const key = value
		.replaceAll(/([a-z0-9])([A-Z])/g, '$1_$2')
		.replaceAll(/[-\s]+/g, '_')
		.toLowerCase();

	return IGNORED_ARGUMENT_KEY_PATTERN.test(key);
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

type AttachmentPathVisitor = (path: string | undefined | null, isDirectory?: boolean) => void;

function isLocalAttachmentKind(kind: unknown): boolean {
	return kind === undefined || kind === AttachmentKind.file || kind === AttachmentKind.image;
}

function durableAttachmentReferenceSource(
	reference: Record<string, unknown>
): { path: string; isDirectory: boolean } | undefined {
	const local = isRecord(reference.file)
		? reference.file
		: isRecord(reference.image)
			? reference.image
			: isRecord(reference.fileRef)
				? reference.fileRef
				: isRecord(reference.imageRef)
					? reference.imageRef
					: isRecord(reference.handle)
						? reference.handle
						: typeof reference.attachmentID === 'string' && typeof reference.snapshotID === 'string'
							? reference
							: undefined;

	if (!local || !isLocalAttachmentKind(reference.kind) || !isLocalAttachmentKind(local.kind)) {
		return undefined;
	}

	const path = [local.originalPath, local.origPath, local.path].find(
		(value): value is string => typeof value === 'string' && value.trim().length > 0
	);
	if (!path) {
		return undefined;
	}

	return {
		path,
		isDirectory: local.isDirectory === true || local.isDir === true,
	};
}

function appendDurableAttachmentReference(
	reference: unknown,
	append: AttachmentPathVisitor,
	budget: TraversalBudget
): void {
	if (!isRecord(reference)) {
		return;
	}

	const source = durableAttachmentReferenceSource(reference);
	if (!source) {
		return;
	}

	budget.characters -= Math.min(source.path.length, MAX_PATH_CHARACTERS);
	append(source.path, source.isDirectory);
}

function appendAttachment(attachment: Attachment, append: AttachmentPathVisitor): void {
	if (attachment.fileRef) {
		append(attachment.fileRef.origPath || attachment.fileRef.path, attachment.fileRef.isDir);
	}
	if (attachment.imageRef) {
		append(attachment.imageRef.origPath || attachment.imageRef.path, attachment.imageRef.isDir);
	}
}

function appendAttachmentHandle(handle: AttachmentHandle, append: AttachmentPathVisitor): void {
	if (isLocalAttachmentKind(handle.kind)) {
		append(handle.origPath || handle.path);
	}
}

function visitAttachmentReferences(
	value: unknown,
	append: AttachmentPathVisitor,
	budget: TraversalBudget,
	depth = 0
): void {
	if (
		depth > MAX_STRUCTURED_DEPTH ||
		budget.items-- <= 0 ||
		budget.characters <= 0 ||
		value === null ||
		typeof value !== 'object' ||
		budget.seen.has(value)
	) {
		return;
	}
	budget.seen.add(value);

	if (Array.isArray(value)) {
		for (let index = 0; index < value.length && budget.items > 0; index += 1) {
			visitAttachmentReferences(value[index], append, budget, depth + 1);
		}
		return;
	}
	if (!isRecord(value)) {
		return;
	}

	for (const key of DURABLE_ATTACHMENT_COLLECTION_KEYS) {
		const references = value[key];
		if (!Array.isArray(references)) {
			continue;
		}
		for (const reference of references) {
			if (budget.items-- <= 0 || budget.characters <= 0) {
				break;
			}
			appendDurableAttachmentReference(reference, append, budget);
		}
	}

	// A loaded Workflow or BaseSession record can preserve the UserInput in a
	// small envelope, for example submission.input.message. Traverse only
	// these approved envelope names. Never recurse into content, Tool choices,
	// Tool outputs, results, or arbitrary user data.
	for (const key of DURABLE_ATTACHMENT_REFERENCE_ENVELOPE_KEYS) {
		if (Object.hasOwn(value, key)) {
			visitAttachmentReferences(value[key], append, budget, depth + 1);
		}
	}
}

function captureDiffAttachmentPathEvidence(
	attachments: readonly Attachment[],
	handles: readonly AttachmentHandle[],
	referenceContainers?: unknown
): DiffPathEvidenceSource[] {
	const target = new Map<string, DiffPathEvidenceSource>();
	const append: AttachmentPathVisitor = (path, isDirectory) => {
		appendEvidence(target, path, isDirectory);
	};
	for (let index = 0; index < Math.min(attachments.length, MAX_STRUCTURED_ITEMS); index += 1) {
		appendAttachment(attachments[index], append);
		if (target.size >= MAX_CANDIDATES) {
			break;
		}
	}
	for (let index = 0; index < Math.min(handles.length, MAX_STRUCTURED_ITEMS); index += 1) {
		appendAttachmentHandle(handles[index], append);
		if (target.size >= MAX_CANDIDATES) {
			break;
		}
	}
	visitAttachmentReferences(referenceContainers, append, newTraversalBudget());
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
		isIgnoredArgumentKey(keyHint)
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

interface FingerprintState {
	first: number;
	second: number;
	length: number;
}

function createFingerprintState(): FingerprintState {
	return {
		first: 0x811c9dc5,
		second: 0x9e3779b9,
		length: 0,
	};
}

function appendFingerprint(state: FingerprintState, value: string, limit = value.length): void {
	const end = Math.min(value.length, limit);
	state.length += value.length;

	for (let index = 0; index < end; index += 1) {
		const code = value.charCodeAt(index);
		state.first = Math.imul(state.first ^ code, 0x01000193);
		state.second = Math.imul(state.second ^ code, 0x85ebca6b);
	}

	state.first = Math.imul(state.first ^ value.length ^ 0xffff, 0x01000193);
	state.second = Math.imul(state.second ^ value.length, 0xc2b2ae35);
}

function finishFingerprint(state: FingerprintState): string {
	return `${state.length}:${state.first >>> 0}:${state.second >>> 0}`;
}

function appendHandleFingerprint(state: FingerprintState, handles: readonly AttachmentHandle[]): void {
	let remaining = MAX_STRUCTURED_CHARACTERS;
	for (let index = 0; index < Math.min(handles.length, MAX_STRUCTURED_ITEMS) && remaining > 0; index += 1) {
		const handle = handles[index];
		for (const value of [
			handle.attachmentID,
			handle.snapshotID,
			handle.kind,
			handle.mode,
			handle.origPath,
			handle.path,
			handle.name,
			handle.label,
			handle.url,
			handle.digest,
		]) {
			const text = value ?? '';
			const limit = Math.min(text.length, MAX_PATH_CHARACTERS, remaining);
			appendFingerprint(state, text, limit);
			remaining -= limit;
			if (remaining <= 0) {
				break;
			}
		}
	}
}

function reviewFilesKey(files: readonly DiffPathFileLike[]): string {
	const state = createFingerprintState();

	for (const file of files) {
		appendFingerprint(state, file.id);
		appendFingerprint(state, file.kind);
		appendFingerprint(state, file.oldPath ?? '');
		appendFingerprint(state, file.newPath ?? '');
	}

	return finishFingerprint(state);
}

function messageInputs(message: UIConversationMessage): unknown {
	return (message as UIConversationMessage & { inputs?: unknown }).inputs;
}

function hasAdmittedUserInput(message: UIConversationMessage): boolean {
	const inputs = messageInputs(message);
	return (
		message.role === RoleEnum.User &&
		((message.attachmentHandles?.length ?? 0) > 0 || (Array.isArray(inputs) ? inputs.length > 0 : isRecord(inputs)))
	);
}

function messageEvidenceInput(message: UIConversationMessage, mode: MessageEvidenceMode = 'all'): MessageEvidenceInput {
	const state = createFingerprintState();
	appendFingerprint(state, message.role);
	appendFingerprint(state, mode);

	if (message.role === RoleEnum.User) {
		const append: AttachmentPathVisitor = (path, isDirectory) => {
			appendFingerprint(state, isDirectory ? 'directory' : 'file');
			appendFingerprint(state, path ?? '', MAX_PATH_CHARACTERS);
		};

		if (mode === 'all') {
			appendFingerprint(state, message.uiContent ?? '');

			const attachments = message.attachments ?? [];
			for (let index = 0; index < Math.min(attachments.length, MAX_STRUCTURED_ITEMS); index += 1) {
				appendAttachment(attachments[index], append);
			}
		}

		appendHandleFingerprint(state, message.attachmentHandles ?? []);
		visitAttachmentReferences(messageInputs(message), append, newTraversalBudget());
	}

	if (mode === 'all') {
		let remaining = MAX_STRUCTURED_CHARACTERS;

		for (const call of settledToolCalls(message).slice(0, MAX_STRUCTURED_ITEMS)) {
			if (remaining <= 0) {
				break;
			}
			const argumentsText = typeof call.arguments === 'string' ? call.arguments : '';
			const limit = Math.min(argumentsText.length, MAX_TEXT_CHARACTERS, remaining);
			remaining -= limit;
			appendFingerprint(state, call.id ?? '');
			appendFingerprint(state, call.callID ?? '');
			appendFingerprint(state, argumentsText, limit);
		}
	}

	return { key: finishFingerprint(state) };
}

/** A review retains this small version, never a previous timeline graph. */
export function getDiffPathReviewPrefixFingerprint(
	messages: readonly UIConversationMessage[],
	throughMessageID: string
): string | undefined {
	const end = messages.findIndex(message => message.id === throughMessageID);
	if (end < 0) {
		return undefined;
	}
	const state = createFingerprintState();
	appendFingerprint(state, String(end + 1));
	for (let index = 0; index <= end; index += 1) {
		const message = messages[index];
		appendFingerprint(state, message.id);
		appendFingerprint(state, message.status);
		appendFingerprint(state, messageEvidenceInput(message).key);
	}
	return finishFingerprint(state);
}

function collectMessageEvidence(
	message: UIConversationMessage,
	mode: MessageEvidenceMode = 'all'
): DiffPathEvidenceSource[] {
	const target = new Map<string, DiffPathEvidenceSource>();

	if (message.role === RoleEnum.User) {
		const sources = captureDiffAttachmentPathEvidence(
			mode === 'all' ? (message.attachments ?? []) : [],
			message.attachmentHandles ?? [],
			messageInputs(message)
		);

		for (const source of sources) {
			appendEvidence(target, source.path, source.isDirectory);
		}

		if (mode === 'all') {
			appendTextMentions(message.uiContent, target);
		}
	}

	if (mode === 'attachment-references-only') {
		return [...target.values()];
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
	private readonly manual = new Map<string, ManualMessageEvidence>();
	private retainedCharacters = 0;
	private retainedReferences = 0;
	private parsedMessages = 0;
	private prepared: PreparedPathSnapshot | undefined;

	public constructor(
		public readonly scopeKey = '',
		public readonly ownerID = ''
	) {}

	public getStats() {
		return {
			parsedMessages: this.parsedMessages,
			cachedMessages: this.evidence.size,
			retainedPathCharacters: this.retainedCharacters,
			retainedPathReferences: this.retainedReferences,
		};
	}

	private invalidatePrepared(): void {
		this.prepared = undefined;
	}

	private release(sources: readonly DiffPathEvidenceSource[]): void {
		for (const source of sources) {
			this.retainedCharacters = Math.max(0, this.retainedCharacters - source.path.length);
			this.retainedReferences = Math.max(0, this.retainedReferences - 1);
		}
	}

	private makeRoom(characters: number, references: number): void {
		let evicted = false;

		for (const [messageID, entry] of this.evidence) {
			if (
				this.retainedCharacters + characters <= MAX_RETAINED_PATH_CHARACTERS &&
				this.retainedReferences + references <= MAX_RETAINED_PATH_REFERENCES
			) {
				break;
			}

			this.release(entry.sources);
			this.evidence.delete(messageID);
			evicted = true;
		}

		if (evicted) {
			this.invalidatePrepared();
		}
	}

	private retain(sources: readonly DiffPathEvidenceSource[]): DiffPathEvidenceSource[] {
		const retained: DiffPathEvidenceSource[] = [];

		for (const source of sources) {
			this.makeRoom(source.path.length, 1);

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

	private prune(messages: readonly UIConversationMessage[]): void {
		const live = new Set(messages.map(message => message.id));
		let changed = false;

		for (const [id, entry] of this.evidence) {
			if (!live.has(id)) {
				this.release(entry.sources);
				this.evidence.delete(id);
				changed = true;
			}
		}

		for (const [id, entry] of this.manual) {
			if (!live.has(id) || !live.has(entry.ownerID)) {
				this.release(entry.sources);
				this.manual.delete(id);
				changed = true;
			}
		}

		if (changed) {
			this.invalidatePrepared();
		}
	}

	private manualSourcesForMessage(
		messages: readonly UIConversationMessage[],
		anchorIndex: number
	): readonly DiffPathEvidenceSource[] | undefined {
		const anchor = messages[anchorIndex];
		const entry = this.manual.get(anchor.id);
		if (!entry) {
			return undefined;
		}

		let owner: UIConversationMessage | undefined;
		for (let index = anchorIndex; index >= 0; index -= 1) {
			if (messages[index].role === RoleEnum.User) {
				owner = messages[index];
				break;
			}
		}

		if (!owner || owner.id !== entry.ownerID || messageEvidenceInput(owner).key !== entry.ownerKey) {
			this.release(entry.sources);
			this.manual.delete(anchor.id);
			this.invalidatePrepared();
			return undefined;
		}

		return entry.sources;
	}

	public registerManualPath(messages: readonly UIConversationMessage[], throughMessageID: string, value: string): void {
		const path = normalizeManualDiffTargetPath(value);
		const end = messages.findIndex(message => message.id === throughMessageID);
		const anchor = messages[end];
		if (!path || !anchor || anchor.role !== RoleEnum.Assistant || anchor.status === Status.InProgress) {
			throw new Error('A manual target needs an absolute literal path and a settled assistant message.');
		}

		let owner: UIConversationMessage | undefined;
		for (let index = end; index >= 0; index -= 1) {
			if (messages[index].role === RoleEnum.User) {
				owner = messages[index];
				break;
			}
		}

		if (!owner || (owner.status === Status.InProgress && !hasAdmittedUserInput(owner))) {
			throw new Error('A manual target needs a settled or backend-admitted preceding user message.');
		}

		const ownerInput = messageEvidenceInput(owner);
		const ownerKey = ownerInput.key;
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
		this.invalidatePrepared();
	}

	public prepare(
		messages: readonly UIConversationMessage[],
		throughMessageID: string,
		files: readonly DiffPathFileLike[] = []
	): DiffPathCacheSnapshot {
		markdownDiffDiagnostics.count('pathPrepareCalls');
		const filesKey = reviewFilesKey(files);
		const prepared = this.prepared;
		if (
			prepared &&
			prepared.throughMessageID === throughMessageID &&
			prepared.filesKey === filesKey &&
			prepared.messages.deref() === messages
		) {
			markdownDiffDiagnostics.count('preparedSnapshotHits');
			return prepared.snapshot;
		}

		const end = messages.findIndex(message => message.id === throughMessageID);
		if (end < 0) {
			throw new Error('The reviewed message is no longer in this conversation.');
		}

		this.prune(messages);
		const paths = new PathSet();

		for (let index = end; index >= 0; index -= 1) {
			const message = messages[index];
			const readInProgressAttachmentReferences = message.status === Status.InProgress && hasAdmittedUserInput(message);

			if (message.status === Status.InProgress && !readInProgressAttachmentReferences) {
				continue;
			}
			const evidenceMode: MessageEvidenceMode = readInProgressAttachmentReferences
				? 'attachment-references-only'
				: 'all';

			/*
			 * Local pending submissions have no durable handles or saved inputs.
			 * Admitted user rows can remain InProgress during later work.
			 * Only their saved handles and attachment references are read here,
			 * not provisional attachments, streaming text, or Tool arguments.
			 */
			const manualSources = this.manualSourcesForMessage(messages, index);
			if (manualSources) {
				paths.addSources(manualSources);
				if (paths.hasTerminalTargets(files)) {
					break;
				}
			}

			if (message.role !== RoleEnum.User && settledToolCalls(message).length === 0) {
				continue;
			}

			const input = messageEvidenceInput(message, evidenceMode);
			const cached = this.evidence.get(message.id);

			if (cached?.key === input.key) {
				// Promote this path-only contribution in LRU order.
				this.evidence.delete(message.id);
				this.evidence.set(message.id, cached);
				paths.addSources(cached.sources);
			} else {
				if (cached) {
					this.release(cached.sources);
					this.evidence.delete(message.id);
				}

				const sources = this.retain(collectMessageEvidence(message, evidenceMode));
				this.evidence.set(message.id, {
					key: input.key,
					sources,
				});
				this.parsedMessages += 1;
				markdownDiffDiagnostics.count('messageEvidenceParses');
				paths.addSources(sources);
				while (this.evidence.size > MAX_RETAINED_MESSAGES) {
					const oldest = this.evidence.entries().next().value;
					if (!oldest) {
						break;
					}
					this.release(oldest[1].sources);
					this.evidence.delete(oldest[0]);
				}
			}

			if (paths.hasTerminalTargets(files)) {
				break;
			}
		}

		const snapshot = paths.snapshot(true, this.scopeKey);
		this.prepared = {
			messages: new WeakRef(messages),
			throughMessageID,
			filesKey,
			snapshot,
		};
		return snapshot;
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

interface ParsedPatchTargetPath {
	normalized: string;
	absolute: boolean;
	basename: string;
	directory: string;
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
 * Candidate priority is lexical and applies to every patch kind:
 *
 * 1. Exact absolute known file.
 * 2. Exact absolute known parent directory.
 * 3. Literal relative file suffix.
 * 4. Literal relative parent-directory suffix.
 *
 * A non-empty phase prevents lower-priority phases from contributing paths.
 * This function does not inspect the filesystem or expand patterns.
 */
function targetCandidatesForFile(file: DiffPathFileLike, index: IndexedSnapshot): string[] {
	const requested = parsePatchTargetPath(getDiffPathForFile(file));
	if (!requested) {
		return [];
	}

	if (requested.absolute) {
		const exactFile = index.files.get(pathIdentity(requested.normalized));
		if (exactFile) {
			return [exactFile];
		}

		if (requested.directory && !isFilesystemRoot(requested.directory)) {
			const exactDirectory = index.directories.get(pathIdentity(requested.directory));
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
			targets.set(pathIdentity(target), target);
		}
	}

	return [...targets.values()];
}

function hasTerminalTarget(file: DiffPathFileLike, index: IndexedSnapshot): boolean {
	const requested = parsePatchTargetPath(getDiffPathForFile(file));
	if (!requested) {
		return false;
	}

	if (requested.absolute) {
		return (
			index.files.has(pathIdentity(requested.normalized)) ||
			(Boolean(requested.directory) &&
				!isFilesystemRoot(requested.directory) &&
				index.directories.has(pathIdentity(requested.directory)))
		);
	}

	// Older history can contain another equal-priority relative suffix.
	// A relative match is therefore not terminal.
	return false;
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
	const index = paths.index();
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
		const candidates = targetCandidatesForFile(file, index);
		const groundedTargetPath = candidates.length === 1 ? candidates[0] : undefined;
		suggestions.set(file.id, {
			targetPath: groundedTargetPath ?? '',
			candidates,
			...(groundedTargetPath ? { groundedTargetPath } : {}),
		});
	}
	return suggestions;
}
