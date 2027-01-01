import { Gunzip, gzip } from 'fflate';

import { isRecord } from '@/appsdk/app/lib/obj_utils';
import type { DiffAnchor } from '@/appsdk/app/components/diff/unified_diff';
import { assertRelativeDiffPath, parseUnifiedDiff } from '@/appsdk/app/components/diff/unified_diff';

import type {
	RemoteReviewComment,
	RemoteReviewIdentity,
	ReviewBoard,
	ReviewInstruction,
	ReviewItem,
	ReviewOperation,
	ReviewSnapshot,
	ReviewSource,
} from '@/codereviews/spec';
import { reviewCapabilities } from '@/codereviews/integration/review_capabilities';
import { validReviewAnchor } from '@/codereviews/lib/annotations';

const HEADER = 'FLEXIGPT-REVIEW/2';

const MAX_DOCUMENT_BYTES = 48 * 1024 * 1024;
const MAX_WIRE_CHARACTERS = 68 * 1024 * 1024;
const COMPRESS_FROM_BYTES = 32 * 1024;
const MAX_ITEMS = 20_000;
const MAX_IDENTITIES = 100_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function fail(message: string): never {
	throw new Error(`The saved review is invalid. ${message}`);
}

function stringValue(value: unknown, label: string, maximum = 4096, allowEmpty = false): string {
	if (typeof value !== 'string' || value.length > maximum || (!allowEmpty && !value.trim())) {
		fail(`Invalid ${label}.`);
	}

	return value;
}

function optionalString(value: unknown, maximum = 4096): string | undefined {
	return value === undefined || value === null ? undefined : stringValue(value, 'text value', maximum, true);
}

function strings(value: unknown, maximum: number, maxLength = 64_000): string[] {
	if (value === undefined || value === null) {
		return [];
	}

	if (!Array.isArray(value) || value.length > maximum) {
		fail('Invalid string collection.');
	}

	return value.map(item => stringValue(item, 'collection value', maxLength, true));
}

function positive(value: unknown, label: string): number {
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
		fail(`Invalid ${label}.`);
	}

	return value;
}

function records(value: unknown, maximum: number): Record<string, unknown>[] {
	if (value === undefined || value === null) {
		return [];
	}

	if (
		!Array.isArray(value) ||
		value.length > maximum ||
		!value.every(v => {
			return isRecord(v);
		})
	) {
		fail('Invalid document collection.');
	}

	return value;
}

function bytesToBase64(bytes: Uint8Array): string {
	const parts: string[] = [];

	for (let index = 0; index < bytes.length; index += 0x8000) {
		parts.push(String.fromCharCode(...bytes.subarray(index, index + 0x8000)));
	}

	return btoa(parts.join(''));
}

function base64ToBytes(value: string): Uint8Array {
	const raw = value.replaceAll(/[ \t\r\n]/gu, '');

	if (raw.length > MAX_WIRE_CHARACTERS || !/^[A-Za-z0-9+/]*={0,2}$/u.test(raw)) {
		fail('Invalid compressed document encoding.');
	}

	const binary = atob(raw);
	const bytes = new Uint8Array(binary.length);

	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}

	return bytes;
}

function compress(bytes: Uint8Array): Promise<Uint8Array> {
	return new Promise((resolve, reject) => {
		gzip(bytes, { level: 4 }, (error, result) => {
			if (error) {
				reject(error);
				return;
			}

			resolve(result);
		});
	});
}

function decompress(bytes: Uint8Array): string {
	const parts: Uint8Array[] = [];
	let total = 0;

	const stream = new Gunzip((chunk: Uint8Array<ArrayBuffer>) => {
		total += chunk.byteLength;

		if (total > MAX_DOCUMENT_BYTES) {
			fail('The expanded document exceeds its size limit.');
		}

		parts.push(chunk);
	});

	const chunkSize = 4096;

	for (let index = 0; index < bytes.length; index += chunkSize) {
		stream.push(bytes.subarray(index, index + chunkSize), index + chunkSize >= bytes.length);
	}

	const result = new Uint8Array(total);
	let offset = 0;

	for (const part of parts) {
		result.set(part, offset);
		offset += part.length;
	}

	return decoder.decode(result);
}

