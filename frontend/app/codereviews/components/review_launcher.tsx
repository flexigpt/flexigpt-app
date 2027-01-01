import { useEffect, useRef, useState } from 'react';
import { LuFileDiff, LuFolderOpen, LuGitBranch, LuLink, LuRefreshCw, LuUpload } from 'react-icons/lu';

import { hostAppAPI } from '@/appsdk/app/spec/appapi';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { validateUrlForInput } from '@/appsdk/app/lib/url_utils';
import { SourceCodeEditor } from '@/appsdk/app/components/codeeditor/source_code_editor';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';

import type { AssignedReview } from '@/codereviews/integration/provider_sources';
import type { GitReviewMode, ReviewProvider, ReviewSnapshot } from '@/codereviews/spec';
import { ReviewIntegrations } from '@/codereviews/components/review_integrations';
import { listAssignedReviews, parseProviderURL } from '@/codereviews/integration/provider_sources';
import { reviewCommands } from '@/codereviews/integration/review_commands';
import { useReviewIntegrations } from '@/codereviews/integration/review_integrations';
import { importReviewFile, openReviewSource, pastedReview } from '@/codereviews/integration/review_sources';
import { approveReviewFile } from '@/codereviews/integration/review_text';

interface ReviewLauncherProps {
	onOpen: (snapshot: ReviewSnapshot) => void;
	onDirtyChange: (dirty: boolean) => void;
}

type LauncherMode = 'url' | 'git' | 'file';

const modes: Array<{ value: LauncherMode; label: string }> = [
	{ value: 'url', label: 'PR / MR / URL' },
	{ value: 'git', label: 'Local Git' },
	{ value: 'file', label: 'File / Paste' },
];

