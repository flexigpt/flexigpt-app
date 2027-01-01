import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { isRecord } from '@/appsdk/app/lib/obj_utils';
import { normalizeDiffAbsolutePath } from '@/appsdk/app/components/markdown/features/diff/diff_path_cache';

import type { ShellCommandExecResult } from '@/appsdk/host/spec/shell_command';
import { ShellName } from '@/appsdk/host/spec/shell_command';

import type { RemoteReviewIdentity, ReviewProvider, ReviewSource } from '@/codereviews/spec';

type GitSource = Extract<ReviewSource, { kind: 'git' }>;

export type ReviewCLI = 'git' | 'gh' | 'glab';

export interface ReviewCLIStatus {
	cli: ReviewCLI;
	installed: boolean;
	authenticated?: boolean;
	version?: string;
	message?: string;
}

export interface ReviewProviderAddress {
	provider: ReviewProvider;
	host: string;
	repository: string;
	number: number;
}

interface CommandSpec {
	command: string;
	workDir?: string;
	env?: Record<string, string>;
}

const trustedGitLabHosts = new Set(['gitlab.com']);
const approvedRoots = new Set<string>();

const MAX_ARGUMENT_LENGTH = 256;
const MAX_BODY_BYTES = 24 * 1024;

const GIT_OPTIONS = [
	'git',
	'--no-pager',
	'-c',
	'color.ui=false',
	'-c',
	'core.quotePath=false',
	'-c',
	'core.fsmonitor=false',
	'-c',
	'core.untrackedCache=false',
].join(' ');

const GIT_DIFF = [
	GIT_OPTIONS,
	'diff',
	'--no-ext-diff',
	'--no-textconv',
	'--no-color',
	'--ignore-submodules=all',
	'--find-renames',
	'--src-prefix=a/',
	'--dst-prefix=b/',
].join(' ');

const VERSION_COMMANDS: Record<ReviewCLI, string> = {
	git: 'git --version',
	gh: 'gh --version',
	glab: 'glab --version',
};

const environment = Object.freeze({
	GIT_TERMINAL_PROMPT: '0',
	GH_PROMPT_DISABLED: '1',
	GIT_OPTIONAL_LOCKS: '0',
	NO_COLOR: '1',
	CLICOLOR: '0',
});

function validHost(value: string): string {
	const host = value.trim().toLowerCase();

	if (
		host.length > 253 ||
		!host.includes('.') ||
		host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
	) {
		throw new Error('Invalid provider hostname.');
	}

	return host;
}

function checkAddress(value: ReviewProviderAddress): void {
	const host = validHost(value.host);

	if (value.provider === 'github') {
		if (host !== 'github.com') {
			throw new Error('This GitHub host is not enabled.');
		}
	} else if (value.provider === 'gitlab') {
		if (!trustedGitLabHosts.has(host)) {
			throw new Error('Approve this GitLab host before accessing it.');
		}
	} else {
		throw new Error('Unsupported review provider.');
	}

	const parts = value.repository.split('/');

	if (
		value.repository.length > 1024 ||
		parts.length < 2 ||
		(value.provider === 'github' && parts.length !== 2) ||
		parts.some(part => !/^[a-z0-9_][a-z0-9_.-]*$/iu.test(part) || part === '.' || part === '..') ||
		!Number.isSafeInteger(value.number) ||
		value.number < 1
	) {
		throw new Error('The repository or request identity is invalid.');
	}
}

function revision(value: string | undefined): string {
	const name = value?.trim() ?? '';

	if (
		name.length > MAX_ARGUMENT_LENGTH ||
		!/^[a-z0-9_][a-z0-9_./-]*$/iu.test(name) ||
		name.includes('..') ||
		name.includes('//') ||
		name.endsWith('/') ||
		name.endsWith('.')
	) {
		throw new Error('Use a literal branch name, tag, or commit identity.');
	}

	return name;
}

function commitSHA(value: string): string {
	if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(value)) {
		throw new Error('The commit identity is invalid.');
	}

	return value;
}

function pageNumber(value: number): number {
	if (!Number.isSafeInteger(value) || value < 1 || value > 100) {
		throw new Error('The requested provider page is invalid.');
	}

	return value;
}

function numberID(value: number): number {
	if (!Number.isSafeInteger(value) || value < 1) {
		throw new Error('The provider identity is invalid.');
	}

	return value;
}

function quoteEndpoint(endpoint: string): string {
	if (
		endpoint.length > 8192 ||
		!/^[a-z0-9_./?=&%+-]+$/iu.test(endpoint) ||
		endpoint.includes('..') ||
		endpoint.startsWith('-')
	) {
		throw new Error('The provider endpoint is invalid.');
	}

	return `"${endpoint}"`;
}

