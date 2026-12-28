import type {
	DiffPathCacheSnapshot,
	DiffPathEvidenceSource,
	DiffPathFileLike,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import type { Attachment, AttachmentHandle } from '@/appsdk/contexts/spec/attachment';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import {
	createDiffPathSet,
	DIFF_PATH_LIMITS,
	diffPathIdentity,
	looksLikeDiffPathPattern,
	normalizeDiffAbsolutePath,
	normalizeManualDiffTargetPath,
} from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { markdownDiffDiagnostics } from '@/appsdk/app/components/markdown_v2/features/diff/markdown_diff_diagnostics';
import { isRecord } from '@/appsdk/app/lib/obj_utils';
import { AttachmentKind } from '@/appsdk/contexts/spec/attachment';
import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

const MAX_CANDIDATES = DIFF_PATH_LIMITS.maxCandidates;
const MAX_PATH_CHARACTERS = DIFF_PATH_LIMITS.maxPathCharacters;
const MAX_TEXT_CHARACTERS = 128_000;
const MAX_STRUCTURED_CHARACTERS = 256_000;
const MAX_STRUCTURED_ITEMS = 4096;
const MAX_STRUCTURED_DEPTH = 64;
const MAX_CONVERSATION_CACHES = 16;
const MAX_RETAINED_MESSAGES = 1024;
const MAX_RETAINED_PATH_CHARACTERS = 1_048_576;
const MAX_RETAINED_PATH_REFERENCES = MAX_CANDIDATES * 4;

const PATH_MENTION_PATTERN = /`([^`\r\n]+)`|"([^"\r\n]+)"|'([^'\r\n]+)'|(?:[A-Za-z]:[\\/]|\\\\|\/)[^\s"'`<>|]+/g;

const PATH_KEY_PATTERN =
	/^(?:path|paths|file|files|filename|filenames|file_?paths?|directory|directories|dir|dirs|cwd|root|workspace|workspace_?path)$/i;

const DIRECTORY_KEY_PATTERN = /^(?:directory|directories|dir|dirs|cwd|root|workspace|workspace_?path)$/i;

const IGNORED_ARGUMENT_KEY_PATTERN =
	/(?:^|_)(?:patterns?|regex|regexp|globs?|query|queries|diff|patch|contents?|text|source|results?|outputs?|tool_choices|ui_tool_choices|ui_tool_outputs)(?:_|$)/i;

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

interface TraversalBudget {
	items: number;
	characters: number;
	seen: WeakSet<object>;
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

interface PreparedPathSnapshot {
	messages: WeakRef<readonly UIConversationMessage[]>;
	throughMessageID: string;
	filesKey: string;
	snapshot: DiffPathCacheSnapshot;
}

type AttachmentPathVisitor = (path: string | undefined | null, isDirectory?: boolean) => void;

function newTraversalBudget(): TraversalBudget {
	return {
		items: MAX_STRUCTURED_ITEMS,
		characters: MAX_STRUCTURED_CHARACTERS,
		seen: new WeakSet(),
	};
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
	const key = `${directory ? 'directory' : 'file'}\u0000${diffPathIdentity(path)}`;

	target.set(key, { path, isDirectory: directory });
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

		const path = quoted === undefined ? raw.replace(/[),.;:!]+$/, '') : raw;

		if (!looksLikeDiffPathPattern(path)) {
			appendEvidence(target, path);
		}
	}
}

function isLocalAttachmentKind(kind: unknown): boolean {
	return kind === undefined || kind === AttachmentKind.file || kind === AttachmentKind.image;
}

