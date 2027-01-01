import type { RemoteReviewIdentity, ReviewCapabilities, ReviewSource } from '@/codereviews/spec';

export function reviewCapabilities(source: ReviewSource, remote?: RemoteReviewIdentity): ReviewCapabilities {
	const git = source.kind === 'git';
	const compare = source.kind === 'compare';
	const provider = source.kind === 'url' && remote !== undefined;

	return {
		refresh: git || compare || source.kind === 'url',
		publish: provider,
		apply: git || compare,
		expandContext: git || compare || provider,
	};
}
