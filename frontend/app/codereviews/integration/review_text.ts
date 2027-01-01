import { attachmentAppAPI, hostAppAPI } from '@/appsdk/app/spec/appapi';
import { MAX_DIFF_BYTES } from '@/appsdk/app/components/diff/unified_diff';
import { normalizeDiffAbsolutePath } from '@/appsdk/app/components/markdown/features/diff/diff_path_cache';

import { AttachmentContentBlockKind } from '@/appsdk/contexts/spec/attachment';

const approvedFiles = new Set<string>();

export function approveReviewFile(path: string): void {
	const normalized = normalizeDiffAbsolutePath(path);

	if (!normalized) {
		throw new Error('Select an absolute local file.');
	}

	approvedFiles.add(normalized);
}

function checkedText(text: string, maximum: number): string {
	if (text.includes('\0')) {
		throw new Error('Binary sources are not supported as text input.');
	}

	if (new TextEncoder().encode(text).byteLength > maximum) {
		throw new Error('The selected source exceeds the local review limit.');
	}

	return text;
}

export async function readReviewFile(path: string, signal?: AbortSignal): Promise<string> {
	const normalized = normalizeDiffAbsolutePath(path);

	if (!normalized || !approvedFiles.has(normalized)) {
		throw new Error('Select this local file again to authorize reading it.');
	}

	signal?.throwIfAborted();

	if (hostAppAPI.readTextFile) {
		const result = await hostAppAPI.readTextFile({
			path,
			maxBytes: MAX_DIFF_BYTES,
		});

		signal?.throwIfAborted();

		if (result.truncated) {
			throw new Error('The selected file was truncated.');
		}

		return checkedText(result.text, MAX_DIFF_BYTES);
	}

	const attachments = await attachmentAppAPI.getPathsAsAttachments([path], 1);

	signal?.throwIfAborted();

	const selected = attachments.fileAttachments.find(
		item => normalizeDiffAbsolutePath(item.fileRef?.origPath || item.fileRef?.path) === normalized
	);

	if (
		selected?.contentBlock?.kind === AttachmentContentBlockKind.text &&
		typeof selected.contentBlock.text === 'string'
	) {
		return checkedText(selected.contentBlock.text, MAX_DIFF_BYTES);
	}

	throw new Error(
		'This host returns attachment references without source text. Bounded local text reading is required for this operation.'
	);
}

function publicURL(raw: string): URL {
	const url = new URL(raw);

	if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port) {
		throw new Error('Use a credential-free HTTPS diff URL without a query or fragment.');
	}

	if (
		url.hostname === 'localhost' ||
		url.hostname.endsWith('.localhost') ||
		url.hostname.endsWith('.local') ||
		!url.hostname.includes('.') ||
		/^[0-9.]+$/u.test(url.hostname) ||
		url.hostname.includes(':')
	) {
		throw new Error('Public diff fetching requires a public DNS hostname.');
	}

	return url;
}

export async function readPublicReviewDiff(raw: string, signal?: AbortSignal): Promise<string> {
	const url = publicURL(raw);

	signal?.throwIfAborted();

	if (hostAppAPI.readPublicText) {
		const result = await hostAppAPI.readPublicText({
			url: url.href,
			maxBytes: MAX_DIFF_BYTES,
		});

		signal?.throwIfAborted();

		if (result.truncated) {
			throw new Error('The public diff response was truncated.');
		}

		return checkedText(result.text, MAX_DIFF_BYTES);
	}

	// A browser fallback is useful for public sources with CORS support.
	// It must not forward application authentication or follow redirects.
	const response = await fetch(url.href, {
		method: 'GET',
		credentials: 'omit',
		redirect: 'error',
		referrerPolicy: 'no-referrer',
		cache: 'no-store',
		signal,
	});

	if (!response.ok || !response.body) {
		throw new Error(`The public source returned HTTP ${response.status}.`);
	}

	const contentLength = Number(response.headers.get('content-length'));

	if (Number.isFinite(contentLength) && contentLength > MAX_DIFF_BYTES) {
		throw new Error('The public diff exceeds the review size limit.');
	}

	const reader = response.body.getReader();
	const decoder = new TextDecoder('utf-8', { fatal: true });

	let total = 0;
	const parts: string[] = [];

	try {
		while (true) {
			const part = await reader.read();

			if (part.done) {
				break;
			}

			total += part.value.byteLength;

			if (total > MAX_DIFF_BYTES) {
				await reader.cancel();
				throw new Error('The public diff exceeds the review size limit.');
			}

			parts.push(decoder.decode(part.value, { stream: true }));
		}

		parts.push(decoder.decode());
	} finally {
		reader.releaseLock();
	}

	return checkedText(parts.join(''), MAX_DIFF_BYTES);
}
