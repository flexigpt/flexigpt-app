import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';

import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import { UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { WorkflowSessionCommandError } from '@/appsdk/sessions/lib/workflow_session_commands';
import type { DeletionLifecycleObserver } from '@/appsdk/sessions/components/search/deletion_lifecycle_observer';
import type { SessionSearchSource } from '@/appsdk/sessions/components/search/session_search_source';
import type { SessionSearchConfig } from '@/appsdk/sessions/components/search/session_search_types';
import { createDeletionLifecycleObserver } from '@/appsdk/sessions/components/search/deletion_lifecycle_observer';

/**
 * This is a lifetime limit for local observation, not a command timeout.
 *
 * The backend command can continue after this interval.
 */
const DELETION_OBSERVATION_MS = 15_000;

interface UseSessionDeletionArgs {
	config: SessionSearchConfig;
	source: SessionSearchSource;
	openSessionIds: ReadonlySet<SessionID>;
	onDeleted?: (sessionID: SessionID) => void;
}

interface DeletionTarget {
	item: SessionListItem;
	retry: boolean;
}

interface BackgroundDeletion {
	token: symbol;
	sessionID: SessionID;
	title: string;
	observer?: DeletionLifecycleObserver;
	timer?: ReturnType<typeof setTimeout>;
	uncertainMessage?: string;
}

interface DeletionNotice {
	token: symbol;
	message: string;
	error: boolean;
}

function releaseDeletion(job: BackgroundDeletion): void {
	if (job.timer !== undefined) {
		clearTimeout(job.timer);
		job.timer = undefined;
	}

	job.observer?.dispose();
	job.observer = undefined;
}

/**
 * Confirmation is a foreground interaction.
 * The deletion command and its bounded lifecycle observation are not.
 *
 * No UI dismissal cancels or replays a backend command.
 */
export function useSessionDeletion({ config, source, openSessionIds, onDeleted }: UseSessionDeletionArgs) {
	const jobs = useRef(new Map<SessionID, BackgroundDeletion>());

	const retryIDs = useRef(new Map<SessionID, string>());

	const selected = useRef<DeletionTarget | undefined>(undefined);

	const [dialog, setDialog] = useState<DeletionTarget>();

	const [notice, setNotice] = useState<DeletionNotice>();

	const [pendingIDs, setPendingIDs] = useState<ReadonlySet<SessionID>>(() => new Set());

	const callbacks = useRef({ config, onDeleted });

	useLayoutEffect(() => {
		callbacks.current = { config, onDeleted };
	}, [config, onDeleted]);

	useEffect(() => {
		const currentJobs = jobs.current;
		const currentRetryIDs = retryIDs.current;

		return () => {
			selected.current = undefined;

			for (const job of currentJobs.values()) {
				releaseDeletion(job);
			}

			currentJobs.clear();
			currentRetryIDs.clear();
		};
	}, []);

	const canDelete = useCallback(
		(item: SessionListItem) =>
			item.owner === config.owner &&
			!openSessionIds.has(item.id) &&
			!pendingIDs.has(item.id) &&
			!source.isDeleted(item.id) &&
			(config.canDelete?.(item) ?? true),
		[config, openSessionIds, pendingIDs, source]
	);

	const askDelete = useCallback(
		(item: SessionListItem) => {
			if (!canDelete(item) || jobs.current.has(item.id)) {
				return;
			}

			const target: DeletionTarget = {
				item,
				retry: retryIDs.current.has(item.id),
			};

			selected.current = target;
			setDialog(target);
		},
		[canDelete]
	);

	const dismiss = useCallback(() => {
		// This is strictly a local dismissal.
		// It must never wait for a request or lifecycle observer.
		selected.current = undefined;
		setDialog(undefined);
	}, []);

	const dismissNotice = useCallback(() => {
		// Forget the visual status. An already attached observer may
		// still process a terminal event within its bounded lifetime.
		// It cannot recreate a dismissed notice.
		setNotice(undefined);
	}, []);

	const isCurrent = useCallback((job: BackgroundDeletion) => jobs.current.get(job.sessionID) === job, []);

	const finish = useCallback(
		(job: BackgroundDeletion, error?: string) => {
			if (!isCurrent(job)) {
				return;
			}

			jobs.current.delete(job.sessionID);
			releaseDeletion(job);

			setPendingIDs(previous => {
				if (!previous.has(job.sessionID)) {
					return previous;
				}

				const next = new Set(previous);
				next.delete(job.sessionID);
				return next;
			});

			setNotice(previous => {
				if (previous?.token !== job.token) {
					return previous;
				}

				return error
					? {
							token: job.token,
							message: error,
							error: true,
						}
					: undefined;
			});
		},
		[isCurrent]
	);

	const startDeletion = useCallback(
		(item: SessionListItem) => {
			if (jobs.current.has(item.id) || !canDelete(item)) {
				return;
			}

			const sessionID = item.id;

			const job: BackgroundDeletion = {
				token: Symbol(sessionID),
				sessionID,
				title: config.getTitle(item.title),
			};

			jobs.current.set(sessionID, job);

			setPendingIDs(previous => new Set([...previous, sessionID]));

			setNotice({
				token: job.token,
				message: `Deleting "${job.title}"…`,
				error: false,
			});

			const uncertainMessage = `Deletion of "${job.title}" could not be confirmed.`;

			job.timer = setTimeout(() => {
				if (!isCurrent(job)) {
					return;
				}

				// Stop local observation. Do not infer success, issue
				// another command, or start a polling loop.
				finish(job, job.uncertainMessage ?? uncertainMessage);
			}, DELETION_OBSERVATION_MS);

			try {
				const observer = createDeletionLifecycleObserver({
					sessionID,

					onState: lifecycle => {
						if (!isCurrent(job)) {
							return;
						}

						const closing = lifecycle.closing;

						if (lifecycle.state === UnifiedSessionReadState.Closing && closing?.retryable) {
							const retryID = closing.retryCommandID ?? closing.commandID;

							retryIDs.current.set(sessionID, retryID);

							finish(job, closing.failure?.message || `Deletion of "${job.title}" needs another attempt.`);

							return;
						}

						if (lifecycle.state === UnifiedSessionReadState.Closing && closing?.failure) {
							job.uncertainMessage = closing.failure.message;
							return;
						}

						if (lifecycle.state === UnifiedSessionReadState.Unavailable) {
							job.uncertainMessage = lifecycle.message || uncertainMessage;
						}
					},

					onDeleted: () => {
						if (!isCurrent(job)) {
							return;
						}

						retryIDs.current.delete(sessionID);

						// Terminal lifecycle evidence, not a command
						// receipt, is the authority for removing a result.
						source.removeSession(sessionID);

						finish(job);

						try {
							callbacks.current.onDeleted?.(sessionID);
						} catch (error: unknown) {
							callbacks.current.config.onError?.('delete', error, sessionID);
						}
					},

					onUncertain: message => {
						if (isCurrent(job)) {
							job.uncertainMessage = message;
						}
					},
				});

				// A synchronous terminal callback during registration
				// must not leave an observer attached.
				if (!isCurrent(job)) {
					observer.dispose();
					return;
				}

				job.observer = observer;
			} catch (error: unknown) {
				finish(job, getErrorMessage(error, 'Deletion could not be started.'));

				callbacks.current.config.onError?.('delete', error, sessionID);
				return;
			}

			const retryID = retryIDs.current.get(sessionID);

			callbacks.current.config.onDeleteAttempt?.(sessionID);

			// Fire and forget from the UI's perspective.
			//
			// runRuntimeCommand retains the original command identity if
			// the transport outcome is ambiguous.
			void runRuntimeCommand(
				sessionID,
				retryID ? `delete:${retryID}` : 'delete',
				id => ({
					meta: { id: retryID ?? id },
					sessionID,
				}),
				command => workflowSessionAppAPI.deleteSession(command),
				config.labels.delete
			)
				.then(() => {
					if (!isCurrent(job)) {
						return;
					}

					// One narrow reconciliation read. No polling and
					// no complete Session hydration.
					return job.observer?.recover('Deletion command receipt was received');
				})
				.catch((error: unknown) => {
					if (!isCurrent(job)) {
						return;
					}

					const rejected =
						error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;

					if (rejected) {
						finish(job, getErrorMessage(error, `"${job.title}" could not be deleted.`));
					} else {
						// A transport failure does not prove that the
						// backend failed to delete the Session.
						job.uncertainMessage = uncertainMessage;

						void job.observer?.recover('Deletion command outcome is uncertain');
					}

					callbacks.current.config.onError?.('delete', error, sessionID);
				});
		},
		[canDelete, config, finish, isCurrent, source]
	);

	const confirm = useCallback((): void => {
		const target = selected.current;

		// Release the confirmation UI unconditionally.
		// This callback deliberately does not return a Promise.
		dismiss();

		if (!target || !canDelete(target.item)) {
			return;
		}

		startDeletion(target.item);
	}, [canDelete, dismiss, startDeletion]);

	return {
		dialog,
		notice,
		canDelete,
		askDelete,
		dismiss,
		dismissNotice,
		confirm,
	};
}
