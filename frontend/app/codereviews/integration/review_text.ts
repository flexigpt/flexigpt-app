import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { MAX_DIFF_BYTES } from '@/appsdk/app/components/diff/unified_diff';
import { normalizeDiffAbsolutePath } from '@/appsdk/app/components/markdown/features/diff/diff_path_cache';

import type { ToolOutputUnion } from '@/appsdk/tools/spec/tool_output';
import { ToolOutputKind } from '@/appsdk/tools/spec/tool_output';

const approvedFiles = new Set<string>();

export function approveReviewFile(path: string): void {
	const normalized = normalizeDiffAbsolutePath(path);

	if (!normalized) {
		throw new Error('Select an absolute local file.');
	}

	approvedFiles.add(normalized);
}

function checkedText(text: string): string {
	if (text.includes('\0')) {
		throw new Error('Binary sources are not supported as text input.');
	}

	return text;
}

function textFromToolOutputs(outputs: readonly ToolOutputUnion[], operation: string): string {
	if (outputs.length !== 1) {
		throw new Error(`${operation} returned ${outputs.length} outputs; expected one text output.`);
	}

	const output = outputs[0];

	if (!output || output.kind !== ToolOutputKind.Text) {
		throw new Error(`${operation} did not return a text output.`);
	}

	return output.textItem.text;
}

export async function readReviewFile(path: string, signal?: AbortSignal): Promise<string> {
	const normalized = normalizeDiffAbsolutePath(path);

	if (!normalized || !approvedFiles.has(normalized)) {
		throw new Error('Select this local file again to authorize reading it.');
	}

	signal?.throwIfAborted();

	const outputs = await hostAppAPI.readFile({
		path,
		encoding: 'text',
	});

	signal?.throwIfAborted();

	return checkedText(textFromToolOutputs(outputs, 'ReadFile'));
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

async function readPublicReviewDiffInBrowser(url: URL, signal?: AbortSignal): Promise<string> {
	// This path does not pass through FetchURL. Keep its local size bound so a
	// failed backend request cannot cause unbounded renderer memory use.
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

	return checkedText(parts.join(''));
}

export async function readPublicReviewDiff(raw: string, signal?: AbortSignal): Promise<string> {
	const url = publicURL(raw);

	signal?.throwIfAborted();

	try {
		const outputs = await hostAppAPI.fetchURL({
			url: url.href,
			encoding: 'text',
			// A review diff must remain source text. Do not apply readable
			// Markdown extraction before parsing the unified diff.
			raw: true,
		});

		signal?.throwIfAborted();

		return checkedText(textFromToolOutputs(outputs, 'FetchURL'));
	} catch {
		signal?.throwIfAborted();
		return readPublicReviewDiffInBrowser(url, signal);
	}
}