export function ReviewLauncher({ onOpen, onDirtyChange }: ReviewLauncherProps) {
	const [mode, setMode] = useState<LauncherMode>('url');
	const [url, setURL] = useState('');
	const [root, setRoot] = useState('');
	const [gitMode, setGitMode] = useState<GitReviewMode>('unstaged');
	const [base, setBase] = useState('main');
	const [head, setHead] = useState('HEAD');
	const [patch, setPatch] = useState('');
	const [before, setBefore] = useState('');
	const [after, setAfter] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [assigned, setAssigned] = useState<AssignedReview[]>([]);
	const [fallback, setFallback] = useState<string>();
	const [gitlabHost, setGitlabHost] = useState('gitlab.com');
	const [pendingHost, setPendingHost] = useState<string>();

	const fileInput = useRef<HTMLInputElement>(null);
	const current = useRef<AbortController | null>(null);
	const integrations = useReviewIntegrations(gitlabHost);

	const gitAvailable = integrations.statuses.find(item => item.cli === 'git')?.installed;

	useEffect(() => {
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent react-you-might-not-need-an-effect/no-pass-live-state-to-parent
		onDirtyChange(Boolean(url.trim() || root || patch.trim() || before || after));
	}, [after, before, onDirtyChange, patch, root, url]);

	useEffect(() => {
		return () => {
			current.current?.abort();
		};
	}, []);

	const run = async (operation: (signal: AbortSignal) => Promise<void>) => {
		if (current.current) {
			return;
		}

		const controller = new AbortController();
		current.current = controller;

		setBusy(true);
		setError('');
		setFallback(undefined);

		try {
			await operation(controller.signal);
		} catch (cause) {
			if (!controller.signal.aborted) {
				setError(getErrorMessage(cause, 'The review source could not be opened.'));
			}
		} finally {
			if (current.current === controller) {
				current.current = null;
				setBusy(false);
			}
		}
	};

	const openURL = (value: string, publicOnly = false) => {
		void run(async signal => {
			const result = validateUrlForInput(value);

			if (result.error || !result.normalized) {
				throw new Error(result.error || 'Enter a review URL.');
			}

			const normalized = result.normalized;
			const parsed = new URL(normalized);

			if (
				!publicOnly &&
				parsed.protocol === 'https:' &&
				/\/-\/merge_requests\/\d+\/?$/u.test(parsed.pathname) &&
				!reviewCommands.isGitLabHostApproved(parsed.hostname)
			) {
				setURL(normalized);
				setPendingHost(parsed.hostname);
				return;
			}

			try {
				const snapshot = await openReviewSource({ kind: 'url', url: normalized }, signal, publicOnly);

				signal.throwIfAborted();
				onOpen(snapshot);
			} catch (cause) {
				if (!signal.aborted && !publicOnly && parseProviderURL(normalized)) {
					setFallback(normalized);
				}

				throw cause;
			}
		});
	};

	const importFile = (file: File) => {
		void run(async signal => {
			const snapshot = await importReviewFile(file);

			signal.throwIfAborted();
			onOpen(snapshot);
		});
	};

	const assignedReviews = (provider: ReviewProvider) => {
		void run(async signal => {
			const values = await listAssignedReviews(provider, provider === 'gitlab' ? gitlabHost : 'github.com', signal);

			signal.throwIfAborted();
			setAssigned(values);
		});
	};

	const pick = (setter: (path: string) => void) => {
		void run(async signal => {
			const paths = await hostAppAPI.pickFilePaths(false);

			signal.throwIfAborted();

			if (paths[0]) {
				approveReviewFile(paths[0]);
				setter(paths[0]);
			}
		});
	};

	return (
		<div className="app-scrollbar-thin flex size-full min-h-0 overflow-auto p-4">
			<section className="bg-base-100 border-base-content/10 m-auto w-full max-w-3xl rounded-2xl border p-5">
				<header className="mb-5">
					<div className="flex items-center gap-2">
						<LuFileDiff size={20} />
						<h1 className="text-lg font-semibold">Open a code review</h1>
					</div>

					<p className="text-base-content/60 mt-1 text-sm">
						Read changes, stage comments, or ask AI for a second review.
					</p>
				</header>

				<nav className="bg-base-200 mb-4 flex gap-1 rounded-xl p-1" aria-label="Review source">
					{modes.map(item => (
						<button
							key={item.value}
							type="button"
							aria-pressed={mode === item.value}
							disabled={busy}
							className={`btn btn-sm flex-1 rounded-lg border-0 shadow-none ${
								mode === item.value ? 'bg-base-100' : 'btn-ghost'
							}`}
							onClick={() => {
								setMode(item.value);
								setError('');
								setFallback(undefined);
							}}
						>
							{item.label}
						</button>
					))}
				</nav>

				<fieldset disabled={busy} className="space-y-4 border-0 p-0">
					{mode === 'url' ? (
						<>
							<form
								className="flex gap-2"
								onSubmit={event => {
									event.preventDefault();
									openURL(url);
								}}
							>
								<input
									className="input flex-1 rounded-xl"
									aria-label="Pull request, merge request or diff URL"
									value={url}
									autoComplete="off"
									spellCheck={false}
									placeholder="GitHub PR, GitLab MR, .diff or .patch URL"
									onChange={event => {
										setURL(event.currentTarget.value);
									}}
								/>

								<button type="submit" className="btn btn-primary rounded-xl" disabled={!url.trim()}>
									<LuLink size={15} />
									Open
								</button>
							</form>

							<ReviewIntegrations host={gitlabHost} />

							{integrations.checked ? (
								<div className="space-y-2">
									<div className="flex flex-wrap items-center justify-between gap-2">
										<h2 className="text-sm font-medium">Awaiting your review</h2>

										<div className="flex gap-1">
											{(['github', 'gitlab'] as const).map(provider => (
												<button
													key={provider}
													type="button"
													className="btn btn-ghost btn-xs rounded-lg"
													onClick={() => {
														assignedReviews(provider);
													}}
													disabled={
														!integrations.statuses.some(
															status =>
																status.cli === (provider === 'github' ? 'gh' : 'glab') && status.authenticated === true
														)
													}
												>
													<LuRefreshCw size={12} />
													{provider === 'github' ? 'GitHub' : 'GitLab'}
												</button>
											))}
										</div>
									</div>

									<div className="app-scrollbar-thin max-h-64 space-y-1 overflow-auto">
										{assigned.map(item => (
											<button
												key={item.url}
												type="button"
												className="hover:bg-base-200 block w-full rounded-xl p-2 text-left"
												onClick={() => {
													openURL(item.url);
												}}
											>
												<span className="block truncate text-sm">{item.title}</span>
												<span className="text-base-content/60 block truncate text-xs">{item.url}</span>
											</button>
										))}
									</div>
								</div>
							) : null}
						</>
					) : null}

					{mode === 'git' ? (
						<>
							<ReviewIntegrations host={gitlabHost} />

							<p className="text-base-content/60 text-xs">
								Select a trusted repository root. Git configuration belongs to that repository.
							</p>

							<div className="flex items-center gap-2">
								<button
									type="button"
									className="btn rounded-xl"
									onClick={() => {
										void run(async signal => {
											const path = await hostAppAPI.pickDirectoryPath();

											signal.throwIfAborted();

											if (path) {
												reviewCommands.approveRepository(path);
												setRoot(path);
											}
										});
									}}
								>
									<LuFolderOpen size={15} />
									Repository
								</button>

								<span className="min-w-0 flex-1 truncate font-mono text-xs" title={root}>
									{root || 'Choose a local repository'}
								</span>
							</div>

							<label className="block space-y-1">
								<span className="text-xs font-medium">Comparison</span>

								<select
									className="select w-full rounded-xl"
									value={gitMode}
									onChange={event => {
										setGitMode(event.currentTarget.value as GitReviewMode);
									}}
								>
									<option value="unstaged">Unstaged changes</option>
									<option value="staged">Staged changes</option>
									<option value="branch">Branch vs Base</option>
									<option value="range">Commit Range</option>
								</select>
							</label>

							{gitMode === 'branch' || gitMode === 'range' ? (
								<div className="grid gap-2 sm:grid-cols-2">
									<input
										className="input w-full rounded-xl"
										aria-label="Base revision"
										value={base}
										onChange={event => {
											setBase(event.currentTarget.value);
										}}
									/>

									<input
										className="input w-full rounded-xl"
										aria-label="Head revision"
										value={head}
										onChange={event => {
											setHead(event.currentTarget.value);
										}}
									/>
								</div>
							) : null}

							<button
								type="button"
								className="btn btn-primary rounded-xl"
								disabled={!root || gitAvailable === false}
								onClick={() => {
									void run(async signal => {
										const snapshot = await openReviewSource(
											{
												kind: 'git',
												root,
												mode: gitMode,
												base,
												head,
											},
											signal
										);

										signal.throwIfAborted();
										onOpen(snapshot);
									});
								}}
							>
								<LuGitBranch size={15} />
								Open changes
							</button>

							{gitAvailable === false ? (
								<p className="text-warning text-xs"> Install Git or make it available to the desktop application.</p>
							) : null}
						</>
					) : null}

					{mode === 'file' ? (
						<>
							<div
								className="border-base-content/20 rounded-xl border border-dashed p-4 text-center"
								onDragOver={event => {
									event.preventDefault();
								}}
								onDrop={event => {
									event.preventDefault();
									event.stopPropagation();

									const file = event.dataTransfer.files[0];

									if (file) {
										importFile(file);
									}
								}}
							>
								<button
									type="button"
									className="btn btn-sm rounded-xl"
									onClick={() => {
										fileInput.current?.click();
									}}
								>
									<LuUpload size={15} />
									Open .diff or .patch
								</button>

								<p className="text-base-content/60 mt-2 text-xs">Drop a unified diff here, or paste it below.</p>

								<input
									ref={fileInput}
									type="file"
									accept=".diff,.patch"
									className="hidden"
									onChange={event => {
										const file = event.currentTarget.files?.[0];

										event.currentTarget.value = '';

										if (file) {
											importFile(file);
										}
									}}
								/>
							</div>

							<div className="h-52 overflow-hidden rounded-xl">
								<SourceCodeEditor value={patch} onChange={setPatch} readOnly={busy} ariaLabel="Pasted unified diff" />
							</div>

							<button
								type="button"
								className="btn btn-primary rounded-xl"
								disabled={!patch.trim()}
								onClick={() => {
									void run(async () => {
										onOpen(pastedReview(patch));
									});
								}}
							>
								Review pasted diff
							</button>

							<div className="border-base-content/10 space-y-2 border-t pt-4">
								<h2 className="text-sm font-medium">Compare two local files</h2>

								<div className="flex flex-wrap gap-2">
									<button
										type="button"
										className="btn btn-sm max-w-full rounded-xl"
										title={before}
										onClick={() => {
											pick(setBefore);
										}}
									>
										<span className="max-w-52 truncate">{before || 'Original file'}</span>
									</button>

									<button
										type="button"
										className="btn btn-sm max-w-full rounded-xl"
										title={after}
										onClick={() => {
											pick(setAfter);
										}}
									>
										<span className="max-w-52 truncate">{after || 'Modified file'}</span>
									</button>

									<button
										type="button"
										className="btn btn-sm btn-primary rounded-xl"
										disabled={!before || !after || before === after}
										onClick={() => {
											void run(async signal => {
												const snapshot = await openReviewSource(
													{
														kind: 'compare',
														beforePath: before,
														afterPath: after,
													},
													signal
												);

												signal.throwIfAborted();
												onOpen(snapshot);
											});
										}}
									>
										Compare
									</button>
								</div>
							</div>
						</>
					) : null}
				</fieldset>

				{busy ? (
					<output className="text-base-content/60 mt-4 flex items-center gap-2 text-xs">
						<span className="loading loading-dots loading-sm" />
						Opening review source
					</output>
				) : null}

				{error ? (
					<div role="alert" className="alert alert-warning mt-4 rounded-xl text-sm">
						<span>{error}</span>

						{fallback ? (
							<button
								type="button"
								className="btn btn-xs rounded-lg"
								onClick={() => {
									openURL(fallback, true);
								}}
							>
								Open public diff
							</button>
						) : null}
					</div>
				) : null}
			</section>

			<ModalConfirmDialog
				isOpen={Boolean(pendingHost)}
				title="Use this GitLab host?"
				message={
					`Allow the configured GitLab CLI to access ${pendingHost ?? ''} ` +
					'for this application run? Authentication remains in the CLI.'
				}
				confirmLabel="Use GitLab host"
				onClose={() => {
					setPendingHost(undefined);
				}}
				onConfirm={() => {
					if (pendingHost) {
						reviewCommands.approveGitLabHost(pendingHost);
						setGitlabHost(pendingHost);
						setPendingHost(undefined);
						setAssigned([]);
						openURL(url);
					}
				}}
			/>
		</div>
	);
}