function readLocation(value: unknown) {
	if (!isRecord(value)) {
		fail('Missing source location.');
	}

	const path = stringValue(value.path, 'file path');

	assertRelativeDiffPath(path);

	if (value.side !== 'old' && value.side !== 'new') {
		fail('Invalid source side.');
	}

	const start = positive(value.start, 'start line');
	const end = positive(value.end, 'end line');

	if (end < start || end - start >= 500) {
		fail('Invalid source range.');
	}

	return {
		path,
		side: value.side as 'old' | 'new',
		start,
		end,
	};
}

function readAnchor(value: unknown): DiffAnchor {
	if (!isRecord(value)) {
		fail('Missing source anchor.');
	}

	const location = readLocation(value);
	const lines = strings(value.lines, 500, 2 * 1024 * 1024);

	if (lines.length !== location.end - location.start + 1) {
		fail('The stored source range is inconsistent.');
	}

	return {
		...location,
		lines,
		before: optionalString(value.before, 2 * 1024 * 1024),
		after: optionalString(value.after, 2 * 1024 * 1024),
	};
}

function readSource(value: unknown): ReviewSource {
	if (!isRecord(value)) {
		fail('Missing review source.');
	}

	switch (value.kind) {
		case 'paste':
			return { kind: 'paste' };

		case 'patch':
			return {
				kind: 'patch',
				fileName: stringValue(value.fileName, 'patch name'),
			};

		case 'url': {
			const url = new URL(stringValue(value.url, 'review URL', 8192));

			if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
				fail('Saved review URLs must be credential-free HTTPS URLs.');
			}

			return {
				kind: 'url',
				url: url.href,
			};
		}

		case 'git': {
			const mode = value.mode;

			if (mode !== 'unstaged' && mode !== 'staged' && mode !== 'branch' && mode !== 'range') {
				fail('Invalid Git comparison mode.');
			}

			return {
				kind: 'git',
				mode,
				root: stringValue(value.root, 'repository path', 32_768),
				base: optionalString(value.base, 256),
				head: optionalString(value.head, 256),
			};
		}

		case 'compare':
			return {
				kind: 'compare',
				beforePath: stringValue(value.beforePath, 'original file', 32_768),
				afterPath: stringValue(value.afterPath, 'modified file', 32_768),
			};

		default:
			return fail('Unknown review source.');
	}
}

function readRemote(value: unknown): RemoteReviewIdentity | undefined {
	if (value === undefined || value === null) {
		return undefined;
	}

	if (!isRecord(value) || (value.provider !== 'github' && value.provider !== 'gitlab')) {
		fail('Invalid remote provider.');
	}

	const commit = (input: unknown) => {
		const result = stringValue(input, 'commit identity', 64);

		if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(result)) {
			fail('Invalid commit identity.');
		}

		return result;
	};

	return {
		provider: value.provider,
		host: stringValue(value.host, 'provider host', 253),
		repository: stringValue(value.repository, 'repository'),
		number: positive(value.number, 'request number'),
		baseSHA: commit(value.baseSHA),
		headSHA: commit(value.headSHA),
		startSHA: value.startSHA ? commit(value.startSHA) : undefined,
		projectID: value.projectID ? positive(value.projectID, 'project ID') : undefined,
		webURL: optionalString(value.webURL, 8192),
	};
}

function readComment(value: Record<string, unknown>): RemoteReviewComment {
	return {
		id: stringValue(value.id, 'comment identity', 256),
		author: stringValue(value.author, 'author', 1024),
		body: stringValue(value.body, 'comment', 256 * 1024, true),
		createdAt: optionalString(value.createdAt, 128),
		location: value.location ? readLocation(value.location) : undefined,
	};
}

