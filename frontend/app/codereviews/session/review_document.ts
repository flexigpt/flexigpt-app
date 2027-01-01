import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { AttachmentHandle } from '@/appsdk/contexts/spec/attachment';

import type { OwnedSessionState } from '@/appsdk/sessions/lib/owned_message_session';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { OwnedMessageSession, PendingInputConflict } from '@/appsdk/sessions/lib/owned_message_session';
import { foregroundOwnsInput } from '@/appsdk/sessions/lib/runtime_presentation';

import type { ReviewSubmissionOptions } from '@/codereviews/lib/protocol';
import type {
	ReviewAIAnswer,
	ReviewBoard,
	ReviewOperation,
	ReviewOperationResult,
	ReviewSnapshot,
	ReviewVerdict,
} from '@/codereviews/spec';
import { executeReviewOperation, prepareReviewOperation } from '@/codereviews/integration/review_operations';
import { openReviewSource } from '@/codereviews/integration/review_sources';
import { applyReviewOperationResult, refreshReviewBoard, validReviewAnchor } from '@/codereviews/lib/annotations';
import { buildReviewSubmission, projectReviewMessages } from '@/codereviews/lib/protocol';
import { exportReviewPatch, selectedStagedItems } from '@/codereviews/lib/review_exports';
import { planReviewPass } from '@/codereviews/lib/review_pass';
import { decodeReviewCheckpoint, encodeReviewCheckpoint } from '@/codereviews/session/review_checkpoint';
import { waitForReviewPart } from '@/codereviews/session/review_pass_execution';
import { emptyReviewBoard, NEW_REVIEW_TITLE, REVIEW_SESSION_OWNER } from '@/codereviews/spec';

export interface ReviewDocumentSnapshot {
	session: OwnedSessionState;
	board?: ReviewBoard;
	answers: ReviewAIAnswer[];
	dirty: boolean;
	loading: boolean;
	saving: boolean;
	acting: boolean;
	sourceBusy: boolean;
	revision: number;
	changeVersion: number;
	conflict?: boolean;
	pass?: {
		index: number;
		total: number;
		stopping: boolean;
	};
	error?: string;
	notice?: string;
}

interface ReviewDocumentOptions {
	sessionID?: string;
	persisted?: boolean;
	recoveryCommandID?: string;
}

export class ReviewDocument {
	public readonly session: OwnedMessageSession;

	private state: ReviewDocumentSnapshot;
	private readonly listeners = new Set<() => void>();
	private readonly unsubscribeSession: () => void;
	private unsubscribeRuntime?: () => void;
	private observedStore?: SessionRuntimeStore;
	private previousMessages?: unknown;

	private disposed = false;
	private initialized = false;
	private loading?: Promise<void>;
	private saving?: Promise<void>;
	private knownPendingID?: string;
	private writingPendingID?: string;
	private passController?: AbortController;
	private saveBlocked = false;
	private localVersion = 0;
	private sourceRequest?: AbortController;
	private saveTimer?: ReturnType<typeof setTimeout>;
	private sending = false;

	public constructor(options: ReviewDocumentOptions = {}) {
		this.session = new OwnedMessageSession({
			owner: REVIEW_SESSION_OWNER,
			newTitle: NEW_REVIEW_TITLE,
			defaultHistory: 3,
			...options,
		});

		this.state = {
			session: this.session.getSnapshot(),
			answers: [],
			dirty: false,
			loading: options.persisted === true,
			saving: false,
			acting: false,
			sourceBusy: false,
			changeVersion: 0,
			revision: 0,
		};

		this.unsubscribeSession = this.session.subscribe(() => {
			if (this.disposed) {
				return;
			}
			const previous = this.state.session;
			const session = this.session.getSnapshot();

			if (session.phase === 'deleted' || session.ownerRejected) {
				this.update({
					session,
					board: undefined,
					answers: [],
					loading: false,
				});
				return;
			}

			this.update({ session });
			this.observeRuntime(session.store);

			if (
				this.initialized &&
				this.state.dirty &&
				!session.busy &&
				!session.modelBusy &&
				!session.awaitingExecutionID &&
				(previous.modelBusy || previous.busy || previous.awaitingExecutionID) &&
				!this.saveBlocked &&
				!this.sending
			) {
				this.scheduleSave();
			}
		});
	}