async function providerReadSpec(
	address: ReviewProviderAddress,
	endpoint: string,
	header = '',
	signal?: AbortSignal
): Promise<CommandSpec> {
	const prefix = providerPrefix(address);

	quoteEndpoint(endpoint);

	if (!endpoint.includes('%')) {
		return {
			command: `${prefix} --method GET ${quoteEndpoint(endpoint)}${header}`,
		};
	}

	const version = await execute(
		{
			command: VERSION_COMMANDS[address.provider === 'github' ? 'gh' : 'glab'],
		},
		signal
	);

	const argument =
		version.shell === ShellName.ShellNameCmd
			? '"%FLEXIGPT_REVIEW_ENDPOINT%"'
			: version.shell === ShellName.ShellNamePwsh || version.shell === ShellName.ShellNamePowershell
				? '"$env:FLEXIGPT_REVIEW_ENDPOINT"'
				: '"$FLEXIGPT_REVIEW_ENDPOINT"';

	return {
		command: `${prefix} --method GET ${argument}${header}`,
		env: { FLEXIGPT_REVIEW_ENDPOINT: endpoint },
	};
}

function providerPrefix(address: ReviewProviderAddress): string {
	checkAddress(address);

	return address.provider === 'github'
		? 'gh api --hostname github.com'
		: `glab api --hostname ${validHost(address.host)}`;
}

function githubPath(address: ReviewProviderAddress): string {
	checkAddress(address);

	if (address.provider !== 'github') {
		throw new Error('A GitHub request is required.');
	}

	return `repos/${address.repository}/pulls/${address.number}`;
}

function gitlabPath(address: ReviewProviderAddress, projectID?: number): string {
	checkAddress(address);

	if (address.provider !== 'gitlab') {
		throw new Error('A GitLab request is required.');
	}

	const project = projectID === undefined ? encodeURIComponent(address.repository) : String(numberID(projectID));

	return `projects/${project}/merge_requests/${address.number}`;
}

async function execute(spec: CommandSpec, signal?: AbortSignal): Promise<ShellCommandExecResult> {
	signal?.throwIfAborted();

	const output = await hostAppAPI.shellCommand({
		shell: ShellName.ShellNameAuto,
		executeParallel: false,
		commands: [spec.command],
		...(spec.workDir ? { workDir: spec.workDir } : {}),
		env: {
			...environment,
			...spec.env,
		},
	});

	signal?.throwIfAborted();

	const result = output.results?.[0];

	if (!result || output.results?.length !== 1) {
		throw new Error('The shell did not return exactly one process result.');
	}

	if (result.timedOut) {
		throw new Error('The CLI operation timed out.');
	}

	if (result.stdoutTruncated || result.stderrTruncated) {
		throw new Error('The CLI response was truncated. The result was not accepted.');
	}

	if (
		typeof result.stdout !== 'string' ||
		typeof result.stderr !== 'string' ||
		!Number.isSafeInteger(result.exitCode)
	) {
		throw new TypeError('The CLI returned an invalid process result.');
	}

	return result;
}

async function read(spec: CommandSpec, signal?: AbortSignal): Promise<string> {
	const result = await execute(spec, signal);

	if (result.exitCode !== 0) {
		throw new Error(
			`The CLI request failed with exit code ${result.exitCode}. Check the integration and source permissions.`
		);
	}

	return result.stdout;
}

async function json(spec: CommandSpec, signal?: AbortSignal): Promise<unknown> {
	const text = await read(spec, signal);

	try {
		return JSON.parse(text) as unknown;
	} catch {
		throw new Error('The provider did not return a complete JSON response.');
	}
}

function repositoryRoot(root: string): string {
	const normalized = normalizeDiffAbsolutePath(root);

	if (!normalized || !approvedRoots.has(normalized)) {
		throw new Error('Select and approve the local repository before reading it.');
	}

	return normalized;
}

function diffCommand(source: GitSource, context: number): CommandSpec {
	if (!Number.isSafeInteger(context) || context < 0 || context > 2000) {
		throw new Error('Invalid Git context size.');
	}

	const root = repositoryRoot(source.root);

	let comparison = '';

	switch (source.mode) {
		case 'unstaged':
			break;

		case 'staged':
			comparison = ' --cached';
			break;

		case 'branch':
			comparison = ` ${revision(source.base)}...${revision(source.head)}`;
			break;

		case 'range':
			comparison = ` ${revision(source.base)} ${revision(source.head)}`;
			break;

		default:
			throw new Error('Unsupported Git comparison mode.');
	}

	return {
		command: `${GIT_DIFF} --unified=${context}${comparison} --`,
		workDir: root,
	};
}

