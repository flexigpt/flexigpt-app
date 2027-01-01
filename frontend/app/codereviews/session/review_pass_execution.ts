import { raceWithAbortSignal } from '@/appsdk/app/lib/async_utils';

import type { AttachmentHandle } from '@/appsdk/contexts/spec/attachment';

import { Status } from '@/appsdk/models/spec/inference';

import { SessionMessageRole } from '@/appsdk/sessions/spec/base';
import { WorkflowExecutionState } from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { waitForRuntimeValue } from '@/appsdk/sessions/lib/runtime_commands';
import { foregroundOwnsInput } from '@/appsdk/sessions/lib/runtime_presentation';

import { REVIEW_SESSION_OWNER } from '@/codereviews/spec';

export interface CompletedReviewPart {
	messageID: string;
	handles: AttachmentHandle[];
}

export async function waitForReviewPart(
	store: SessionRuntimeStore,
	executionID: string,
	signal: AbortSignal
): Promise<CompletedReviewPart> {
	signal.throwIfAborted();

	const result = waitForRuntimeValue(
		store,
		view => {
			if (view.owner !== REVIEW_SESSION_OWNER) {
				throw new Error('The review Session owner changed.');
			}

			const execution = view.executions.find(value => value.executionID === executionID);

			if (!execution) {
				return undefined;
			}

			if (execution.state === WorkflowExecutionState.Cancelled) {
				throw new Error('The review pass was stopped.');
			}

			if (execution.state === WorkflowExecutionState.Failed) {
				throw new Error(execution.outcome?.error?.message || execution.outcome?.message || 'An AI review part failed.');
			}

			if (execution.state !== WorkflowExecutionState.Completed || foregroundOwnsInput(view)) {
				return undefined;
			}

			const messages = view.conversation.messages.filter(
				message => store.getExecutionIDForMessage(message.id) === executionID
			);

			const assistant = messages.findLast(message => {
				const raw = store.getRawConversationMessage(message.id);

				return (
					raw?.role === SessionMessageRole.Assistant &&
					raw.text?.trim() &&
					message.status === Status.Completed &&
					(raw.status === undefined || raw.status === String(Status.Completed)) &&
					!raw.error &&
					!message.error &&
					!store.isResponseBusyForMessage(message.id)
				);
			});

			const user = messages.find(
				message => store.getRawConversationMessage(message.id)?.role === SessionMessageRole.User
			);

			if (!assistant || !user) {
				return undefined;
			}

			const rawUser = store.getRawConversationMessage(user.id);

			if (!rawUser) {
				return undefined;
			}

			return {
				messageID: assistant.id,
				handles: structuredClone(rawUser.attachments ?? []),
			};
		},
		'the completed AI review part',
		20 * 60_000
	);

	return raceWithAbortSignal(result, signal);
}
