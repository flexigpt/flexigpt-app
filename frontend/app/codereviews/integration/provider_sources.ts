import { isRecord } from '@/appsdk/app/lib/obj_utils';

import type { RemoteReviewComment, RemoteReviewIdentity, ReviewProvider } from '@/codereviews/spec';
import { reviewCommands } from '@/codereviews/integration/review_commands';

export interface ProviderRequest {
	provider: ReviewProvider;
	host: string;
	repository: string;
	number: number;
	url: string;
}

export interface ProviderReviewData {
	title: string;
	description?: string;
	diff: string;
	remote: RemoteReviewIdentity;
	comments: RemoteReviewComment[];
}

export interface AssignedReview {
	title: string;
	url: string;
	provider: ReviewProvider;
}

function requiredString(value: unknown, label: string): string {
	if (typeof value !== 'string' || !value.trim()) {
		throw new Error(`The provider did not return ${label}.`);
	}

	return value;
}

function sha(value: unknown): string {
	const digest = requiredString(value, 'a commit identity');

	if (!/^[0-9a-f]{40,64}$/iu.test(digest)) {
		throw new Error('The provider returned an invalid commit identity.');
	}

	return digest;
}

function repositoryPath(parts: string[]): string {
	if (parts.length < 2 || parts.some(part => !/^[a-z0-9_.-]+$/iu.test(part) || part === '..' || part === '.')) {
		throw new Error('The repository URL is invalid.');
	}

	return parts.join('/');
}

export function parseProviderURL(raw: string): ProviderRequest | undefined {
	const url = new URL(raw);

	if (url.protocol !== 'https:' || url.username || url.password || url.port) {
		return undefined;
	}

	const parts = url.pathname.split('/').filter(Boolean);

	const github = url.hostname === 'github.com' && parts.length === 4 && parts[2] === 'pull';

	const gitlab =
		parts.length >= 5 &&
		parts.at(-3) === '-' &&
		parts.at(-2) === 'merge_requests' &&
		reviewCommands.isGitLabHostApproved(url.hostname);

	if (!github && !gitlab) {
		return undefined;
	}

	const number = Number(parts.at(-1));

	if (!Number.isSafeInteger(number) || number < 1) {
		throw new Error('Enter a valid pull request or merge request URL.');
	}

	url.hash = '';
	url.search = '';

	return {
		provider: github ? 'github' : 'gitlab',
		host: url.hostname,
		repository: repositoryPath(github ? parts.slice(0, 2) : parts.slice(0, -3)),
		number,
		url: url.href.replace(/\/$/u, ''),
	};
}

function githubComment(value: unknown): RemoteReviewComment | undefined {
	if (!isRecord(value) || typeof value.body !== 'string') {
		return undefined;
	}

	const line = value.line;
	const start = value.start_line ?? line;
	const user = isRecord(value.user) ? value.user : undefined;

	return {
		id: String(value.id),
		body: value.body,
		author: typeof user?.login === 'string' ? user.login : 'Reviewer',
		createdAt: typeof value.created_at === 'string' ? value.created_at : undefined,
		...(typeof line === 'number' && typeof start === 'number' && typeof value.path === 'string'
			? {
					location: {
						path: value.path,
						side: value.side === 'LEFT' ? ('old' as const) : ('new' as const),
						start,
						end: line,
					},
				}
			: {}),
	};
}

function gitlabComment(value: unknown): RemoteReviewComment | undefined {
	if (!isRecord(value) || typeof value.body !== 'string' || value.system === true) {
		return undefined;
	}

	const position = isRecord(value.position) ? value.position : undefined;
	const author = isRecord(value.author) ? value.author : undefined;
	const line = position?.new_line ?? position?.old_line;
	const path = position?.new_path ?? position?.old_path;

	return {
		id: String(value.id),
		body: value.body,
		author: typeof author?.username === 'string' ? author.username : 'Reviewer',
		createdAt: typeof value.created_at === 'string' ? value.created_at : undefined,
		...(typeof line === 'number' && typeof path === 'string'
			? {
					location: {
						path,
						side: typeof position?.new_line === 'number' ? ('new' as const) : ('old' as const),
						start: line,
						end: line,
					},
				}
			: {}),
	};
}

async function readPages(read: (page: number) => Promise<unknown>, signal?: AbortSignal): Promise<unknown[]> {
	const result: unknown[] = [];

	for (let page = 1; page <= 20; page += 1) {
		signal?.throwIfAborted();

		const incoming = await read(page);

		if (!Array.isArray(incoming)) {
			throw new TypeError('The provider returned an invalid comment list.');
		}

		result.push(...incoming);

		if (incoming.length < 100) {
			return result;
		}
	}

	throw new Error('The review exceeds the remote discussion limit.');
}

