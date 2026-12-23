import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowExecutionPresentation } from '@/appsdk/sessions/workflow';
import type { WorkflowResponseTarget } from '@/appsdk/sessions/workflow_response';
import type { SessionRuntimeStore, SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { WorkflowConversationPublicationState, WorkflowExecutionState } from '@/appsdk/sessions/workflow';
import { WorkflowTurnActivity } from '@/chats/conversation/workflow_turn_activity';
import { WorkflowValue } from '@/chats/conversation/workflow_value';
import { WorkflowWorkItemChips } from '@/chats/conversation/workflow_work_item_chips';
import { MessageMediaContent } from '@/chats/messages/message_media_content';
import { mediaItemsFromToolOutputItems } from '@/chats/messages/message_media_utils';
import { humanizeWorkflowState } from '@/chats/workflowsession/conversation_labels';
import { manualRuntimeWorkItems, runtimeExecutionIsActive } from '@/chats/workflowsession/runtime_presentation';

interface WorkflowExecutionDetailsModalProps {
	isOpen: boolean;
	execution: WorkflowExecutionPresentation;
	runtime: SessionRuntimeView;
	store: SessionRuntimeStore;
	onClose: () => void;
	onTogglePause: () => void;
	onCancel: () => void;
	onOpenReview: () => void;
	onToggleResponsePause: (target: WorkflowResponseTarget) => void;
	onStopResponse: (target: WorkflowResponseTarget) => void;
	onContinueResponse: (target: WorkflowResponseTarget) => void;
	onExecute: (item: WorkflowManualWorkItem) => void;
	onRetry: (item: WorkflowManualWorkItem) => void;
	onUseResultInMessage: () => void;
	onPublishResult: () => void;
	onReuseExecution: () => void;
}

export function WorkflowExecutionDetailsModal({
	isOpen,
	execution,
	runtime,
	store,
	onClose,
	onTogglePause,
	onCancel,
	onOpenReview,
	onToggleResponsePause,
	onStopResponse,
	onContinueResponse,
	onExecute,
	onRetry,
	onUseResultInMessage,
	onPublishResult,
	onReuseExecution,
}: WorkflowExecutionDetailsModalProps) {
	if (!isOpen) {
		return null;
	}

	const manual = manualRuntimeWorkItems(runtime).filter(item => item.executionID === execution.executionID);
	const published = execution.publications?.some(
		publication => publication.state === WorkflowConversationPublicationState.Delivered
	);
	const media =
		execution.result?.media?.flatMap(item =>
			mediaItemsFromToolOutputItems(item.contents, `workflow-result:${execution.executionID}:${item.workItemID}`)
		) ?? [];
	const progress = execution.progress;

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[90vh] max-w-5xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title={execution.workflow?.workflowName || 'Execution details'}
					description={humanizeWorkflowState(execution.outcome?.kind ?? execution.state)}
					onClose={onClose}
				/>
				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					<section className="space-y-2 text-xs">
						<p>
							{progress.completedWorkItems} completed · {progress.runningWorkItems} running ·{' '}
							{progress.waitingWorkItems} waiting · {progress.failedWorkItems} failed
						</p>
						<p>
							{progress.attemptCount} attempts · {progress.pendingWaits} pending requests
						</p>
						<p>Started: {new Date(execution.createdAt).toLocaleString()}</p>
						{execution.workflow?.workflowDescription ? <p>{execution.workflow.workflowDescription}</p> : null}
						{execution.outcome?.message ? <p>{execution.outcome.message}</p> : null}
						{execution.outcome?.error ? <p className="text-error">{execution.outcome.error.message}</p> : null}
					</section>

					{runtimeExecutionIsActive(execution) ? (
						<div className="flex flex-wrap gap-2">
							<button type="button" className="btn btn-neutral btn-sm rounded-xl" onClick={onTogglePause}>
								{execution.state === WorkflowExecutionState.Paused ? 'Resume workflow' : 'Pause workflow'}
							</button>
							<button type="button" className="btn btn-error btn-sm rounded-xl" onClick={onCancel}>
								Cancel execution
							</button>
							<button type="button" className="btn btn-info btn-sm rounded-xl" onClick={onOpenReview}>
								Review requests
							</button>
						</div>
					) : null}

					{execution.invocation ? (
						<details className="border-base-content/10 rounded-xl border p-3">
							<summary className="cursor-pointer text-sm font-medium">Accepted input and settings</summary>
							<div className="mt-3 space-y-3">
								<WorkflowValue value={execution.invocation.input} label="Accepted business input" />
								<WorkflowValue value={execution.invocation.configuration} label="Accepted configuration" />
								{execution.invocation.destinationOverrides?.length ? (
									<WorkflowValue
										value={execution.invocation.destinationOverrides}
										label="Accepted destination overrides"
									/>
								) : null}
								{execution.invocation.turnLimits ? (
									<WorkflowValue value={execution.invocation.turnLimits} label="Accepted response limits" />
								) : null}
								{execution.invocation.executionLimits ? (
									<WorkflowValue value={execution.invocation.executionLimits} label="Accepted execution limits" />
								) : null}
							</div>
						</details>
					) : null}

					{execution.waits?.length ? (
						<section className="space-y-2">
							<h2 className="text-sm font-medium">Requests and dependencies</h2>
							{execution.waits.map(wait => (
								<div key={wait.id} className="bg-base-100 space-y-2 rounded-xl p-3 text-xs">
									<p>
										{humanizeWorkflowState(wait.kind)} · {humanizeWorkflowState(wait.status)}
									</p>
									{wait.summary !== undefined ? <WorkflowValue value={wait.summary} label="Request" /> : null}
									{wait.deadline ? <p>Deadline: {new Date(wait.deadline).toLocaleString()}</p> : null}
									{wait.error ? <p className="text-error">{wait.error.message}</p> : null}
								</div>
							))}
							<button type="button" className="btn btn-info btn-sm rounded-xl" onClick={onOpenReview}>
								Open request review
							</button>
						</section>
					) : null}

					<section className="space-y-2">
						<h2 className="text-sm font-medium">Workflow steps</h2>
						{execution.workItems.map(item => {
							const response = runtime.responses.find(
								candidate => candidate.executionID === execution.executionID && candidate.workItemID === item.id
							);
							const action = manual.find(candidate => candidate.workItemID === item.id);
							return (
								<details key={item.id} className="border-base-content/10 rounded-xl border p-3">
									<summary className="cursor-pointer text-sm">
										{item.displayName || 'Workflow step'}
										<span className="text-base-content/60 ml-2 text-xs">{humanizeWorkflowState(item.state)}</span>
									</summary>
									<div className="mt-3 space-y-3">
										{item.error ? <p className="text-error text-xs">{item.error.message}</p> : null}
										{action ? <WorkflowWorkItemChips items={[action]} onExecute={onExecute} onRetry={onRetry} /> : null}
										{response ? (
											<WorkflowTurnActivity
												store={store}
												runtime={runtime}
												response={response}
												onTogglePause={onToggleResponsePause}
												onStop={onStopResponse}
												onContinue={onContinueResponse}
											/>
										) : null}
									</div>
								</details>
							);
						})}
						{execution.workItems.length === 0 ? (
							<p className="text-base-content/60 text-xs">No step has been admitted yet.</p>
						) : null}
					</section>

					{execution.stepOutcomes?.map(projection => (
						<section key={`${projection.executionID}:${projection.frameID}`} className="space-y-2">
							<h2 className="text-sm font-medium">Recorded step outcomes</h2>
							{projection.outcomes.map(outcome => (
								<details key={outcome.id} className="border-base-content/10 rounded-xl border p-3">
									<summary className="cursor-pointer text-xs">{humanizeWorkflowState(outcome.status)}</summary>
									<div className="mt-3 space-y-2">
										{Object.hasOwn(outcome, 'output') ? (
											<WorkflowValue value={outcome.output} label="Step output" />
										) : null}
										{outcome.receipt ? <WorkflowValue value={outcome.receipt} label="External receipt" /> : null}
										{outcome.error ? <p className="text-error text-xs">{outcome.error.message}</p> : null}
									</div>
								</details>
							))}
						</section>
					))}

					{execution.result?.present ? (
						<section className="space-y-3">
							<WorkflowValue value={execution.result.value} label="Output" />
							<MessageMediaContent items={media} />
							<div className="flex flex-wrap gap-2">
								{execution.result.value !== undefined ? (
									<button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onUseResultInMessage}>
										Use result in a message
									</button>
								) : null}
								<button
									type="button"
									className="btn btn-ghost btn-sm rounded-xl"
									disabled={published}
									onClick={onPublishResult}
								>
									{published ? 'Result published' : 'Publish result'}
								</button>
							</div>
						</section>
					) : null}
				</div>
				<ModalActions>
					{execution.invocation ? (
						<button type="button" className="btn btn-neutral rounded-xl" onClick={onReuseExecution}>
							New execution from these settings
						</button>
					) : null}
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Close
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
