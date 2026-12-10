import type { SessionSnapshot, Turn } from '@/spec/session_base';
import { RoleEnum, Status } from '@/spec/inference';

import { ChatMessage } from '@/chats/messages/message';
import { projectSessionTurnTranscript } from '@/chats/workflowsession/base_projection';

interface WorkflowTurnActivityProps {
	snapshot: SessionSnapshot;
	turn: Turn;
}

export function WorkflowTurnActivity({ snapshot, turn }: WorkflowTurnActivityProps) {
	const messages = projectSessionTurnTranscript(snapshot, turn);

	return (
		<section className="mt-3 min-w-0" aria-label="Participant response">
			{turn.scope.isolated ? (
				<p className="text-base-content/60 mb-2 text-xs">
					Private participant transcript. Viewing it does not publish it to conversation history.
				</p>
			) : null}

			{messages.length === 0 ? (
				<output className="text-base-content/60 text-xs">The response has not produced transcript content.</output>
			) : (
				messages.map((message, index) => {
					const recorded = turn.transcript.find(candidate => candidate.id === message.id);
					const operation = recorded?.modelOperationID
						? turn.modelOperations?.find(candidate => candidate.id === recorded.modelOperationID)
						: turn.modelOperations?.find(candidate => message.id === `session-stream:${turn.id}:${candidate.id}`);
					const key = message.role === RoleEnum.Assistant && operation ? `operation:${operation.id}` : message.id;

					return (
						<ChatMessage
							key={key}
							message={message}
							isBusy={message.status === Status.InProgress}
							isEditing={false}
							deferRichRendering={false}
							turnContextMessage={messages[index + 1]}
							responseTiming={
								operation
									? {
											startedAt: operation.startedAt,
											finishedAt: operation.finishedAt,
										}
									: undefined
							}
						/>
					);
				})
			)}
		</section>
	);
}
