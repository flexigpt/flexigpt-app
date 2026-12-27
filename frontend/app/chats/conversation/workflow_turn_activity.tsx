import { useCallback } from 'react';

import type { UIConversationMessage } from '@/appsdk/spec/sessions/ui_conversation';
import type { WorkflowResponsePresentation } from '@/appsdk/spec/sessions/workflow';
import { workflowSessionAppAPI } from '@/appsdk/spec/app/appapi';
import { RoleEnum, Status } from '@/appsdk/spec/models/inference';
import { SessionTurnState } from '@/appsdk/spec/sessions/base';

import type { SessionRuntimeStore, SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { ChatMessage } from '@/chats/messages/message';

interface WorkflowTurnActivityProps {
	store: SessionRuntimeStore;
	runtime: SessionRuntimeView;
	response: WorkflowResponsePresentation;
}

export function WorkflowTurnActivity({ store, runtime, response }: WorkflowTurnActivityProps) {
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