export async function readProviderReview(request: ProviderRequest, signal?: AbortSignal): Promise<ProviderReviewData> {
	const github = request.provider === 'github';
	const metadata = await reviewCommands.metadata(request, signal);

	if (!isRecord(metadata)) {
		throw new Error('The provider returned invalid review metadata.');
	}

	const refs = github
		? {
				base: isRecord(metadata.base) ? metadata.base.sha : undefined,
				head: isRecord(metadata.head) ? metadata.head.sha : undefined,
				start: undefined,
			}
		: {
				base: isRecord(metadata.diff_refs) ? metadata.diff_refs.base_sha : undefined,
				head: isRecord(metadata.diff_refs) ? metadata.diff_refs.head_sha : undefined,
				start: isRecord(metadata.diff_refs) ? metadata.diff_refs.start_sha : undefined,
			};

	const remote: RemoteReviewIdentity = {
		provider: request.provider,
		host: request.host,
		repository: request.repository,
		number: request.number,
		baseSHA: sha(refs.base),
		headSHA: sha(refs.head),
		webURL: request.url,
		...(typeof metadata.project_id === 'number' ? { projectID: metadata.project_id } : {}),
	};

	if (!github && (!remote.projectID || !remote.startSHA)) {
		throw new Error('GitLab has not prepared complete merge request coordinates.');
	}

	const [diff, inline, general] = await Promise.all([
		reviewCommands.diff(request, signal),
		readPages(page => reviewCommands.comments(request, page, false, signal), signal),
		github ? readPages(page => reviewCommands.comments(request, page, true, signal), signal) : Promise.resolve([]),
	]);

	const comments = github
		? [...inline, ...general].flatMap(value => {
				const comment = githubComment(value);
				return comment ? [comment] : [];
			})
		: inline.flatMap(discussion => {
				if (!isRecord(discussion) || !Array.isArray(discussion.notes)) {
					return [];
				}

				return discussion.notes.flatMap(note => {
					const comment = gitlabComment(note);
					return comment ? [comment] : [];
				});
			});

	const after = await reviewCommands.metadata(request, signal);

	const currentHead = isRecord(after)
		? github
			? isRecord(after.head)
				? after.head.sha
				: undefined
			: isRecord(after.diff_refs)
				? after.diff_refs.head_sha
				: undefined
		: undefined;

	const currentBase = github
		? isRecord(after.base)
			? after.base.sha
			: undefined
		: isRecord(after.diff_refs)
			? after.diff_refs.base_sha
			: undefined;

	if (currentHead !== remote.headSHA || currentBase !== remote.baseSHA) {
		throw new Error('The request changed while its diff was loading. Refresh it again.');
	}

	return {
		title: `${github ? 'PR' : 'MR'} #${request.number} ${requiredString(metadata.title, 'a title')}`,
		description:
			typeof metadata.body === 'string'
				? metadata.body
				: typeof metadata.description === 'string'
					? metadata.description
					: undefined,
		diff,
		remote,
		comments,
	};
}

export async function listAssignedReviews(
	provider: ReviewProvider,
	host = provider === 'github' ? 'github.com' : 'gitlab.com',
	signal?: AbortSignal
): Promise<AssignedReview[]> {
	let records: unknown;

	if (provider === 'github') {
		records = await reviewCommands.githubAssigned(signal);
	} else {
		if (!reviewCommands.isGitLabHostApproved(host)) {
			throw new Error('This GitLab host is not configured.');
		}

		const user = await reviewCommands.gitlabUser(host, signal);
		if (!isRecord(user) || typeof user.id !== 'number' || !Number.isSafeInteger(user.id)) {
			throw new Error('GitLab did not return the current user identity.');
		}

		records = await reviewCommands.gitlabAssigned(host, user.id, signal);
	}

	if (!Array.isArray(records)) {
		throw new TypeError('The provider did not return a request list.');
	}

	return records.flatMap(record => {
		if (!isRecord(record) || typeof record.title !== 'string') {
			return [];
		}

		const url = record.url ?? record.web_url;

		if (typeof url !== 'string') {
			return [];
		}

		try {
			const request = parseProviderURL(url);

			return request?.provider === provider ? [{ provider, title: record.title, url }] : [];
		} catch {
			return [];
		}
	});
}