	public readonly getSnapshot = (): ReviewDocumentSnapshot => this.state;

	public readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);

		return () => {
			this.listeners.delete(listener);
		};
	};

	private update(patch: Partial<ReviewDocumentSnapshot>): void {
		if (this.disposed) {
			return;
		}

		this.state = { ...this.state, ...patch };

		for (const listener of this.listeners) {
			listener();
		}
	}

	private live(): void {
		if (this.disposed) {
			throw new Error('The review tab was closed.');
		}
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}

		this.disposed = true;

		clearTimeout(this.saveTimer);
		this.sourceRequest?.abort();
		this.passController?.abort();
		this.unsubscribeRuntime?.();
		this.unsubscribeSession();
		this.session.dispose();

		this.listeners.clear();
	}

	public reportError(cause: unknown): void {
		this.update({
			error: getErrorMessage(cause, 'The review action failed.'),
			notice: undefined,
		});
	}

	public dismissNotice(): void {
		this.session.dismissError();
		this.update({ error: undefined, notice: undefined });
	}

	public rename(title: string): Promise<boolean> {
		return this.session.rename(title);
	}

	private observeRuntime(store?: SessionRuntimeStore): void {
		if (this.observedStore === store) {
			return;
		}

		this.unsubscribeRuntime?.();
		this.previousMessages = undefined;
		this.observedStore = store;

		if (!store) {
			return;
		}

		this.unsubscribeRuntime = store.subscribe(() => {
			this.checkCheckpointOwnership(store);
			this.projectMessages();
		});

		this.projectMessages();
	}

	private checkCheckpointOwnership(store: SessionRuntimeStore): void {
		if (!this.initialized || !this.state.board || this.disposed) {
			return;
		}

		const view = store.getSnapshot();

		if (!view.hydrated || view.needsResync || view.owner !== REVIEW_SESSION_OWNER) {
			return;
		}

		const current = view.pendingInputCommandID;

		if (current === this.knownPendingID || (current && current === this.writingPendingID)) {
			return;
		}

		this.saveBlocked = true;
		clearTimeout(this.saveTimer);

		this.update({
			conflict: true,
			error: 'The saved review changed in another workspace. Your local review was preserved.',
		});
	}

	private projectMessages(): void {
		const store = this.observedStore;
		const board = this.state.board;

		if (this.disposed || !store || !board || this.state.loading || this.state.acting) {
			return;
		}

		const view = store.getSnapshot();

		if (
			!view.hydrated ||
			view.owner !== REVIEW_SESSION_OWNER ||
			view.needsResync ||
			view.conversation.messages === this.previousMessages
		) {
			return;
		}

		this.previousMessages = view.conversation.messages;

		try {
			const projection = projectReviewMessages(store, board);

			if (projection.board !== board) {
				this.localVersion += 1;

				this.update({
					board: projection.board,
					answers: projection.answers,
					dirty: true,
					changeVersion: this.state.changeVersion + 1,
				});

				this.scheduleSave();
			} else {
				this.update({ answers: projection.answers });
			}
		} catch (cause) {
			this.reportError(cause);
		}
	}

	public load(): Promise<void> {
		if (this.initialized || this.disposed) {
			return Promise.resolve();
		}

		if (this.loading) {
			return this.loading;
		}

		const request = (async () => {
			try {
				await this.session.load();
				this.live();

				const session = this.session.getSnapshot();

				if (!session.persisted) {
					this.initialized = !session.recovery;
					return;
				}

				const store = this.session.requireStore();

				const view = store.getSnapshot();

				if (view.hasPendingInput && !view.pendingInput) {
					throw new Error('The saved next-turn document is not available in this Session snapshot.');
				}

				this.knownPendingID = view.pendingInputCommandID;

				if (view.pendingInput) {
					const board = decodeReviewCheckpoint(view.pendingInput.input.text ?? '');

					this.update({
						board,
						revision: view.sessionRevision,
						dirty: false,
						conflict: false,
						error: undefined,
						notice: board.pendingOperation
							? 'A previous external action requires verification.'
							: board.snapshot.notice,
					});
				} else {
					this.update({
						notice: 'This Session has no saved review source. Open a source to continue.',
					});
				}

				this.saveBlocked = false;
				this.initialized = true;
			} catch (cause) {
				if (!this.disposed) {
					if (this.session.getSnapshot().persisted) {
						this.saveBlocked = true;
						this.update({ conflict: true });
					}

					this.reportError(cause);
				}
			} finally {
				this.update({ loading: false });

				this.previousMessages = undefined;
				this.projectMessages();
			}
		})().finally(() => {
			if (this.loading === request) {
				this.loading = undefined;
			}
		});

		this.loading = request;
		return request;
	}

	public async retryLoad(): Promise<void> {
		if (this.disposed || this.loading) {
			return;
		}

		this.update({ error: undefined, loading: true });

		try {
			if (this.state.session.persisted) {
				await this.session.retryConnection();
			}

			if (!this.initialized) {
				await this.load();
			}
		} finally {
			this.update({ loading: false });
		}
	}

	public openSnapshot(snapshot: ReviewSnapshot): void {
		this.live();

		if (this.state.board || this.state.acting || this.state.loading || this.saveBlocked) {
			throw new Error('Open another tab to review a different source.');
		}

		this.initialized = true;
		this.localVersion += 1;

		this.update({
			board: emptyReviewBoard(snapshot),
			dirty: true,
			error: undefined,
			notice: snapshot.notice,
			changeVersion: this.state.changeVersion + 1,
		});

		if (this.state.session.title === NEW_REVIEW_TITLE) {
			void this.session.rename(snapshot.title);
		}

		this.scheduleSave();
	}

	public change(project: (board: ReviewBoard) => ReviewBoard): void {
		this.live();

		const board = this.state.board;

		if (
			!board ||
			this.state.loading ||
			this.state.sourceBusy ||
			this.state.acting ||
			board.pendingOperation ||
			this.state.conflict ||
			this.state.session.phase === 'deleted' ||
			this.state.session.phase === 'unavailable'
		) {
			throw new Error('This review cannot be edited at the moment.');
		}

		const next = project(board);

		if (next === board) {
			return;
		}

		this.localVersion += 1;

		this.update({
			board: next,
			dirty: true,
			error: undefined,
			notice: undefined,
			changeVersion: this.state.changeVersion + 1,
		});

		this.scheduleSave();
	}

	private scheduleSave(): void {
		clearTimeout(this.saveTimer);

		const session = this.session.getSnapshot();

		if (
			this.disposed ||
			this.state.acting ||
			this.saveBlocked ||
			this.sending ||
			session.busy ||
			session.modelBusy ||
			session.recovery ||
			session.awaitingExecutionID
		) {
			return;
		}

		this.saveTimer = setTimeout(() => {
			void this.save().catch(() => undefined);
		}, 800);
	}

	public save(): Promise<void> {
		if (this.saving) {
			return this.saving;
		}

		if (!this.state.board || !this.state.dirty || this.disposed) {
			return Promise.resolve();
		}

		if (this.saveBlocked) {
			return Promise.reject(new PendingInputConflict('Reload the saved review or export local changes.'));
		}

		clearTimeout(this.saveTimer);

		this.update({ saving: true, error: undefined });

		const request = (async () => {
			try {
				const store = await this.session.create();

				this.live();

				while (this.state.dirty) {
					const board = this.state.board;

					if (!board || this.session.requireStore() !== store) {
						throw new Error('The review Session changed.');
					}

					const version = this.localVersion;
					const expected = this.knownPendingID;
					const text = await encodeReviewCheckpoint(board);

					this.live();

					if (this.saveBlocked || this.session.requireStore() !== store) {
						throw new PendingInputConflict('The saved review changed while preparing the save.');
					}

					if (foregroundOwnsInput(store.getSnapshot())) {
						throw new Error('The review will be saved after the active response finishes.');
					}

					const commandID = getUUIDv7();
					this.writingPendingID = commandID;

					try {
						const saved = await this.session.savePreparedInput({ text }, { commandID: expected }, commandID);

						this.live();

						if (store.getSnapshot().pendingInputCommandID !== saved.commandID) {
							throw new PendingInputConflict('Another workspace replaced the saved review.');
						}

						this.knownPendingID = saved.commandID;

						this.update({
							revision: saved.sessionRevision,
							dirty: version !== this.localVersion,
							changeVersion: this.state.changeVersion + 1,
						});
					} catch (cause) {
						// A committed write can precede the local wait timeout.
						// Exact command identity is sufficient evidence of ownership.
						if (store.getSnapshot().pendingInputCommandID === commandID) {
							this.knownPendingID = commandID;

							this.update({
								revision: store.getSnapshot().sessionRevision,
								dirty: version !== this.localVersion,
							});
						} else {
							throw cause;
						}
					} finally {
						this.writingPendingID = undefined;
					}
				}
			} catch (cause) {
				if (cause instanceof PendingInputConflict) {
					this.saveBlocked = true;
					this.update({ conflict: true });
				}

				this.reportError(cause);
				throw cause;
			} finally {
				this.update({ saving: false });
			}
		})().finally(() => {
			if (this.saving === request) {
				this.saving = undefined;
			}
		});

		this.saving = request;

		return request;
	}

	public async reloadSavedReview(): Promise<void> {
		if (this.disposed || this.state.acting || this.saving || this.sending || this.state.session.recovery) {
			throw new Error('Finish the current action first.');
		}

		clearTimeout(this.saveTimer);

		await this.session.retryConnection();

		const view = this.session.requireStore().getSnapshot();
		const pending = view.pendingInput;

		if (!pending || pending.commandID !== view.pendingInputCommandID) {
			throw new Error('The saved review is unavailable.');
		}

		const board = decodeReviewCheckpoint(pending.input.text ?? '');

		this.knownPendingID = pending.commandID;
		this.localVersion += 1;
		this.saveBlocked = false;
		this.previousMessages = undefined;

		this.update({
			board,
			revision: view.sessionRevision,
			dirty: false,
			conflict: false,
			error: undefined,
			notice: 'The saved review was loaded.',
			changeVersion: this.state.changeVersion + 1,
		});

		this.projectMessages();
	}

	public stopRemainingParts(): void {
		const pass = this.state.pass;

		if (pass) {
			this.update({
				pass: { ...pass, stopping: true },
				notice: 'Stopping remaining requests. An already admitted response may still finish.',
			});
		}

		this.passController?.abort();
	}

	public async refresh(): Promise<void> {
		const board = this.state.board;

		if (
			!board ||
			!board.snapshot.capabilities.refresh ||
			this.state.sourceBusy ||
			this.state.acting ||
			board.pendingOperation ||
			this.state.session.modelBusy ||
			this.state.session.busy ||
			this.sending
		) {
			return;
		}

		const controller = new AbortController();
		this.sourceRequest?.abort();
		this.sourceRequest = controller;

		this.update({ sourceBusy: true, error: undefined });

		try {
			const snapshot = await openReviewSource(
				board.snapshot.source,
				controller.signal,
				board.snapshot.source.kind === 'url' && !board.snapshot.remote
			);

			this.live();
			controller.signal.throwIfAborted();

			if (this.state.board !== board) {
				throw new Error('The review changed during refresh.');
			}

			const next = refreshReviewBoard(board, snapshot);
			const outdated = next.items.filter(item => item.outdated).length;

			this.localVersion += 1;

			this.update({
				board: next,
				dirty: true,
				changeVersion: this.state.changeVersion + 1,
				notice: outdated ? `Source refreshed. ${outdated} comments require re-anchoring.` : 'Source refreshed.',
			});

			this.previousMessages = undefined;
			this.projectMessages();
			this.scheduleSave();
		} catch (cause) {
			if (!controller.signal.aborted) {
				this.reportError(cause);
			}
		} finally {
			if (this.sourceRequest === controller) {
				this.sourceRequest = undefined;
				this.update({ sourceBusy: false });
			}
		}
	}

	public async send(options: Omit<ReviewSubmissionOptions, 'board'>): Promise<string> {
		const board = this.state.board;
		const session = this.session.getSnapshot();

		if (
			!board ||
			this.sending ||
			this.state.sourceBusy ||
			this.state.conflict ||
			this.saveBlocked ||
			this.state.acting ||
			board.pendingOperation ||
			session.busy ||
			session.modelBusy ||
			session.recovery ||
			session.awaitingExecutionID
		) {
			throw new Error('Finish the current review action first.');
		}

		this.sending = true;
		const controller = new AbortController();
		this.passController = controller;
		try {
			const plan = planReviewPass({
				board,
				model: options.model,
				kind: options.kind,
				path: options.path,
				hunkID: options.hunkID,
				request: options.request,
			});

			await this.save();

			this.live();

			if (this.state.board?.snapshot.id !== board.snapshot.id) {
				throw new Error('The review source changed before submission.');
			}

			let lastExecutionID = '';
			let handles: AttachmentHandle[] = [];

			for (const planned of plan) {
				this.live();
				controller.signal.throwIfAborted();
				if (this.state.board?.snapshot.id !== board.snapshot.id || this.saveBlocked) {
					throw new Error('The review changed before the next AI part.');
				}

				this.update({
					pass: {
						index: planned.part.index,
						total: planned.part.total,
						stopping: false,
					},
				});

				const submission = buildReviewSubmission({
					...options,
					board,
					planned,
					attachments: planned.part.index === 1 ? options.attachments : [],
					handles: planned.part.index === 1 ? [] : handles,
				});

				lastExecutionID = await this.session.submit(submission.message, submission.configuration, {
					commandID: this.knownPendingID,
				});

				const store = this.session.requireStore();

				this.observeRuntime(store);

				const completed = await waitForReviewPart(store, lastExecutionID, controller.signal);

				if (planned.part.index === 1) {
					handles = completed.handles;

					if (plan.length > 1 && options.attachments.length > 0 && handles.length === 0) {
						throw new Error(
							'The first part completed, but captured attachment handles are unavailable for later parts.'
						);
					}
				}

				this.previousMessages = undefined;
				this.projectMessages();

				const answer = this.state.answers.find(item => item.id === completed.messageID);

				if (!answer) {
					throw new Error('The completed response has not been associated with its review request.');
				}

				await this.save();

				if (answer.error && !this.state.board?.projectedMessageIDs.includes(answer.id)) {
					throw new Error(answer.error);
				}
			}

			if (plan.length > 1) {
				this.update({ notice: `Completed all ${plan.length} AI review parts.` });
			}

			return lastExecutionID;
		} catch (cause) {
			this.reportError(
				controller.signal.aborted
					? new Error('Remaining review parts were stopped. Completed results were kept.')
					: cause
			);
			throw cause;
		} finally {
			this.sending = false;
			this.passController = undefined;
			this.update({ pass: undefined });

			if (this.state.dirty) {
				this.scheduleSave();
			}
		}
	}

	private async recordOperationResult(result: ReviewOperationResult): Promise<void> {
		const board = this.state.board;

		if (!board) {
			throw new Error('The review is unavailable.');
		}

		const next = applyReviewOperationResult(board, result);

		this.localVersion += 1;

		this.update({
			board: next,
			dirty: true,
			notice: result.message ?? `${result.confirmed.length} items completed. ${result.failures.length} items failed.`,
			error: result.uncertain
				? 'The external action has an uncertain outcome. Check its delivery before retrying.'
				: result.failures.length > 0
					? result.failures.map(item => item.message).join('\n')
					: undefined,
			changeVersion: this.state.changeVersion + 1,
		});

		const externalError = this.state.error;
		await this.save();
		this.update({ error: externalError });
	}

	public async act(
		kind: ReviewOperation['kind'],
		selectedIDs: string[],
		summary?: string,
		verdict?: ReviewVerdict
	): Promise<void> {
		const board = this.state.board;

		if (
			!board ||
			this.saveBlocked ||
			this.sending ||
			this.state.acting ||
			this.state.sourceBusy ||
			board.pendingOperation ||
			this.state.session.busy ||
			this.state.session.modelBusy ||
			this.state.session.awaitingExecutionID ||
			this.state.session.recovery
		) {
			throw new Error('This review action is not available.');
		}

		if (
			(kind === 'publish' && !board.snapshot.capabilities.publish) ||
			(kind === 'apply' && !board.snapshot.capabilities.apply)
		) {
			throw new Error('The source does not support this action.');
		}

		const items = selectedStagedItems(board, selectedIDs).filter(
			item => kind !== 'apply' || item.suggestion !== undefined
		);

		if (items.length === 0) {
			throw new Error(
				kind === 'apply' ? 'Select at least one staged code suggestion.' : 'Select at least one staged comment.'
			);
		}

		if (items.some(item => item.outdated || !validReviewAnchor(board.snapshot, item.anchor))) {
			throw new Error('Re-anchor outdated comments before proceeding.');
		}

		if (kind === 'apply') {
			exportReviewPatch(
				board,
				items.map(item => item.id)
			);
		}

		if (verdict === 'pending' && board.snapshot.remote?.provider !== 'github') {
			throw new Error('Pending reviews are supported only by GitHub.');
		}

		const operation: ReviewOperation = {
			id: getUUIDv7(),
			kind,
			snapshotID: board.snapshot.id,
			itemIDs: items.map(item => item.id),
			summary: kind === 'publish' ? summary?.trim() || undefined : undefined,
			verdict: kind === 'publish' ? (verdict ?? 'comment') : undefined,
			createdAt: new Date().toISOString(),
			phase: 'prepared',
			confirmedItemIDs: [],
			dispatchedItemIDs: [],
		};

		this.update({ acting: true, error: undefined });

		try {
			await this.save();
			this.live();

			if (this.state.board !== board) {
				throw new Error('The review changed. Open the review sheet again.');
			}

			const prepared = await prepareReviewOperation(board, operation);

			this.live();

			if (this.state.board !== board || this.saveBlocked) {
				throw new Error('The review changed while preparing the external action.');
			}

			this.localVersion += 1;

			this.update({
				board: { ...board, pendingOperation: operation },
				dirty: true,
			});

			await this.save();

			const assertCurrent = () => {
				this.live();

				const store = this.session.requireStore();

				if (
					this.saveBlocked ||
					this.state.board?.pendingOperation?.id !== operation.id ||
					this.state.board.snapshot.id !== operation.snapshotID ||
					store.getSnapshot().pendingInputCommandID !== this.knownPendingID
				) {
					throw new Error('The active review action changed.');
				}
			};

			const result = await executeReviewOperation(board, operation, prepared, {
				assertCurrent,
				checkpoint: async progress => {
					assertCurrent();

					const current = this.state.board;

					if (!current) {
						throw new Error('The review is unavailable.');
					}

					const projected = applyReviewOperationResult(
						{ ...current, pendingOperation: progress.operation },
						{
							operationID: operation.id,
							confirmed: progress.confirmed,
							failures: [],
							uncertain: true,
						}
					);

					this.localVersion += 1;

					this.update({
						board: { ...projected, pendingOperation: progress.operation },
						dirty: true,
					});

					await this.save();
				},
			});

			this.live();

			await this.recordOperationResult(result);
		} catch (cause) {
			this.reportError(cause);
			throw cause;
		} finally {
			this.update({ acting: false });
			this.previousMessages = undefined;
			this.projectMessages();
		}
	}

	public async resolveOperation(operationID: string, confirmedIDs: string[]): Promise<void> {
		const board = this.state.board;
		const operation = board?.pendingOperation;

		if (!board || !operation || operation.id !== operationID || this.state.acting) {
			throw new Error('The pending review action changed.');
		}

		const permitted = new Set(operation.dispatchedItemIDs);

		if (confirmedIDs.some(id => !permitted.has(id))) {
			throw new Error('An undispatched comment cannot be marked as confirmed.');
		}

		this.update({ acting: true });

		try {
			this.session.requireStore();

			await this.recordOperationResult({
				operationID,
				confirmed: [...new Set(confirmedIDs)].map(itemID => ({
					itemID,
					delivery: operation.kind === 'apply' ? 'applied' : operation.verdict === 'pending' ? 'pending' : 'published',
				})),
				failures: [],
				uncertain: false,
				message: 'External action verification saved. Unconfirmed items remain staged.',
			});
		} catch (cause) {
			this.reportError(cause);
			throw cause;
		} finally {
			this.update({ acting: false });
			this.previousMessages = undefined;
			this.projectMessages();
		}
	}
}
