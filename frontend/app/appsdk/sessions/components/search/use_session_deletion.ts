import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { DeletionLifecycleObserver } from '@/appsdk/sessions/components/search/deletion_lifecycle_observer';
import type { SessionSearchSource } from '@/appsdk/sessions/components/search/session_search_source';
import type { SessionSearchConfig } from '@/appsdk/sessions/components/search/session_search_types';
import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type { SessionClosing } from '@/appsdk/sessions/spec/workflow';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { createDeletionLifecycleObserver } from '@/appsdk/sessions/components/search/deletion_lifecycle_observer';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { runtimeClosingMessage } from '@/appsdk/sessions/lib/runtime_presentation';
import { WorkflowSessionCommandError } from '@/appsdk/sessions/lib/workflow_session_commands';
import { UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';

interface DeletionJob {
	item: SessionListItem;
	observer?: DeletionLifecycleObserver;
	closing?: SessionClosing;
	busy: boolean;
	accepted: boolean;
	error?: string;
}

interface DeletionDialogState {
	item: SessionListItem;
	busy: boolean;
	error?: string;
	message?: string;
	checkOnly: boolean;
	retry: boolean;
}

interface UseSessionDeletionArgs {
	config: SessionSearchConfig;
	source: SessionSearchSource;
	openSessionIds: ReadonlySet<SessionID>;
	onDeleted?: (sessionID: SessionID) => void;
}

function projectDialog(job: DeletionJob): DeletionDialogState {
	const error = job.error ?? job.closing?.failure?.message;
	const retry = job.closing?.retryable === true;

	return {
		item: job.item,
		busy: job.busy,
		error,
		retry,
		checkOnly: !retry && (job.accepted || job.closing !== undefined),
		message:
			runtimeClosingMessage(job.closing) ??
			(job.accepted ? 'Deletion was accepted. Waiting for cleanup to finish.' : undefined),
	};
}

export function useSessionDeletion({ config, source, openSessionIds, onDeleted }: UseSessionDeletionArgs) {
	const jobs = useRef(new Map<SessionID, DeletionJob>());
	const selected = useRef<SessionID | undefined>(undefined);
	const [dialog, setDialog] = useState<DeletionDialogState>();

	const callbacks = useRef({ config, onDeleted });

	useLayoutEffect(() => {
		callbacks.current = { config, onDeleted };
	}, [config, onDeleted]);

	useEffect(() => {
		const currentJobs = jobs.current;

		return () => {
			selected.current = undefined;

			for (const job of currentJobs.values()) {
				job.observer?.dispose();
			}

			currentJobs.clear();
		};
	}, []);

	const canDelete = useCallback(
		(item: SessionListItem) =>
			item.owner === config.owner &&
			!openSessionIds.has(item.id) &&
			!source.isDeleted(item.id) &&
			(config.canDelete?.(item) ?? true),
		[config, openSessionIds, source]
	);

	const publish = useCallback((job: DeletionJob) => {
		if (selected.current === job.item.id && jobs.current.get(job.item.id) === job) {
			setDialog(projectDialog(job));
		}
	}, []);

	const askDelete = useCallback(
		(item: SessionListItem) => {
			if (!canDelete(item)) {
				return;
			}

			let job = jobs.current.get(item.id);

			if (!job) {
				job = {
					item,
					busy: false,
					accepted: false,
				};

				jobs.current.set(item.id, job);
			} else {
				job.item = item;
			}

			selected.current = item.id;
			setDialog(projectDialog(job));
		},
		[canDelete]
	);

	const dismiss = useCallback(() => {
		const id = selected.current;
		const job = id ? jobs.current.get(id) : undefined;

		if (job?.busy) {
			return;
		}

		if (id && job && !job.observer) {
			jobs.current.delete(id);
		}

		selected.current = undefined;
		setDialog(undefined);
	}, []);

	const observe = useCallback(
		(job: DeletionJob) => {
			if (job.observer) {
				return job.observer;
			}

			const sessionID = job.item.id;

			const current = () => jobs.current.get(sessionID) === job;

			const observer = createDeletionLifecycleObserver({
				sessionID,

				onState: lifecycle => {
					if (!current()) {
						return;
					}

					if (lifecycle.state === UnifiedSessionReadState.Closing) {
						job.closing = lifecycle.closing;
						job.accepted = true;
						job.error = lifecycle.closing?.failure?.message;
					} else if (lifecycle.state === UnifiedSessionReadState.Available) {
						job.closing = undefined;

						if (job.accepted) {
							job.error = undefined;
						}
					} else if (lifecycle.state === UnifiedSessionReadState.Unavailable) {
						job.error = lifecycle.message || 'Deletion status is unavailable.';
					}

					publish(job);
				},

				onDeleted: () => {
					if (!current()) {
						return;
					}

					source.removeSession(sessionID);

					job.observer?.dispose();
					jobs.current.delete(sessionID);

					if (selected.current === sessionID) {
						selected.current = undefined;
						setDialog(undefined);
					}

					callbacks.current.onDeleted?.(sessionID);
				},

				onUncertain: message => {
					if (current()) {
						job.error = message;
						publish(job);
					}
				},
			});

			if (!current()) {
				observer.dispose();
				return undefined;
			}

			job.observer = observer;
			return observer;
		},
		[publish, source]
	);

	const confirm = useCallback(async () => {
		const sessionID = selected.current;
		const job = sessionID ? jobs.current.get(sessionID) : undefined;

		if (!sessionID || !job || job.busy || source.isDeleted(sessionID)) {
			return;
		}

		const current = () => jobs.current.get(sessionID) === job;

		const checkOnly = projectDialog(job).checkOnly;

		if (!checkOnly && !canDelete(job.item)) {
			job.error = 'Close the open Session before deleting it.';
			publish(job);
			return;
		}

		job.busy = true;
		job.error = undefined;
		publish(job);

		try {
			// The observer must be attached first. SessionDeleted may arrive
			// before the backend returns the command receipt.
			const observer = observe(job);

			if (!observer || !current()) {
				return;
			}

			if (checkOnly) {
				await observer.recover('Checking deletion status');
				return;
			}

			const closing = job.closing;

			if (closing && !closing.retryable) {
				return;
			}

			const retryID = closing?.retryCommandID ?? closing?.commandID;

			callbacks.current.config.onDeleteAttempt?.(sessionID);

			await runRuntimeCommand(
				sessionID,
				retryID ? `delete:${retryID}` : 'delete',
				id => ({
					meta: { id: retryID ?? id },
					sessionID,
				}),
				command => workflowSessionAppAPI.deleteSession(command),
				config.labels.delete
			);

			if (!current()) {
				return;
			}

			job.accepted = true;

			// A receipt confirms admission, not terminal deletion.
			await observer.recover('Deletion command receipt was received');
		} catch (error: unknown) {
			if (!current()) {
				return;
			}

			callbacks.current.config.onError?.('delete', error, sessionID);

			job.error = getErrorMessage(error, 'Deletion failed.');

			const rejected =
				error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;

			if (rejected && !job.closing) {
				job.accepted = false;
				job.observer?.dispose();
				job.observer = undefined;
			} else {
				await job.observer?.recover('Deletion command outcome is uncertain');
			}
		} finally {
			if (current()) {
				job.busy = false;
				publish(job);
			}
		}
	}, [canDelete, config.labels.delete, observe, publish, source]);

	return {
		dialog,
		canDelete,
		askDelete,
		dismiss,
		confirm,
	};
}
