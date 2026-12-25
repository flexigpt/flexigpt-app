import { useCallback } from 'react';

import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type { WorkflowResponsePresentation, WorkflowResponseTarget } from '@/appsdk/sessions/workflow';
import type { SessionRuntimeStore, SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { RoleEnum, Status } from '@/appsdk/models/inference';
import { SessionTurnState } from '@/appsdk/sessions/base';
import { ChatMessage } from '@/chats/messages/message';
import { getRuntimeResponseComposerState } from '@/chats/workflowsession/runtime_presentation';

interface WorkflowTurnActivityProps {
	store: SessionRuntimeStore;
	runtime: SessionRuntimeView;
	response: WorkflowResponsePresentation;
	onTogglePause?: (target: WorkflowResponseTarget) => void;
	onStop?: (target: WorkflowResponseTarget) => void;
	onContinue?: (target: WorkflowResponseTarget) => void;
}

export function WorkflowTurnActivity({
	store,
	runtime,
	response,
	onTogglePause,
	onStop,
	onContinue,
}: WorkflowTurnActivityProps) {
	const target = {
		sessionID: runtime.sessionID,
		executionID: response.executionID,
		workItemID: response.workItemID,
	};
	const state = getRuntimeResponseComposerState(runtime, response);
	const recorded = store.getMessageForResponse(response.executionID, response.workItemID);
	const message: UIConversationMessage = recorded ?? {
		id: response.messageID ?? `response-details:${response.executionID}:${response.workItemID}`,
		createdAt: '',
		role: RoleEnum.Assistant,
		status:
			response.state === SessionTurnState.Failed
				? Status.Failed
				: response.state === SessionTurnState.Cancelled
					? Status.Cancelled
					: Status.Completed,
		uiContent: response.text ?? '',
		uiReasoningContents: response.thinking
			? [{ id: 'response-details-thinking', role: RoleEnum.Assistant, thinking: [response.thinking] }]
			: undefined,
		error: response.error,
	};
	const busy = recorded ? store.isResponseBusyForMessage(recorded.id) : false;
	const operationFactsRequest = recorded ? store.getResponseOperationFactsRequestForMessage(message.id) : undefined;
	const loadOperationFacts = useCallback(async () => {
		const request = store.getResponseOperationFactsRequestForMessage(message.id);
		if (!request) {
			return undefined;
		}

		const cached = store.getResponseOperationFacts(request);
		if (cached) {
			return cached.operation;
		}

		const facts = await workflowSessionAppAPI.getWorkflowResponseOperationFacts(request);
		store.applyResponseOperationFacts(facts);
		return facts.operation;
	}, [message.id, store]);

	return (
		<section className="mt-3 min-w-0 space-y-2" aria-label="Participant response">
			{state.isActive ? (
				<div className="border-base-content/10 flex flex-wrap gap-2 rounded-xl border p-2">
					{onTogglePause ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs rounded-lg"
							onClick={() => {
								onTogglePause(target);
							}}
						>
							{response.state === SessionTurnState.Paused ? 'Resume response' : 'Pause response'}
						</button>
					) : null}
					{onStop ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs text-error rounded-lg"
							onClick={() => {
								onStop(target);
							}}
						>
							Stop response
						</button>
					) : null}
					{onContinue && state.canStageContinuationInput ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs rounded-lg"
							onClick={() => {
								onContinue(target);
							}}
						>
							Continue participant response
						</button>
					) : null}
				</div>
			) : null}
			<ChatMessage
				message={message}
				isBusy={busy}
				isEditing={false}
				deferRichRendering={false}
				streamSource={store.getStreamSourceForMessage(message.id)}
				onLoadOperationFacts={operationFactsRequest ? loadOperationFacts : undefined}
				responseTiming={runtime.responseTimingByMessageID.get(message.id)}
			/>
		</section>
	);
}
