import { createTwoFilesPatch } from 'diff';

import { validateHTTPURLSecurity } from '@/appsdk/app/lib/url_utils';
import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import { MAX_DIFF_BYTES, parseUnifiedDiff } from '@/appsdk/app/components/diff/unified_diff';

import type { ReviewSnapshot, ReviewSource } from '@/codereviews/spec';
import { parseProviderURL, readProviderReview } from '@/codereviews/integration/provider_sources';
import { reviewCapabilities } from '@/codereviews/integration/review_capabilities';
import { reviewCommands } from '@/codereviews/integration/review_commands';
import { readPublicReviewDiff, readReviewFile } from '@/codereviews/integration/review_text';

function fileName(path: string): string {
	// oxlint-disable-next-line unicorn/prefer-array-find
	return path.split(/[\\/]/u).filter(Boolean).at(-1) || 'Review';
}

export function makeReviewSnapshot(
	source: ReviewSource,
	diff: string,
	title: string,
	options: Partial<Pick<ReviewSnapshot, 'description' | 'remote' | 'remoteComments' | 'notice'>> = {}
): ReviewSnapshot {
	return {
		id: getUUIDv7(),
		title,
		source,
		diff,
		files: parseUnifiedDiff(diff),
		capturedAt: new Date().toISOString(),
		remoteComments: options.remoteComments ?? [],
		description: options.description,
		remote: options.remote,
		notice: options.notice,
		capabilities: reviewCapabilities(source, options.remote),
	};
}

export async function importReviewFile(file: File): Promise<ReviewSnapshot> {
	if (file.size > MAX_DIFF_BYTES) {
		throw new Error('The selected patch exceeds the review size limit.');
	}

	const buffer = await file.arrayBuffer();
	const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);

	return makeReviewSnapshot({ kind: 'patch', fileName: file.name }, text, file.name);
}

export function pastedReview(text: string): ReviewSnapshot {
	return makeReviewSnapshot({ kind: 'paste' }, text, 'Pasted diff');
}

export async function openReviewSource(
	source: ReviewSource,
	signal?: AbortSignal,
	publicOnly = false
): Promise<ReviewSnapshot> {
	signal?.throwIfAborted();

	switch (source.kind) {
		case 'paste':
		case 'patch':
			throw new Error('Import the patch again to replace this source.');

		case 'git': {
			const diff = await reviewCommands.gitDiff(source, signal);

			if (!diff.trim()) {
				throw new Error('There are no changes in this comparison.');
			}

			return makeReviewSnapshot(source, diff, `${fileName(source.root)} · ${source.mode}`);
		}

		case 'compare': {
			const [before, after] = await Promise.all([
				readReviewFile(source.beforePath, signal),
				readReviewFile(source.afterPath, signal),
			]);

			signal?.throwIfAborted();
			if (before === after) {
				throw new Error('The two files are identical.');
			}
			const name = fileName(source.afterPath);
			const diff = createTwoFilesPatch(`a/${name}`, `b/${name}`, before, after, '', '', { context: 3 });
			return makeReviewSnapshot(source, diff, `${fileName(source.beforePath)} vs ${name}`);
		}

		case 'url': {
			const validation = validateHTTPURLSecurity(source.url, 'Review URL');

			if (validation) {
				throw new Error(validation);
			}

			const parsedURL = new URL(source.url);

			if (parsedURL.search || parsedURL.hash || parsedURL.username || parsedURL.password) {
				throw new Error('Use a review URL without embedded credentials, query parameters or fragments.');
			}

			const provider = parseProviderURL(source.url);

			if (provider && !publicOnly) {
				const data = await readProviderReview(provider, signal);

				return makeReviewSnapshot(source, data.diff, data.title, {
					description: data.description,
					remote: data.remote,
					remoteComments: data.comments,
				});
			}

			const url =
				provider?.provider === 'github'
					? `https://patch-diff.githubusercontent.com/raw/${provider.repository}/pull/${provider.number}.diff`
					: provider
						? `${provider.url}.diff`
						: source.url;

			const diff = await readPublicReviewDiff(url, signal);

			signal?.throwIfAborted();

			return makeReviewSnapshot(
				source,
				diff,
				provider
					? `${provider.provider === 'github' ? 'PR' : 'MR'} #${provider.number}`
					: fileName(new URL(url).pathname),
				{
					notice: 'Read-only source. Publishing is unavailable.',
				}
			);
		}
	}
}