function readItem(value: Record<string, unknown>): ReviewItem {
	if (value.state !== 'ai' && value.state !== 'staged' && value.state !== 'sent') {
		fail('Unknown comment state.');
	}

	if (value.origin !== 'manual' && value.origin !== 'ai') {
		fail('Unknown comment origin.');
	}

	const anchor = readAnchor(value.anchor);

	const severity = value.severity;

	if (severity !== undefined && severity !== 'blocker' && severity !== 'issue' && severity !== 'nit') {
		fail('Unknown comment severity.');
	}

	const delivery = value.delivery;

	if (value.state === 'sent' && !isRecord(delivery)) {
		fail('Missing delivery record.');
	}

	let confirmed: ReviewItem['delivery'];

	if (isRecord(delivery)) {
		if (delivery.kind !== 'published' && delivery.kind !== 'applied' && delivery.kind !== 'pending') {
			fail('Invalid delivery kind.');
		}

		confirmed = {
			kind: delivery.kind,
			at: stringValue(delivery.at, 'delivery time', 128),
			operationID: stringValue(delivery.operationID, 'operation identity', 256),
			remoteID: optionalString(delivery.remoteID, 256),
		};
	}

	const suggestion = optionalString(value.suggestion, 128_000);

	if (suggestion !== undefined && anchor.side !== 'new') {
		fail('A suggestion has an invalid source side.');
	}

	return {
		id: stringValue(value.id, 'annotation identity', 512),
		state: value.state,
		origin: value.origin,
		anchor,
		originalAnchor: value.originalAnchor ? readAnchor(value.originalAnchor) : anchor,
		body: stringValue(value.body, 'comment body', 32_000, true),
		severity,
		category: optionalString(value.category, 256),
		suggestion,
		createdAt: stringValue(value.createdAt, 'creation time', 128),
		updatedAt: stringValue(value.updatedAt, 'update time', 128),
		outdated: value.outdated === true,
		assistantMessageID: optionalString(value.assistantMessageID, 512),
		findingKey: optionalString(value.findingKey, 128_000),
		parentSentID: optionalString(value.parentSentID, 512),
		delivery: confirmed,
	};
}

function readOperation(value: unknown): ReviewOperation | undefined {
	if (value === undefined || value === null) {
		return undefined;
	}

	if (!isRecord(value) || (value.kind !== 'publish' && value.kind !== 'apply')) {
		fail('Invalid pending external action.');
	}

	const verdict = value.verdict;

	if (
		verdict !== undefined &&
		verdict !== 'approve' &&
		verdict !== 'comment' &&
		verdict !== 'request-changes' &&
		verdict !== 'pending'
	) {
		fail('Invalid review verdict.');
	}

	return {
		id: stringValue(value.id, 'operation identity', 256),
		kind: value.kind,
		snapshotID: stringValue(value.snapshotID, 'snapshot identity', 256),
		itemIDs: strings(value.itemIDs, MAX_ITEMS, 512),
		confirmedItemIDs: strings(value.confirmedItemIDs, MAX_ITEMS, 512),
		dispatchedItemIDs: strings(value.dispatchedItemIDs, MAX_ITEMS, 512),
		createdAt: stringValue(value.createdAt, 'operation time', 128),
		summary: optionalString(value.summary, 64_000),
		verdict,
		phase: 'uncertain',
		summaryConfirmed: value.summaryConfirmed === true,
		approvalConfirmed: value.approvalConfirmed === true,
	};
}

function readInstruction(value: Record<string, unknown>): ReviewInstruction {
	return {
		key: stringValue(value.key, 'instruction identity', 1024),
		label: stringValue(value.label, 'instruction label', 1024),
		text: stringValue(value.text, 'instruction text', 128_000),
		revision: positive(value.revision, 'instruction revision'),
		digest: optionalString(value.digest, 1024),
	};
}