function asciiJSON(value: unknown): string {
	const encoded = JSON.stringify(value);

	if (!encoded) {
		throw new Error('The provider request is empty.');
	}

	const result = encoded.replaceAll(/[^\u0020-\u007E]/gu, character =>
		character
			.split('')
			.map(unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
			.join('')
	);

	if (result.length > MAX_BODY_BYTES) {
		throw new Error('The provider request exceeds the safe shell input size. Publish fewer selected comments.');
	}

	return result;
}

/**
 * JSON remains environment data. No review content is concatenated into
 * the command source.
 */
function inputPrefix(shell: ShellName): string {
	switch (shell) {
		case ShellName.ShellNameBash:
		case ShellName.ShellNameZsh:
		case ShellName.ShellNameSh:
		case ShellName.ShellNameDash:
		case ShellName.ShellNameKsh:
		case ShellName.ShellNameFish:
			return `printf '%s' "$FLEXIGPT_REVIEW_BODY" | `;

		case ShellName.ShellNamePwsh:
		case ShellName.ShellNamePowershell:
			return `$env:FLEXIGPT_REVIEW_BODY | `;

		case ShellName.ShellNameCmd:
			return `powershell.exe -NoProfile -NonInteractive -Command "[Console]::Write([Environment]::GetEnvironmentVariable('FLEXIGPT_REVIEW_BODY'))" | `;

		default:
			throw new Error('The automatic shell did not identify a supported input transport.');
	}
}

async function post(address: ReviewProviderAddress, endpoint: string, body: unknown): Promise<unknown> {
	const cli = address.provider === 'github' ? 'gh' : 'glab';
	const localprobe = await execute({ command: VERSION_COMMANDS[cli] });

	if (localprobe.exitCode !== 0) {
		throw new Error('The provider CLI is unavailable.');
	}

	const prefix = providerPrefix(address);
	const input = inputPrefix(localprobe.shell);
	const data = asciiJSON(body);

	const result = await execute({
		command: `${input}${prefix} --method POST ${quoteEndpoint(endpoint)} --input - -H "Content-Type: application/json"`,
		env: {
			FLEXIGPT_REVIEW_BODY: data,
		},
	});

	if (result.exitCode !== 0) {
		throw new Error('The provider did not confirm the submitted review action.');
	}

	try {
		return JSON.parse(result.stdout) as unknown;
	} catch {
		throw new Error('The provider write returned no verifiable JSON receipt.');
	}
}

async function probe(cli: ReviewCLI, gitlabHost = 'gitlab.com', signal?: AbortSignal): Promise<ReviewCLIStatus> {
	if (!Object.hasOwn(VERSION_COMMANDS, cli)) {
		throw new Error('Unknown CLI.');
	}

	const host = validHost(gitlabHost);

	if (cli === 'glab' && !trustedGitLabHosts.has(host)) {
		throw new Error('This GitLab host is not approved.');
	}

	try {
		const version = await execute({ command: VERSION_COMMANDS[cli] }, signal);

		if (version.exitCode !== 0) {
			return {
				cli,
				installed: false,
				message: 'Not found or not executable',
			};
		}

		const label = version.stdout.split(/\r?\n/u)[0]?.trim().slice(0, 100);

		if (cli === 'git') {
			return { cli, installed: true, version: label };
		}

		try {
			const auth = await execute(
				{
					command: cli === 'gh' ? 'gh auth status --hostname github.com' : `glab auth status --hostname ${host}`,
				},
				signal
			);

			return {
				cli,
				installed: true,
				version: label,
				authenticated: auth.exitCode === 0,
				message: auth.exitCode === 0 ? undefined : 'Sign in or check CLI configuration',
			};
		} catch {
			signal?.throwIfAborted();

			return {
				cli,
				installed: true,
				version: label,
				authenticated: false,
				message: 'Authentication could not be verified',
			};
		}
	} catch {
		signal?.throwIfAborted();

		return {
			cli,
			installed: false,
			message: 'Availability could not be verified',
		};
	}
}

function remoteFilePath(path: string): string {
	if (
		!path ||
		path.length > 4096 ||
		/[\u0000-\u001F\u007F\\]/u.test(path) ||
		path.split('/').some(part => !part || part === '.' || part === '..')
	) {
		throw new Error('Invalid provider file path.');
	}

	return path
		.split('/')
		.map(part =>
			encodeURIComponent(part).replaceAll(
				/[!'()*]/gu,
				character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
			)
		)
		.join('/');
}

/**
 * Only these application operations can reach the host shell.
 * This module exports neither raw command execution nor arbitrary endpoints.
 */
export const reviewCommands = Object.freeze({
	probe,

	approveGitLabHost(value: string) {
		trustedGitLabHosts.add(validHost(value));
	},

	isGitLabHostApproved(value: string): boolean {
		return trustedGitLabHosts.has(validHost(value));
	},

	approveRepository(root: string) {
		const normalized = normalizeDiffAbsolutePath(root);

		if (!normalized) {
			throw new Error('Select an absolute repository directory.');
		}

		approvedRoots.add(normalized);
	},

	isRepositoryApproved(root: string): boolean {
		return approvedRoots.has(normalizeDiffAbsolutePath(root));
	},

	async gitDiff(source: GitSource, signal?: AbortSignal, context = 3) {
		const root = repositoryRoot(source.root);

		const prefix = await read(
			{
				command: `${GIT_OPTIONS} rev-parse --show-prefix`,
				workDir: root,
			},
			signal
		);

		if (prefix.trim()) {
			throw new Error('Select the repository root, not a subdirectory.');
		}

		return read(diffCommand(source, context), signal);
	},

	async metadata(address: ReviewProviderAddress, signal?: AbortSignal) {
		const endpoint = address.provider === 'github' ? githubPath(address) : gitlabPath(address);

		const result = await json(await providerReadSpec(address, endpoint, '', signal), signal);

		if (!isRecord(result)) {
			throw new Error('Invalid provider metadata.');
		}

		return result;
	},

	async diff(address: ReviewProviderAddress, signal?: AbortSignal) {
		const github = address.provider === 'github';

		const endpoint = github ? githubPath(address) : `${gitlabPath(address)}/raw_diffs`;

		const header = github ? ' -H "Accept: application/vnd.github.diff"' : '';

		return read(await providerReadSpec(address, endpoint, header, signal), signal);
	},

	async comments(address: ReviewProviderAddress, page: number, general: boolean, signal?: AbortSignal) {
		checkAddress(address);

		const endpoint =
			address.provider === 'github'
				? general
					? `repos/${address.repository}/issues/${address.number}/comments`
					: `${githubPath(address)}/comments`
				: `${gitlabPath(address)}/discussions`;

		const path = `${endpoint}?per_page=100&page=${pageNumber(page)}`;

		return json(await providerReadSpec(address, path, '', signal), signal);
	},

	githubAssigned(signal?: AbortSignal) {
		return json(
			{
				command: 'gh search prs --review-requested=@me --state=open --limit=50 --json title,url',
			},
			signal
		);
	},

	gitlabUser(host: string, signal?: AbortSignal) {
		const selected = validHost(host);

		if (!trustedGitLabHosts.has(selected)) {
			throw new Error('Approve this GitLab host first.');
		}

		return json(
			{
				command: `glab api --hostname ${selected} --method GET user`,
			},
			signal
		);
	},

	gitlabAssigned(host: string, userID: number, signal?: AbortSignal) {
		const selected = validHost(host);

		if (!trustedGitLabHosts.has(selected)) {
			throw new Error('Approve this GitLab host first.');
		}

		const endpoint = `merge_requests?scope=all&state=opened&reviewer_id=${numberID(userID)}&per_page=50`;

		return json(
			{
				command: `glab api --hostname ${selected} --method GET ${quoteEndpoint(endpoint)}`,
			},
			signal
		);
	},

	async file(remote: RemoteReviewIdentity, path: string, side: 'old' | 'new', signal?: AbortSignal) {
		checkAddress(remote);

		const ref = commitSHA(side === 'old' ? remote.baseSHA : remote.headSHA);
		const encoded = remoteFilePath(path);

		const endpoint =
			remote.provider === 'github'
				? `repos/${remote.repository}/contents/${encoded}?ref=${ref}`
				: `projects/${numberID(remote.projectID ?? 0)}/repository/files/${encoded.replaceAll('/', '%2F')}/raw?ref=${ref}`;

		const header = remote.provider === 'github' ? ' -H "Accept: application/vnd.github.raw+json"' : '';

		return read(await providerReadSpec(remote, endpoint, header, signal), signal);
	},

	githubPublish(remote: RemoteReviewIdentity, body: unknown) {
		return post(remote, `${githubPath(remote)}/reviews`, body);
	},

	gitlabDiscussion(remote: RemoteReviewIdentity, body: unknown) {
		return post(remote, `${gitlabPath(remote, remote.projectID)}/discussions`, body);
	},

	gitlabNote(remote: RemoteReviewIdentity, body: unknown) {
		return post(remote, `${gitlabPath(remote, remote.projectID)}/notes`, body);
	},

	gitlabApprove(remote: RemoteReviewIdentity) {
		return post(remote, `${gitlabPath(remote, remote.projectID)}/approve`, {
			sha: commitSHA(remote.headSHA),
		});
	},
});
