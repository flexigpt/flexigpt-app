import type { SessionSnapshot, Turn } from '@/appsdk/sessions/base';
import type { WorkflowActionDescriptor } from '@/appsdk/sessions/workflow';
import { RoleEnum, Status } from '@/appsdk/models/inference';
import { WorkflowActionKind, WorkflowActionOwner } from '@/appsdk/sessions/workflow';
import { ChatMessage } from '@/chats/messages/message';
import { projectSessionTurnTranscript } from '@/chats/workflowsession/conversation_projection';
import { getSessionTurnComposerState } from '@/chats/workflowsession/response_composer_state';

interface WorkflowTurnActivityProps {
	snapshot: SessionSnapshot;
	turn: Turn;
	actions?: readonly WorkflowActionDescriptor[];
	onTogglePause?: () => void;
	onStop?: () => void;
	onContinue?: () => void;
}

export function WorkflowTurnActivity({
	snapshot,
	turn,
	actions = [],
	onTogglePause,
	onStop,
	onContinue,
}: WorkflowTurnActivityProps) {
	const messages = projectSessionTurnTranscript(snapshot, turn);
	const pauseAction = actions.find(
		action =>
			action.owner === WorkflowActionOwner.Turn &&
			action.turnID === turn.id &&
			action.kind === (turn.controls.paused ? WorkflowActionKind.ResumeTurn : WorkflowActionKind.PauseTurn)
	);
	const stopAction = actions.find(
		action =>
			action.owner === WorkflowActionOwner.Turn &&
			action.turnID === turn.id &&
			action.kind === WorkflowActionKind.CancelTurn
	);
	const hasControls = Boolean(pauseAction || stopAction);
	const composerState = getSessionTurnComposerState(turn, false, actions);

	return (
		<section className="mt-3 min-w-0" aria-label="Participant response">
			{turn.scope.isolated ? (
				<p className="text-base-content/60 mb-2 text-xs">
					Private participant transcript. Viewing it does not publish it to conversation history.
				</p>
			) : null}
			{hasControls ? (
				<div className="border-base-content/10 mb-2 flex flex-wrap items-center gap-2 rounded-xl border p-2 text-xs">
					<span className="text-base-content/70">Participant response controls</span>
					{pauseAction && onTogglePause ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs rounded-lg"
							disabled={!pauseAction.available}
							title={pauseAction.disabledReason}
							onClick={onTogglePause}
						>
							{turn.controls.paused ? 'Resume response' : 'Pause response'}
						</button>
					) : null}
					{stopAction && onStop ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs text-error rounded-lg"
							disabled={!stopAction.available}
							title={stopAction.disabledReason}
							onClick={onStop}
						>
							Stop response
						</button>
					) : null}
					{onContinue && composerState.canStageContinuationInput ? (
						<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onContinue}>
							Continue participant response
						</button>
					) : null}
					{turn.scope.isolated ? <span className="text-base-content/60">Scope: this participant response</span> : null}
				</div>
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
											startedAt: operation.current.createdAt || operation.startedAt,
											finishedAt:
												operation.finishedAt || (message.status === Status.InProgress ? undefined : turn.updatedAt),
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