function decodeBoard(value: unknown): ReviewBoard {
	if (!isRecord(value)) {
		fail('Missing document.');
	}

	if (value.version !== 1 && value.version !== 2) {
		fail('Unsupported document version. The saved input was not changed.');
	}

	if (!isRecord(value.snapshot)) {
		fail('Missing source snapshot.');
	}

	const raw = value.snapshot;
	const diff = stringValue(raw.diff, 'unified diff', MAX_DOCUMENT_BYTES);
	const source = readSource(raw.source);
	const remote = readRemote(raw.remote);

	const snapshot: ReviewSnapshot = {
		id: stringValue(raw.id, 'snapshot identity', 256),
		title: stringValue(raw.title, 'review title', 4096),
		description: optionalString(raw.description, 1024 * 1024),
		source,
		diff,
		files: parseUnifiedDiff(diff),
		capturedAt: stringValue(raw.capturedAt, 'capture time', 128),
		remote,
		remoteComments: records(raw.remoteComments, MAX_ITEMS).map(r => {
			return readComment(r);
		}),
		capabilities: reviewCapabilities(source, remote),
		notice: optionalString(raw.notice, 2048),
	};

	const items = records(value.items, MAX_ITEMS).map(r => {
		return readItem(r);
	});
	const seen = new Set<string>();

	for (const item of items) {
		if (seen.has(item.id)) {
			fail('Duplicate annotation identity.');
		}

		seen.add(item.id);

		if (!validReviewAnchor(snapshot, item.anchor)) {
			item.outdated = true;
		}
	}

	const pendingOperation = readOperation(value.pendingOperation);

	if (
		pendingOperation &&
		(pendingOperation.snapshotID !== snapshot.id || pendingOperation.itemIDs.some(id => !seen.has(id)))
	) {
		fail('The pending action does not belong to this document.');
	}

	return {
		version: 1,
		snapshot,
		items,
		dismissedFindingKeys: strings(value.dismissedFindingKeys, MAX_IDENTITIES, 128_000),
		projectedMessageIDs: strings(value.projectedMessageIDs, MAX_IDENTITIES, 512),
		summary: optionalString(value.summary, 2 * 1024 * 1024),
		summarySnapshotID: optionalString(value.summarySnapshotID, 256),
		instructions: records(value.instructions, 64).map(r => {
			return readInstruction(r);
		}),
		reviewSummaryDraft: optionalString(value.reviewSummaryDraft, 64_000),
		pendingOperation,
	};
}

export async function encodeReviewCheckpoint(board: ReviewBoard): Promise<string> {
	const { files: _parsedFiles, capabilities: _capabilities, ...snapshot } = board.snapshot;

	const value = {
		version: 2,
		snapshot,
		items: board.items,
		dismissedFindingKeys: board.dismissedFindingKeys,
		projectedMessageIDs: board.projectedMessageIDs,
		instructions: board.instructions,
		summary: board.summary,
		summarySnapshotID: board.summarySnapshotID,
		reviewSummaryDraft: board.reviewSummaryDraft,
		pendingOperation: board.pendingOperation,
	};

	const text = JSON.stringify(value);
	const bytes = encoder.encode(text);

	if (bytes.byteLength > MAX_DOCUMENT_BYTES) {
		throw new Error('The saved review exceeds the 48 MiB document budget.');
	}

	if (bytes.byteLength < COMPRESS_FROM_BYTES) {
		return `${HEADER}\njson\n${text}`;
	}

	const compressed = await compress(bytes);

	if (compressed.byteLength >= bytes.byteLength * 0.75) {
		return `${HEADER}\njson\n${text}`;
	}

	return `${HEADER}\ngzip-base64\n${bytesToBase64(compressed)}`;
}

export function decodeReviewCheckpoint(input: string): ReviewBoard {
	if (!input.trim() || input.length > MAX_WIRE_CHARACTERS) {
		fail('The document is empty or oversized.');
	}

	let value: unknown = input;

	for (let depth = 0; depth < 4; depth += 1) {
		if (typeof value !== 'string') {
			return decodeBoard(value);
		}

		const text = value.replace(/^\uFEFF/u, '').trim();

		if (text.startsWith('FLEXIGPT-REVIEW/')) {
			const match = /^FLEXIGPT-REVIEW\/2[ \t]*\r?\n(json|gzip-base64)[ \t]*\r?\n([\s\S]+)$/u.exec(text);

			if (!match) {
				fail('Unsupported or incomplete document framing.');
			}

			const payload = match[1] === 'gzip-base64' ? decompress(base64ToBytes(match[2])) : match[2];

			if (encoder.encode(payload).byteLength > MAX_DOCUMENT_BYTES) {
				fail('The document exceeds its size limit.');
			}

			value = JSON.parse(payload) as unknown;
			continue;
		}

		try {
			value = JSON.parse(text) as unknown;
		} catch {
			fail('The stored text is not a recognized review document.');
		}
	}

	return decodeBoard(value);
}