function durableAttachmentReferenceSource(reference: Record<string, unknown>): DiffPathEvidenceSource | undefined {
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

	// Traverse only the approved durable user-input envelopes.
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

		if (value.length <= limit && PATH_KEY_PATTERN.test(keyHint) && !looksLikeDiffPathPattern(value)) {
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

	for (const key in value) {
		if (!Object.hasOwn(value, key)) {
			continue;
		}

		if (budget.items <= 0 || budget.characters <= 0 || target.size >= MAX_CANDIDATES) {
			break;
		}

		visitArguments(value[key], target, budget, key, depth + 1);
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

function messageEvidenceKey(message: UIConversationMessage, mode: MessageEvidenceMode = 'all'): string {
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

	return finishFingerprint(state);
}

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
		appendFingerprint(state, messageEvidenceKey(message));
	}

	return finishFingerprint(state);
}

function collectMessageEvidence(message: UIConversationMessage, mode: MessageEvidenceMode): DiffPathEvidenceSource[] {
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
 * Conversation-owned bounded cache.
 *
 * Retained entries contain only path evidence and fingerprints.
 * The prepared snapshot holds a weak reference to the timeline.
 */
class ConversationDiffPathCache {
	private readonly evidence = new Map<string, CachedMessageEvidence>();
	private readonly manual = new Map<string, ManualMessageEvidence>();

	private retainedCharacters = 0;
	private retainedReferences = 0;
	private prepared: PreparedPathSnapshot | undefined;

	public constructor(
		public readonly scopeKey: string,
		public readonly ownerID: string
	) {}

	private release(sources: readonly DiffPathEvidenceSource[]): void {
		for (const source of sources) {
			this.retainedCharacters = Math.max(0, this.retainedCharacters - source.path.length);
			this.retainedReferences = Math.max(0, this.retainedReferences - 1);
		}
	}

	private makeRoom(characters: number, references: number): void {
		for (const [messageID, entry] of this.evidence) {
			if (
				this.retainedCharacters + characters <= MAX_RETAINED_PATH_CHARACTERS &&
				this.retainedReferences + references <= MAX_RETAINED_PATH_REFERENCES
			) {
				break;
			}

			this.release(entry.sources);
			this.evidence.delete(messageID);
			this.prepared = undefined;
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

		for (const [id, entry] of this.evidence) {
			if (!live.has(id)) {
				this.release(entry.sources);
				this.evidence.delete(id);
				this.prepared = undefined;
			}
		}

		for (const [id, entry] of this.manual) {
			if (!live.has(id) || !live.has(entry.ownerID)) {
				this.release(entry.sources);
				this.manual.delete(id);
				this.prepared = undefined;
			}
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

		if (!owner || owner.id !== entry.ownerID || messageEvidenceKey(owner) !== entry.ownerKey) {
			this.release(entry.sources);
			this.manual.delete(anchor.id);
			this.prepared = undefined;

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

		const ownerKey = messageEvidenceKey(owner);
		let entry = this.manual.get(throughMessageID);

		if (entry && (entry.ownerID !== owner.id || entry.ownerKey !== ownerKey)) {
			this.release(entry.sources);
			this.manual.delete(throughMessageID);
			this.prepared = undefined;
			entry = undefined;
		}

		if (entry?.sources.some(source => diffPathIdentity(source.path) === diffPathIdentity(path))) {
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

		this.prepared = undefined;
	}

	public prepare(
		messages: readonly UIConversationMessage[],
		throughMessageID: string,
		files: readonly DiffPathFileLike[]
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

		const paths = createDiffPathSet();

		for (let index = end; index >= 0; index -= 1) {
			const message = messages[index];

			const readInProgressAttachmentReferences = message.status === Status.InProgress && hasAdmittedUserInput(message);

			if (message.status === Status.InProgress && !readInProgressAttachmentReferences) {
				continue;
			}

			const mode: MessageEvidenceMode = readInProgressAttachmentReferences ? 'attachment-references-only' : 'all';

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

			const key = messageEvidenceKey(message, mode);
			const cached = this.evidence.get(message.id);

			if (cached?.key === key) {
				this.evidence.delete(message.id);
				this.evidence.set(message.id, cached);
				paths.addSources(cached.sources);
			} else {
				if (cached) {
					this.release(cached.sources);
					this.evidence.delete(message.id);
				}

				const sources = this.retain(collectMessageEvidence(message, mode));

				this.evidence.set(message.id, { key, sources });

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

		const snapshot = paths.snapshot(this.scopeKey);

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

export function getConversationDiffPathCache(ownerID: string, scopeKey: string): ConversationDiffPathCache {
	const existing = conversationCaches.get(scopeKey);

	if (existing) {
		conversationCaches.delete(scopeKey);
		conversationCaches.set(scopeKey, existing);

		return existing;
	}

	const cache = new ConversationDiffPathCache(scopeKey, ownerID);

	conversationCaches.set(scopeKey, cache);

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
