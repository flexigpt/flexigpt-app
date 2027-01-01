import {
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import { LuEye, LuEyeOff, LuRefreshCw, LuSave, LuSquarePen, LuX } from 'react-icons/lu';

import { hostAppAPI, workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { useMediaQuery } from '@/appsdk/app/hooks/use_media_query';
import type { DiffAnchor } from '@/appsdk/app/components/diff/unified_diff';
import type { DocumentWorkspaceHandle } from '@/appsdk/app/components/tabs/document_tabs_page';
import { EdgePanel } from '@/appsdk/app/components/edgepanel/edge_panel';
import { useBottomEdgePanelOverlayTail } from '@/appsdk/app/components/edgepanel/use_edge_panel_overlay_tail';
import {
	diffPathIdentity,
	normalizeDiffAbsolutePath,
} from '@/appsdk/app/components/markdown/features/diff/diff_path_cache';
import { ModalConfirmDialog } from '@/appsdk/app/components/modal/modal_confirm_dialog';
import { DownloadButton } from '@/appsdk/app/components/patterns/download_button';
import { ResourceError } from '@/appsdk/app/components/patterns/resource_error';

import { ModelEdgePanelStatusTip } from '@/appsdk/models/components/model_edge_panel_status_tip';

import { SessionTurnState } from '@/appsdk/sessions/spec/base';
import { WorkflowActionKind } from '@/appsdk/sessions/spec/workflow';
import { scopedRuntimeActions } from '@/appsdk/sessions/lib/runtime_action_scope';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { foregroundOwner, selectedRuntimeResponse } from '@/appsdk/sessions/lib/runtime_presentation';
import { useSessionRuntimeSnapshot } from '@/appsdk/sessions/lib/session_runtime_store';
import { useSessionResponseStreamSnapshot } from '@/appsdk/sessions/hooks/use_response_stream_snapshot';
import { useSessionModelPreferencesState } from '@/appsdk/sessions/hooks/use_session_model_preferences';
import { getComposerModelStatusPresentation } from '@/appsdk/sessions/components/modelcomposer/model_status_presentation';
import { ForegroundRuntimeControls } from '@/appsdk/sessions/components/runtime/foreground_runtime_controls';

import type { AnnotationActions } from '@/codereviews/components/annotation_card';
import type { InlineReviewEdit, ReviewJump } from '@/codereviews/components/review_board';
import type { ReviewWorkbenchHandle, ReviewWorkbenchRequest } from '@/codereviews/components/review_workbench';
import type { ReviewDocument, ReviewDocumentSnapshot } from '@/codereviews/session/review_document';
import type { ReviewItem } from '@/codereviews/spec';
import { ReviewBoard } from '@/codereviews/components/review_board';
import { ReviewLauncher } from '@/codereviews/components/review_launcher';
import { ReviewOperationRecovery } from '@/codereviews/components/review_operation_recovery';
import { ReviewFilesPanel, ReviewJumpPanel } from '@/codereviews/components/review_panels';
import { ReviewSheet } from '@/codereviews/components/review_sheet';
import { ReviewWorkbench } from '@/codereviews/components/review_workbench';
import { reviewCommands } from '@/codereviews/integration/review_commands';
import { approveReviewFile, readReviewFile } from '@/codereviews/integration/review_text';
import {
	generatedFile,
	removeReviewItems,
	stageFinding,
	stageReviewEdit,
	unstageFinding,
	validReviewAnchor,
} from '@/codereviews/lib/annotations';
import { encodeReviewCheckpoint } from '@/codereviews/session/review_checkpoint';
import { REVIEW_SESSION_OWNER, reviewActionLabel } from '@/codereviews/spec';

interface ReviewWorkspaceProps {
	document: ReviewDocument;
	active: boolean;
	onStateChange: (state: ReviewDocumentSnapshot, composerDirty: boolean) => void;
}

export const ReviewWorkspace = forwardRef<DocumentWorkspaceHandle, ReviewWorkspaceProps>(function ReviewWorkspace(
	{ document, active, onStateChange },
	ref
) {
	const state = useSyncExternalStore(document.subscribe, document.getSnapshot, document.getSnapshot);

	const board = state.board;
	const session = state.session;
	const store = session.store;

	const runtime = useSessionRuntimeSnapshot(store);
	const preferences = useSessionModelPreferencesState();
	const model = getComposerModelStatusPresentation(preferences);
	const narrow = useMediaQuery('(max-width: 1050px)');

	const [left, setLeft] = useState(!narrow);
	const [right, setRight] = useState(false);
	const [bottom, setBottom] = useState(false);

	const [mode, setMode] = useState<'split' | 'unified'>(() => (narrow ? 'unified' : 'split'));

	const [single, setSingle] = useState(false);
	const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
	const [showAI, setShowAI] = useState(true);
	const [selectedPath, setSelectedPath] = useState('');

	const [collapseState, setCollapseState] = useState<{
		snapshotID: string;
		paths: Set<string>;
	}>();

	const [jump, setJump] = useState<ReviewJump>();
	const [edit, setEdit] = useState<InlineReviewEdit>();
	const [reanchor, setReanchor] = useState<ReviewItem>();
	const [sheet, setSheet] = useState(false);
	const [recoveryOpen, setRecoveryOpen] = useState(false);
	const [reloadOpen, setReloadOpen] = useState(false);
	const [approveHost, setApproveHost] = useState<string>();
	const summary = board?.reviewSummaryDraft ?? '';
	const [composerDirty, setComposerDirty] = useState(false);
	const [launcherDirty, setLauncherDirty] = useState(false);
	const [stop, setStop] = useState<string>();
	const [remove, setRemove] = useState<ReviewItem>();
	const [outdated, setOutdated] = useState<ReviewItem>();

	const composer = useRef<ReviewWorkbenchHandle>(null);
	const bottomPanel = useRef<HTMLDivElement>(null);
	const activeRef = useRef(active);

	const tail = useBottomEdgePanelOverlayTail(bottomPanel, `${active}:${bottom}:${Boolean(board)}`);

	useLayoutEffect(() => {
		activeRef.current = active;
	}, [active]);

	useEffect(() => {
		let current = true;

		queueMicrotask(() => {
			if (current) {
				void document.load();
			}
		});

		return () => {
			current = false;
		};
	}, [document]);

	useLayoutEffect(() => {
		onStateChange(state, Boolean(composerDirty || (!board && launcherDirty) || edit || summary.trim() || reanchor));
	}, [board, composerDirty, edit, launcherDirty, onStateChange, reanchor, state, summary]);

	useLayoutEffect(() => {
		if (narrow) {
			// oxlint-disable-next-line react/set-state-in-effect
			setLeft(false);
			setRight(false);
		}
	}, [narrow]);

	const path = board?.snapshot.files.some(file => file.path === selectedPath)
		? selectedPath
		: (board?.snapshot.files[0]?.path ?? '');

	const snapshotID = board?.snapshot.id ?? '';

	const initialCollapsed = new Set(
		board?.snapshot.files.filter(file => generatedFile(file.path)).map(file => file.path)
	);

	const collapsed = collapseState?.snapshotID === snapshotID ? collapseState.paths : initialCollapsed;

	const setCollapsed = (paths: Set<string>) => {
		setCollapseState({ snapshotID, paths });
	};

	const locked = Boolean(
		state.loading ||
		state.conflict ||
		state.sourceBusy ||
		state.acting ||
		board?.pendingOperation ||
		session.canRetryOriginal ||
		session.phase === 'unavailable' ||
		session.phase === 'deleted'
	);

	const openComposer = useCallback(() => {
		setBottom(true);

		if (narrow) {
			setLeft(false);
			setRight(false);
		}

		requestAnimationFrame(() => {
			if (activeRef.current) {
				composer.current?.focus();
			}
		});
	}, [narrow]);

	const prepare = useCallback(
		(request: ReviewWorkbenchRequest) => {
			openComposer();
			composer.current?.prepare(request);
		},
		[openComposer]
	);

	const selectFile = (filePath: string, itemID?: string) => {
		setSelectedPath(filePath);

		const next = new Set(collapsed);
		next.delete(filePath);
		setCollapsed(next);

		setJump(previous => ({
			path: filePath,
			itemID,
			sequence: (previous?.sequence ?? 0) + 1,
		}));

		if (narrow) {
			setLeft(false);
			setRight(false);
		}
	};

	const jumpTo = (item: ReviewItem) => {
		if (item.outdated) {
			setOutdated(item);
			return;
		}

		if (item.state === 'ai') {
			setShowAI(true);
		}

		selectFile(item.anchor.path, item.id);
	};

	const ask = (anchor: DiffAnchor, itemID?: string) => {
		prepare({
			kind: 'ask',
			path: anchor.path,
			target: { anchor, itemID },
		});
	};

	const beginReanchor = (item: ReviewItem) => {
		setOutdated(undefined);
		setSheet(false);
		setEdit(undefined);
		setReanchor(item);

		if (narrow) {
			setRight(false);
			setBottom(false);
		}
	};

	const change = (operation: () => void) => {
		try {
			operation();
		} catch (cause) {
			document.reportError(cause);
		}
	};

	const setSummary = (value: string) => {
		if (document.getSnapshot().board?.reviewSummaryDraft === value) {
			return;
		}

		change(() => {
			document.change(current => ({
				...current,
				reviewSummaryDraft: value || undefined,
			}));
		});
	};

	const actions: AnnotationActions = {
		edit: item => {
			if (edit) {
				document.reportError(new Error('Finish the current comment before editing another.'));
				return;
			}

			setEdit({ id: item.id, value: item });
		},

		stage: item => {
			change(() => {
				document.change(current => stageFinding(current, item.id));
			});
		},

		unstage: item => {
			change(() => {
				document.change(current => unstageFinding(current, item.id));
			});
		},

		remove: item => {
			if (item.state === 'ai') {
				change(() => {
					document.change(current => removeReviewItems(current, [item.id]));
				});
			} else {
				setRemove(item);
			}
		},

		ask: item => {
			ask(item.anchor, item.id);
		},

		followUp: item => {
			if (edit) {
				document.reportError(new Error('Finish the current comment first.'));
				return;
			}

			setEdit({
				id: item.id,
				followUp: true,
				value: {
					anchor: item.anchor,
					body: '',
				},
			});
		},

		reanchor: beginReanchor,
	};

	const response = selectedRuntimeResponse(runtime);
	const executionID = foregroundOwner(runtime);

	const streamMessage = response ? store?.getMessageForResponse(response.executionID, response.workItemID) : undefined;

	const stream = useSessionResponseStreamSnapshot(
		streamMessage ? store?.getStreamSourceForMessage(streamMessage.id) : undefined,
		active && session.modelBusy
	);

	const progress = session.canRetryOriginal
		? 'Delivery not confirmed'
		: state.pass && state.pass.total > 1
			? `Reviewing part ${state.pass.index}/${state.pass.total}`
			: session.busy
				? 'Sending request'
				: response?.state === SessionTurnState.Paused
					? 'Response paused'
					: session.modelBusy
						? stream.text.trim()
							? 'Responding'
							: stream.thinking.trim()
								? 'Thinking'
								: 'Reviewing changes'
						: session.awaitingExecutionID
							? 'Waiting for response'
							: undefined;

	useImperativeHandle(ref, () => ({
		focusComposer: openComposer,

		openAttachments() {
			openComposer();

			requestAnimationFrame(() => {
				if (activeRef.current) {
					composer.current?.openAttachments();
				}
			});
		},

		openTemplates() {
			openComposer();

			requestAnimationFrame(() => {
				if (activeRef.current) {
					composer.current?.openTemplates();
				}
			});
		},

		save() {
			void document.save().catch(() => undefined);
		},

		stop() {
			if (state.pass) {
				document.stopRemainingParts();
			}

			if (executionID) {
				setStop(executionID);
			}
		},

		applyDrop(payload) {
			if (!board) {
				if (state.loading) {
					return false;
				}
				const file = payload.files[0]?.fileRef;

				if (
					payload.files.length !== 1 ||
					payload.directories.length > 0 ||
					!file ||
					!/\.(?:diff|patch)$/iu.test(file.name)
				) {
					document.reportError(new Error('Open a .diff or .patch file before attaching supporting context.'));
					return true;
				}

				approveReviewFile(file.path);

				void readReviewFile(file.path)
					.then(async text => {
						const { makeReviewSnapshot } = await import('@/codereviews/integration/review_sources');

						document.openSnapshot(makeReviewSnapshot({ kind: 'patch', fileName: file.name }, text, file.name));
					})
					.catch((cause: unknown) => {
						document.reportError(cause);
					});

				return true;
			}

			const applied = composer.current?.applyDrop(payload) ?? false;

			if (applied) {
				setBottom(true);
			}

			return applied;
		},
	}));

	const error = state.error ?? session.error;
	const message = error ?? state.notice;

	const notice =
		message || session.canRetryOriginal || board?.pendingOperation ? (
			<div
				role={error ? 'alert' : 'status'}
				className={`flex min-w-0 flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
					error ? 'border-error/30 bg-error/10' : 'border-base-content/10 bg-base-100'
				}`}
			>
				<span className="min-w-0 flex-1 wrap-break-word whitespace-pre-wrap">
					{message || 'A previous review action requires confirmation.'}
				</span>

				{session.recovery && (session.canRetryOriginal || !session.busy) ? (
					<>
						<button
							type="button"
							className="btn btn-ghost btn-xs rounded-lg"
							onClick={() => {
								void document.session.checkDelivery(false);
							}}
						>
							Check delivery
						</button>

						{session.canRetryOriginal ? (
							<button
								type="button"
								className="btn btn-neutral btn-xs rounded-lg"
								onClick={() => {
									void document.session.checkDelivery(true);
								}}
							>
								Retry original
							</button>
						) : null}
					</>
				) : null}

				{board?.pendingOperation ? (
					<button
						type="button"
						className="btn btn-xs rounded-lg"
						disabled={state.acting}
						onClick={() => {
							setRecoveryOpen(true);
						}}
					>
						Check review action
					</button>
				) : null}
				{state.conflict && board ? (
					<>
						<DownloadButton
							size={13}
							label="Export local review"
							className="btn btn-xs rounded-lg"
							valueFetcher={async () => ({
								content: await encodeReviewCheckpoint(board),
								fileName: 'local-review.flexireview',
								extension: 'flexireview',
								filterDisplayName: 'Review checkpoint',
							})}
							onDownloadError={cause => {
								document.reportError(cause);
							}}
						/>

						<button
							type="button"
							className="btn btn-xs btn-warning rounded-lg"
							onClick={() => {
								setReloadOpen(true);
							}}
						>
							Reload saved review
						</button>
					</>
				) : null}
				{session.phase === 'unavailable' ? (
					<button
						type="button"
						className="btn btn-xs rounded-lg"
						onClick={() => {
							void document.retryLoad();
						}}
					>
						Retry connection
					</button>
				) : null}

				{!session.recovery && !board?.pendingOperation && !state.conflict ? (
					<button
						type="button"
						className="btn btn-ghost btn-xs btn-circle"
						aria-label="Dismiss notice"
						onClick={() => {
							document.dismissNotice();
						}}
					>
						<LuX size={14} />
					</button>
				) : null}
			</div>
		) : null;

	if (state.loading && !board) {
		return (
			<div className="flex size-full items-center justify-center">
				<output className="flex items-center gap-2 text-sm">
					<span className="loading loading-dots loading-sm" />
					Opening review
				</output>
			</div>
		);
	}

	if (
		!board &&
		(session.phase === 'deleted' || session.phase === 'unavailable' || (session.persisted && state.error))
	) {
		return (
			<div className="p-4">
				<ResourceError
					title="Review unavailable"
					error={new Error(error || 'The saved review could not be opened.')}
					onRetry={() => document.retryLoad()}
				/>
				{notice}
			</div>
		);
	}

	if (!board) {
		return (
			<div className="flex size-full min-h-0 flex-col">
				{notice}
				<div className="min-h-0 flex-1">
					<ReviewLauncher
						onOpen={snapshot => {
							document.openSnapshot(snapshot);
						}}
						onDirtyChange={setLauncherDirty}
					/>
				</div>
			</div>
		);
	}

	const aiCount = board.items.filter(item => item.state === 'ai').length;
	const stagedCount = board.items.filter(item => item.state === 'staged').length;
	const sideWidth = narrow ? 'min(20rem, 82vw)' : 'clamp(15rem, 19vw, 23rem)';

	const canRefresh = Boolean(
		board.snapshot.capabilities.refresh && !locked && !edit && !session.modelBusy && !session.busy
	);

	const refresh = async () => {
		const source = board.snapshot.source;

		try {
			if (source.kind === 'git' && !reviewCommands.isRepositoryApproved(source.root)) {
				const picked = await hostAppAPI.pickDirectoryPath();

				if (!picked) {
					return;
				}

				const expected = normalizeDiffAbsolutePath(source.root);
				const received = normalizeDiffAbsolutePath(picked);

				if (!expected || !received || diffPathIdentity(expected) !== diffPathIdentity(received)) {
					throw new Error('Select the original review repository.');
				}

				reviewCommands.approveRepository(picked);
			}

			if (source.kind === 'compare') {
				const paths = await hostAppAPI.pickFilePaths(true);

				if (paths.length !== 2) {
					throw new Error('Select both original comparison files.');
				}

				for (const expected of [source.beforePath, source.afterPath]) {
					const normalized = normalizeDiffAbsolutePath(expected);

					if (
						!normalized ||
						!paths.some(p => diffPathIdentity(normalizeDiffAbsolutePath(p)) === diffPathIdentity(normalized))
					) {
						throw new Error('Select the original comparison files.');
					}

					approveReviewFile(expected);
				}
			}

			const remote = board.snapshot.remote;

			if (remote?.provider === 'gitlab' && !reviewCommands.isGitLabHostApproved(remote.host)) {
				setApproveHost(remote.host);
				return;
			}

			await document.refresh();
		} catch (cause) {
			document.reportError(cause);
		}
	};
	return (
		<div className="relative flex size-full min-h-0 min-w-0 items-center overflow-hidden">
			<EdgePanel
				edge="left"
				mode={narrow ? 'overlay' : 'docked'}
				chromeMode="overlay"
				label="Review files"
				open={left}
				sideHeight="calc(100% - 1rem)"
				sideWidth={sideWidth}
				onOpenChange={next => {
					setLeft(next);

					if (next && narrow) {
						setRight(false);
						setBottom(false);
					}
				}}
			>
				<ReviewFilesPanel
					board={board}
					selectedPath={path}
					collapsed={collapsed}
					onSelect={selectFile}
					onToggle={filePath => {
						const next = new Set(collapsed);

						if (next.has(filePath)) {
							next.delete(filePath);
						} else {
							next.add(filePath);
						}

						setCollapsed(next);
					}}
					onCollapseAll={collapse => {
						if (edit) {
							return;
						}

						setCollapsed(new Set(collapse ? board.snapshot.files.map(file => file.path) : []));
					}}
					onSummary={() => {
						prepare({ kind: 'summary' });
					}}
				/>
			</EdgePanel>

			<div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
				<header className="app-scrollbar-thin flex min-h-11 shrink-0 items-center gap-1 overflow-x-auto px-2">
					<button
						type="button"
						className="btn btn-ghost btn-sm btn-circle"
						disabled={!canRefresh}
						title="Refresh review source"
						aria-label="Refresh review source"
						onClick={() => {
							void refresh();
						}}
					>
						<LuRefreshCw size={15} className={state.sourceBusy ? 'animate-spin' : undefined} />
					</button>

					<button
						type="button"
						className="btn btn-ghost btn-sm btn-circle"
						disabled={!state.dirty || state.saving || locked || session.modelBusy || session.busy}
						title="Save review"
						aria-label="Save review"
						onClick={() => {
							void document.save().catch(() => undefined);
						}}
					>
						{state.saving ? <span className="loading loading-spinner loading-xs" /> : <LuSave size={15} />}
					</button>

					<div className="join shrink-0">
						{(['split', 'unified'] as const).map(value => (
							<button
								type="button"
								key={value}
								className={`join-item btn btn-xs capitalize ${mode === value ? 'btn-neutral' : 'btn-ghost'}`}
								aria-pressed={mode === value}
								disabled={Boolean(edit)}
								onClick={() => {
									setMode(value);
								}}
							>
								{value}
							</button>
						))}
					</div>

					<button
						type="button"
						className="btn btn-ghost btn-xs shrink-0 rounded-lg"
						aria-pressed={single}
						disabled={Boolean(edit)}
						onClick={() => {
							setSingle(value => !value);
						}}
					>
						{single ? 'Single file' : 'All files'}
					</button>

					<button
						type="button"
						className={`btn btn-xs shrink-0 rounded-lg ${ignoreWhitespace ? 'btn-neutral' : 'btn-ghost'}`}
						aria-pressed={ignoreWhitespace}
						title="Hide whitespace-only hunks"
						onClick={() => {
							setIgnoreWhitespace(value => !value);
						}}
					>
						Ignore whitespace
					</button>

					<button
						type="button"
						className="btn btn-ghost btn-xs shrink-0 rounded-lg"
						aria-pressed={showAI}
						onClick={() => {
							setShowAI(value => !value);
						}}
					>
						{showAI ? <LuEye size={13} /> : <LuEyeOff size={13} />}
						AI ({aiCount})
					</button>

					<button
						type="button"
						className="btn btn-ghost btn-xs shrink-0 rounded-lg"
						onClick={() => {
							prepare({ kind: 'full' });
						}}
					>
						Review with AI
					</button>

					<button
						type="button"
						className="btn btn-neutral btn-sm ml-auto shrink-0 rounded-xl"
						disabled={Boolean(edit) || state.acting || Boolean(board.pendingOperation)}
						onClick={() => {
							setSheet(true);
						}}
					>
						{reviewActionLabel(board.snapshot)} ({stagedCount})
					</button>
				</header>

				{notice ? <div className="mx-2 mb-1">{notice}</div> : null}

				{state.pass && state.pass.total > 1 ? (
					<div className="bg-base-100 mx-2 mb-1 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
						<output>
							{state.pass.stopping
								? 'Stopping remaining requests'
								: `AI review part ${state.pass.index} of ${state.pass.total}`}
						</output>

						<button
							type="button"
							className="btn btn-ghost btn-xs rounded-lg"
							disabled={state.pass.stopping}
							onClick={() => {
								document.stopRemainingParts();
							}}
						>
							Stop remaining
						</button>
					</div>
				) : null}

				<div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
					<div
						className="app-scrollbar-thin size-full min-h-0 overflow-auto overscroll-contain px-2"
						style={{ paddingBottom: tail + 12 }}
					>
						<ReviewBoard
							board={board}
							mode={mode}
							single={single}
							path={path}
							collapsed={collapsed}
							showAI={showAI}
							ignoreWhitespace={ignoreWhitespace}
							locked={locked}
							edit={edit}
							jump={jump}
							reanchorID={reanchor?.id}
							actions={actions}
							onToggleFile={filePath => {
								if (edit?.value.anchor.path === filePath) {
									return;
								}

								const next = new Set(collapsed);

								if (next.has(filePath)) {
									next.delete(filePath);
								} else {
									next.add(filePath);
								}

								setCollapsed(next);
							}}
							onSelectFile={setSelectedPath}
							onSelect={anchor => {
								if (edit) {
									document.reportError(new Error('Finish the current comment first.'));
									return;
								}

								if (reanchor) {
									setEdit({
										id: reanchor.id,
										value: {
											...reanchor,
											anchor,
											suggestion: anchor.side === 'new' ? reanchor.suggestion : undefined,
										},
									});

									setReanchor(undefined);
									return;
								}

								setEdit({
									value: {
										body: '',
										anchor,
									},
								});
							}}
							onSave={value => {
								document.change(current => stageReviewEdit(current, value, edit?.id, edit?.followUp));

								setEdit(undefined);
							}}
							onCancel={() => {
								setEdit(undefined);
								setReanchor(undefined);
							}}
							onReviewFile={filePath => {
								setSelectedPath(filePath);
								prepare({ kind: 'file', path: filePath });
							}}
							onReviewHunk={(filePath, hunkID) => {
								setSelectedPath(filePath);
								prepare({ kind: 'hunk', path: filePath, hunkID });
							}}
							onAsk={anchor => {
								ask(anchor);
							}}
							onError={cause => {
								document.reportError(cause);
							}}
						/>
					</div>

					<EdgePanel
						ref={bottomPanel}
						edge="bottom"
						mode="overlay"
						chromeMode="overlay"
						label="AI review workbench"
						open={bottom}
						openLabel="Open AI workbench"
						closeLabel="Hide AI workbench"
						openIcon={<LuSquarePen />}
						maxExtent={narrow ? '75%' : '90%'}
						toggleTipOnRail
						toggleTipOpen={!bottom || Boolean(progress)}
						toggleTipClassName="bg-base-200 border-base-300 pointer-events-none max-w-[min(30rem,calc(100vw-2rem))] overflow-hidden rounded-full border px-2 py-1 shadow-xs select-none"
						toggleTip={
							<ModelEdgePanelStatusTip
								modelName={model.modelName}
								detail={model.reasoningLabel}
								status={progress}
								showActivityIndicator={
									Boolean(progress) && progress !== 'Response paused' && progress !== 'Delivery not confirmed'
								}
							/>
						}
						endActions={
							store ? (
								<ForegroundRuntimeControls
									store={store}
									owner={REVIEW_SESSION_OWNER}
									active={active}
									label="AI review"
									onError={cause => {
										document.reportError(cause);
									}}
								/>
							) : undefined
						}
						onOpenChange={next => {
							if (next) {
								openComposer();
							} else {
								setBottom(false);
							}
						}}
					>
						<ReviewWorkbench
							ref={composer}
							document={document}
							state={state}
							preferences={preferences}
							path={path}
							active={active}
							visible={bottom}
							onDirtyChange={setComposerDirty}
							onStarted={() => {
								setBottom(false);
							}}
							onReveal={() => {
								setBottom(true);
							}}
							onStageAnswer={answer => {
								const anchor = answer.target?.anchor;

								if (!anchor || edit || !validReviewAnchor(board.snapshot, anchor)) {
									document.reportError(new Error('The answer target is unavailable.'));
									return;
								}

								selectFile(anchor.path);

								setEdit({
									value: {
										anchor,
										body: answer.answer,
									},
								});

								setBottom(false);
							}}
							onUseSummary={answer => {
								setSummary(answer.answer);
								setSheet(true);
							}}
						/>
					</EdgePanel>
				</div>
			</div>

			<EdgePanel
				edge="right"
				mode={narrow ? 'overlay' : 'docked'}
				chromeMode="overlay"
				label="Review comments"
				openLabel="Open comments"
				closeLabel="Collapse comments"
				open={right}
				sideWidth={sideWidth}
				sideHeight="calc(100% - 1rem)"
				startActions={
					board.items.length > 0 ? (
						<button
							type="button"
							className="btn btn-ghost btn-sm btn-circle"
							aria-label={`Show ${board.items.length} comments`}
							onClick={() => {
								setRight(true);

								if (narrow) {
									setLeft(false);
									setBottom(false);
								}
							}}
						>
							<span className="badge badge-neutral badge-sm">{board.items.length}</span>
						</button>
					) : undefined
				}
				endActions={
					<DownloadButton
						size={15}
						aria-label="Export original diff"
						title="Export original diff"
						className="btn btn-ghost btn-sm btn-circle"
						valueFetcher={async () => ({
							content: board.snapshot.diff,
							fileName: 'review-source.diff',
							extension: 'diff',
							filterDisplayName: 'Original unified diff',
						})}
						onDownloadError={cause => {
							document.reportError(cause);
						}}
					/>
				}
				onOpenChange={next => {
					setRight(next);

					if (next && narrow) {
						setLeft(false);
						setBottom(false);
					}
				}}
			>
				<ReviewJumpPanel
					board={board}
					selectedID={jump?.itemID}
					onJump={jumpTo}
					disabled={locked}
					onDismiss={ids => {
						change(() => {
							document.change(current =>
								removeReviewItems(
									current,
									current.items.filter(item => item.state === 'ai' && ids.includes(item.id)).map(item => item.id)
								)
							);
						});
					}}
					onReanchor={beginReanchor}
				/>
			</EdgePanel>

			{active && recoveryOpen && board.pendingOperation ? (
				<ReviewOperationRecovery
					document={document}
					board={board}
					onClose={() => {
						setRecoveryOpen(false);
					}}
				/>
			) : null}

			<ModalConfirmDialog
				isOpen={active && reloadOpen}
				title="Reload the saved review?"
				message="This replaces local review changes with the current saved document. Export local changes first if you need them."
				confirmLabel="Reload"
				confirmTone="warning"
				onClose={() => {
					setReloadOpen(false);
				}}
				onConfirm={async () => {
					await document.reloadSavedReview();
					setEdit(undefined);
					setReanchor(undefined);
					setJump(undefined);
				}}
			/>

			<ModalConfirmDialog
				isOpen={active && Boolean(approveHost)}
				title="Reconnect to GitLab?"
				message={`Allow the configured GitLab CLI to access ${approveHost ?? ''}?`}
				confirmLabel="Reconnect"
				onClose={() => {
					setApproveHost(undefined);
				}}
				onConfirm={() => {
					if (approveHost) {
						reviewCommands.approveGitLabHost(approveHost);
						setApproveHost(undefined);
						void document.refresh();
					}
				}}
			/>

			{active && sheet ? (
				<ReviewSheet
					document={document}
					board={board}
					summary={summary}
					onSummaryChange={setSummary}
					onClose={() => {
						setSheet(false);
					}}
					onDraftSummary={ids => {
						setSheet(false);

						prepare({
							kind: 'staged-summary',
							selectedStagedIDs: ids,
						});
					}}
					onReanchor={beginReanchor}
				/>
			) : null}

			<ModalConfirmDialog
				isOpen={active && Boolean(remove)}
				title={remove?.state === 'sent' ? 'Remove sent item locally?' : 'Delete staged comment?'}
				message={
					remove?.state === 'sent'
						? 'This removes the local history item only. It does not change the remote discussion or undo applied code.'
						: 'The staged comment and its code suggestion will be removed.'
				}
				confirmTone="error"
				confirmLabel="Remove"
				onClose={() => {
					setRemove(undefined);
				}}
				onConfirm={() => {
					if (remove) {
						document.change(current => removeReviewItems(current, [remove.id]));
					}
				}}
			/>

			<ModalConfirmDialog
				isOpen={active && Boolean(outdated)}
				title="Outdated comment"
				message={
					outdated ? (
						<div className="space-y-3">
							<p className="text-sm whitespace-pre-wrap">{outdated.body}</p>
							<pre className="bg-base-200 max-h-48 overflow-auto rounded-xl p-2 text-xs">
								{outdated.anchor.lines.join('\n')}
							</pre>
							<p className="text-base-content/60 text-xs">The original location could not be mapped safely.</p>
						</div>
					) : undefined
				}
				confirmLabel="Select new location"
				onClose={() => {
					setOutdated(undefined);
				}}
				onConfirm={() => {
					if (outdated) {
						beginReanchor(outdated);
					}
				}}
			/>

			<ModalConfirmDialog
				isOpen={active && Boolean(stop && stop === executionID)}
				title="Stop AI review?"
				message="Existing comments and completed results will be kept."
				confirmTone="error"
				confirmLabel="Stop"
				onClose={() => {
					setStop(undefined);
				}}
				onConfirm={async () => {
					if (!stop) {
						return;
					}

					const currentStore = document.session.requireStore();
					const view = currentStore.getSnapshot();
					const execution = currentStore.getExecution(stop);

					if (
						foregroundOwner(view) !== stop ||
						!execution ||
						!scopedRuntimeActions(view, stop).some(
							action => action.kind === WorkflowActionKind.CancelExecution && action.available && !action.workItemID
						)
					) {
						throw new Error('The active review changed.');
					}

					await runRuntimeCommand(
						currentStore.sessionID,
						JSON.stringify(['cancelExecution', stop]),
						id => ({
							meta: {
								id,
								expectedExecutionRevision: execution.revision,
							},
							sessionID: currentStore.sessionID,
							executionID: execution.executionID,
						}),
						command => workflowSessionAppAPI.cancelExecution(command),
						'Stop AI review'
					);
				}}
			/>
		</div>
	);
});
