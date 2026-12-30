import { useCallback } from 'react';

import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import type { WorkflowResponsePresentation } from '@/appsdk/sessions/spec/workflow';
import { SessionTurnState } from '@/appsdk/sessions/spec/base';
import type { SessionRuntimeStore, SessionRuntimeView } from '@/appsdk/sessions/lib/session_runtime_store';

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
		usage: response.usage,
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
