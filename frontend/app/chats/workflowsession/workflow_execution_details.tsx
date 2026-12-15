import type { OperationResolutionSummary, SessionSnapshot } from '@/spec/session/base';
import type {
	WorkflowActionDescriptor,
	WorkflowActivity,
	WorkflowExecution,
	WorkflowExecutionID,
	WorkflowExecutionPresentation,
	WorkflowExternalReceipt,
	WorkflowWorkItem,
	WorkflowWorkItemOutput,
} from '@/spec/session/workflow';
import { SessionConfigurationOwner } from '@/spec/session/base';
import { WorkflowActionKind, WorkflowConversationPublicationState } from '@/spec/session/workflow';
import { workflowDestinationKey } from '@/spec/session/workflow_base';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import { MessageMediaContent } from '@/chats/messages/message_media_content';
import { mediaItemsFromToolOutputItems } from '@/chats/messages/message_media_utils';
import { WorkflowTurnActivity } from '@/chats/workflowsession/workflow_turn_activity';
import { WorkflowValue } from '@/chats/workflowsession/workflow_value';
import { WorkflowWorkItemChips } from '@/chats/workflowsession/workflow_work_item_chips';
import {
	manualWorkflowWorkItems,
	workflowExecutionIsActive,
	WorkflowManualWorkItemScope,
	workflowWorkItemTurnID,
	workItemLabel,
} from '@/chats/workflowsession/workflowsession_lifecycle';
import { humanizeWorkflowState } from '@/chats/workflowsession/workflowsession_presentation';

interface WorkflowExecutionDetailsModalProps {
	isOpen: boolean;
	execution?: WorkflowExecution;
	executions: WorkflowExecution[];
	activities: WorkflowActivity[];
	base: SessionSnapshot;
	presentation?: WorkflowExecutionPresentation;
	triggerDisplayName?: string;
	isForeground: boolean;
	actions?: readonly WorkflowActionDescriptor[];
	onToggleResponsePause?: (turnID: string) => void;
	onStopResponse?: (turnID: string) => void;
	onContinueResponse?: (turnID: string) => void;
	onClose: () => void;
	onInspectExecution: (executionID: WorkflowExecutionID) => void;
	onTogglePause: () => void;
	onCancel: () => void;
	onOpenReview: () => void;
	onExecute: (item: WorkflowManualWorkItem) => void;
	onRetry: (item: WorkflowManualWorkItem) => void;
	onUseResultInMessage?: () => void;
	onPublishResult?: () => void;
	onReuseExecution?: () => void;
}

interface ExecutionUsageRow {
	label: string;
	used: number;
	limit?: number;
}

function displayTime(value?: string): string | undefined {
	if (!value) {
		return undefined;
	}
	return new Date(value).toLocaleString();
}

function ReceiptDetails({ receipt }: { receipt?: WorkflowExternalReceipt }) {
	if (!receipt) {
		return null;
	}

	return (
		<dl className="bg-base-100 space-y-1 rounded-xl p-2 text-xs">
			<div>
				<dt className="text-base-content/60 inline">External system: </dt>
				<dd className="inline">{receipt.system}</dd>
			</div>
			<div>
				<dt className="text-base-content/60 inline">External reference: </dt>
				<dd className="inline wrap-break-word">{receipt.reference}</dd>
			</div>
			<div>
				<dt className="text-base-content/60 inline">Confirmed: </dt>
				<dd className="inline">{displayTime(receipt.confirmedAt)}</dd>
			</div>
			{receipt.effectState ? (
				<div>
					<dt className="text-base-content/60 inline">Effect: </dt>
					<dd className="inline">{humanizeWorkflowState(receipt.effectState)}</dd>
				</div>
			) : null}
		</dl>
	);
}

function WorkItemOutput({ output }: { output?: WorkflowWorkItemOutput }) {
	if (!output) {
		return null;
	}

	const tool = output.tool;
	const media = mediaItemsFromToolOutputItems(tool?.contents);

	return (
		<div className="space-y-2">
			{output.baseTurn?.text !== undefined ? (
				<WorkflowValue value={output.baseTurn.text} label="Response result" />
			) : null}
			{Object.hasOwn(output, 'value') ? <WorkflowValue value={output.value} label="Step result" /> : null}
			{tool ? (
				<>
					<p className="text-xs">
						Tool outcome: {humanizeWorkflowState(tool.kind)}
						{tool.hasResult ? '' : ' · No result returned'}
					</p>
					{tool.text !== undefined ? <WorkflowValue value={tool.text} label="Tool text" /> : null}
					{tool.structured !== undefined ? (
						<WorkflowValue value={tool.structured} label="Structured Tool result" />
					) : null}
					{tool.contents?.map((content, index) =>
						content.textItem?.text !== undefined ? (
							<WorkflowValue key={index} value={content.textItem.text} label="Tool content" />
						) : null
					)}
					<MessageMediaContent items={media} />
					{tool.error ? <p className="text-error text-xs">{tool.error}</p> : null}
				</>
			) : null}
			{output.emit ? <p className="text-xs">Event accepted: {displayTime(output.emit.acceptedAt)}</p> : null}
			<ReceiptDetails receipt={output.receipt} />
		</div>
	);
}

function stepTitle(item: WorkflowWorkItem, activities: WorkflowActivity[], executionID: WorkflowExecutionID): string {
	return (
		activities
			.findLast(
				activity => activity.executionID === executionID && activity.workItemID === item.id && activity.action?.title
			)
			?.action?.title.trim() || workItemLabel(item)
	);
}

function configurationOwnerLabel(owner: SessionConfigurationOwner | undefined): string {
	switch (owner) {
		case SessionConfigurationOwner.Platform:
			return 'Application';
		case SessionConfigurationOwner.Model:
			return 'Model';
		case SessionConfigurationOwner.Agent:
			return 'Agent';
		case SessionConfigurationOwner.Workspace:
			return 'Workspace';
		case SessionConfigurationOwner.Session:
			return 'Conversation';
		case SessionConfigurationOwner.Invocation:
			return 'Execution';
		case SessionConfigurationOwner.Run:
			return 'Response';
		case SessionConfigurationOwner.User:
			return 'User';
		default:
			return 'Captured source';
	}
}

function CapturedOperationConfiguration({
	label,
	resolution,
}: {
	label: string;
	resolution: OperationResolutionSummary;
}) {
	const contributionCount =
		(resolution.instructions?.length ?? 0) +
		(resolution.tools?.length ?? 0) +
		(resolution.skills?.length ?? 0) +
		(resolution.mcp?.length ?? 0);

	return (
		<div className="bg-base-100 space-y-2 rounded-xl p-3 text-xs">
			<div className="font-medium">{label}</div>
			<dl className="grid grid-cols-2 gap-x-3 gap-y-1">
				<dt className="text-base-content/60">Model</dt>
				<dd>
					{resolution.model?.used?.displayName || 'No captured Model display name'}
					{resolution.model?.owner ? ` · ${configurationOwnerLabel(resolution.model.owner)}` : ''}
				</dd>
				<dt className="text-base-content/60">Agent</dt>
				<dd>
					{resolution.agent?.used?.displayName || 'No captured Agent display name'}
					{resolution.agent?.owner ? ` · ${configurationOwnerLabel(resolution.agent.owner)}` : ''}
				</dd>
				<dt className="text-base-content/60">Workspace</dt>
				<dd>
					{resolution.workspace?.used?.displayName || 'No captured Workspace display name'}
					{resolution.workspace?.owner ? ` · ${configurationOwnerLabel(resolution.workspace.owner)}` : ''}
				</dd>
				<dt className="text-base-content/60">Captured contributions</dt>
				<dd>{contributionCount}</dd>
			</dl>
		</div>
	);
}

function CapturedParticipantConfigurations({
	base,
	execution,
	presentation,
}: {
	base: SessionSnapshot;
	execution: WorkflowExecution;
	presentation?: WorkflowExecutionPresentation;
}) {
	const seenOperations = new Set<string>();
	const entries = execution.workItems.flatMap(item => {
		const turnID =
			presentation?.workItems.find(candidate => candidate.id === item.id)?.baseTurnID ??
			workflowWorkItemTurnID(execution, item);
		const turn = base.turns.find(candidate => candidate.id === turnID);
		const stepLabel =
			presentation?.workItems.find(candidate => candidate.id === item.id)?.displayName || workItemLabel(item);

		return (turn?.modelOperations ?? []).flatMap(operation => {
			if (seenOperations.has(operation.id)) {
				return [];
			}
			seenOperations.add(operation.id);
			return [{ label: stepLabel, resolution: operation.preparation.resolution }];
		});
	});

	if (entries.length === 0) {
		return null;
	}

	return (
		<details className="border-base-content/10 rounded-xl border p-3">
			<summary className="cursor-pointer text-sm font-medium">Captured participant configuration</summary>
			<p className="text-base-content/60 mt-2 text-xs">
				These facts were captured when each response operation was prepared. Current composer settings do not alter
				them.
			</p>
			<div className="mt-3 space-y-2">
				{entries.map(entry => (
					<CapturedOperationConfiguration key={`${entry.label}:${entry.resolution.version}`} {...entry} />
				))}
			</div>
		</details>
	);
}

function ExecutionUsage({ execution }: { execution: WorkflowExecution }) {
	const rows: ExecutionUsageRow[] = [
		{ label: 'Step executions', used: execution.usage.stepExecutions, limit: execution.budget.stepExecutions },
		{ label: 'Call attempts', used: execution.usage.callAttempts, limit: execution.budget.callAttempts },
		{ label: 'Model tokens', used: execution.usage.modelTokens, limit: execution.budget.modelTokens },
		{ label: 'Messages', used: execution.usage.messageCount, limit: execution.budget.messageCount },
		{ label: 'Message bytes', used: execution.usage.messageBytes, limit: execution.budget.messageBytes },
		{ label: 'Events', used: execution.usage.eventCount, limit: execution.budget.eventCount },
		{ label: 'Event bytes', used: execution.usage.eventBytes, limit: execution.budget.eventBytes },
		{ label: 'Cost', used: execution.usage.cost, limit: execution.budget.cost?.amount },
	];

	return (
		<details className="border-base-content/10 rounded-xl border p-3">
			<summary className="cursor-pointer text-sm font-medium">Usage and limits</summary>
			<dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
				{rows.map(row => (
					<div key={row.label} className="contents">
						<dt className="text-base-content/70">{row.label}</dt>
						<dd>
							{row.used.toLocaleString()}
							{row.limit === undefined ? '' : ` / ${row.limit.toLocaleString()}`}
							{row.label === 'Cost' && execution.budget.cost ? ` ${execution.budget.cost.currency}` : ''}
						</dd>
					</div>
				))}
				{execution.budget.duration ? (
					<>
						<dt className="text-base-content/70">Duration limit</dt>
						<dd>{execution.budget.duration}</dd>
					</>
				) : null}
				{execution.budget.concurrency !== undefined ? (
					<>
						<dt className="text-base-content/70">Concurrency limit</dt>
						<dd>{execution.budget.concurrency}</dd>
					</>
				) : null}
				{execution.deadline ? (
					<>
						<dt className="text-base-content/70">Deadline</dt>
						<dd>{displayTime(execution.deadline)}</dd>
					</>
				) : null}
			</dl>
		</details>
	);
}

export function WorkflowExecutionDetailsModal({
	isOpen,
	execution,
	executions,
	activities,
	base,
	presentation,
	triggerDisplayName,
	isForeground,
	actions = [],
	onToggleResponsePause,
	onStopResponse,
	onContinueResponse,
	onClose,
	onInspectExecution,
	onTogglePause,
	onCancel,
	onOpenReview,
	onExecute,
	onRetry,
	onUseResultInMessage,
	onPublishResult,
	onReuseExecution,
}: WorkflowExecutionDetailsModalProps) {
	if (!isOpen || !execution) {
		return null;
	}

	const active = workflowExecutionIsActive(execution);
	const cancelling = execution.controls.cancellationRequested;
	const pauseAction = presentation?.actions.find(
		action =>
			action.kind ===
			(execution.controls.paused ? WorkflowActionKind.ResumeExecution : WorkflowActionKind.PauseExecution)
	);
	const cancelAction = presentation?.actions.find(action => action.kind === WorkflowActionKind.CancelExecution);
	const invocation = presentation?.invocation;
	const progress = presentation?.progress;
	const children = executions.filter(candidate => execution.childExecutionIDs?.includes(candidate.id));
	const manualItems = manualWorkflowWorkItems(
		execution,
		isForeground ? WorkflowManualWorkItemScope.Foreground : WorkflowManualWorkItemScope.Background,
		presentation
	);
	const result = presentation?.result;
	const resultPublished =
		presentation?.publications?.some(
			publication => publication.state === WorkflowConversationPublicationState.Delivered
		) ?? false;
	const resultMedia =
		result?.media?.flatMap(media =>
			mediaItemsFromToolOutputItems(media.contents, `workflow-result:${execution.id}:${media.workItemID}`)
		) ?? [];

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[90vh] max-w-5xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title={presentation?.workflow?.workflowName || 'Execution details'}
					description={`${isForeground ? 'Foreground execution' : 'Execution'} · ${humanizeWorkflowState(execution.state)}`}
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					<section className="space-y-2 text-xs" aria-label="Execution summary">
						{progress ? (
							<output className="text-base-content/70 block">
								{progress.completedWorkItems} steps completed · {progress.runningWorkItems} running ·{' '}
								{progress.waitingWorkItems} waiting · {progress.failedWorkItems} failed
								{progress.pendingWaits > 0 ? ` · ${progress.pendingWaits} pending requests` : ''}
							</output>
						) : null}
						{presentation?.workflow?.workflowDescription ? (
							<p className="text-base-content/70">{presentation.workflow.workflowDescription}</p>
						) : null}
						<p>Started: {displayTime(execution.createdAt)}</p>
						{execution.outcome ? (
							<p>
								Process outcome: {humanizeWorkflowState(execution.outcome.kind)}
								{execution.outcome.completedAt ? ` · ${displayTime(execution.outcome.completedAt)}` : ''}
							</p>
						) : null}
						{execution.outcome?.message ? <p>{execution.outcome.message}</p> : null}
						{execution.outcome?.error ? <p className="text-error">{execution.outcome.error.message}</p> : null}
						{execution.trigger ? <p>Origin: {triggerDisplayName || 'Workflow trigger'}</p> : null}
						{execution.parentExecutionID ? <p>This is a child execution.</p> : null}
						{execution.controls.paused ? (
							<output className="text-warning block">
								Workflow scheduling is paused. Already active responses and external operations can continue.
							</output>
						) : null}
						{cancelling ? (
							<output className="text-warning block">
								Cancellation requested. Owned work must settle before cancellation is complete.
							</output>
						) : null}
					</section>

					{active ? (
						<section className="border-base-content/10 flex flex-wrap items-center gap-2 rounded-xl border p-3">
							<button
								type="button"
								className="btn btn-neutral btn-sm rounded-xl"
								disabled={pauseAction?.available !== true}
								title={pauseAction?.disabledReason}
								onClick={onTogglePause}
							>
								{execution.controls.paused ? 'Resume workflow' : 'Pause workflow'}
							</button>
							<span className="text-base-content/60 text-xs">Scope: scheduling only</span>
							<button
								type="button"
								className="btn btn-error btn-sm rounded-xl"
								disabled={cancelAction?.available !== true}
								title={cancelAction?.disabledReason}
								onClick={onCancel}
							>
								Cancel execution
							</button>
							<span className="text-base-content/60 text-xs">Scope: whole execution</span>
						</section>
					) : null}

					{invocation ? (
						<details className="border-base-content/10 rounded-xl border p-3">
							<summary className="cursor-pointer text-sm font-medium">Accepted input and settings</summary>
							<div className="mt-3 space-y-3">
								<p className="text-base-content/60 text-xs">
									These are captured admission facts. Current composer settings do not change this execution.
								</p>
								{invocation.input !== undefined ? (
									<WorkflowValue value={invocation.input} label="Accepted business input" />
								) : (
									<p className="text-base-content/60 text-xs">No business input was supplied.</p>
								)}
								{invocation.configuration.modelOverrides ? (
									<WorkflowValue value={invocation.configuration.modelOverrides} label="Accepted Model preferences" />
								) : null}
								<dl className="grid grid-cols-2 gap-2 text-xs">
									<dt className="text-base-content/60">Instruction overrides</dt>
									<dd>{invocation.configuration.instructions?.length ?? 0}</dd>
									<dt className="text-base-content/60">Tool overrides</dt>
									<dd>{invocation.configuration.tools?.length ?? 0}</dd>
									<dt className="text-base-content/60">Skill overrides</dt>
									<dd>{invocation.configuration.skills?.length ?? 0}</dd>
									<dt className="text-base-content/60">MCP overrides</dt>
									<dd>{invocation.configuration.mcp?.length ?? 0}</dd>
								</dl>
								{invocation.turnLimits ? (
									<WorkflowValue value={invocation.turnLimits} label="Accepted response limits" />
								) : null}
								{invocation.executionLimits ? (
									<WorkflowValue value={invocation.executionLimits} label="Accepted execution limits" />
								) : null}
								{invocation.destinationOverrides?.length ? (
									<section className="space-y-2">
										<h2 className="text-xs font-medium">Accepted destination overrides</h2>
										{invocation.destinationOverrides.map(override => {
											const display = presentation?.workflow?.destinations?.find(
												destination =>
													workflowDestinationKey(destination.destination) ===
													workflowDestinationKey(override.destination)
											);
											return (
												<div
													key={workflowDestinationKey(override.destination)}
													className="bg-base-100 space-y-1 rounded-lg p-2 text-xs"
												>
													<p className="font-medium">{display?.displayName || 'Workflow destination'}</p>
													<p className="text-base-content/70">
														{humanizeWorkflowState(override.state)}
														{override.target ? ' · Target selection' : ''}
														{override.configuration ? ' · Invocation settings' : ''}
														{override.direct ? ' · Direct operation settings' : ''}
													</p>
												</div>
											);
										})}
									</section>
								) : null}
							</div>
						</details>
					) : null}

					<CapturedParticipantConfigurations base={base} execution={execution} presentation={presentation} />

					{execution.waits.length > 0 ? (
						<section className="border-base-content/10 space-y-2 rounded-xl border p-3">
							<h2 className="text-sm font-medium">Requests and dependencies</h2>
							{execution.waits.map(wait => (
								<div key={wait.id} className="bg-base-100 rounded-lg p-2 text-xs">
									<div className="flex flex-wrap items-center gap-2">
										<span>{humanizeWorkflowState(wait.request.kind)}</span>
										<span className="badge badge-ghost badge-xs">{humanizeWorkflowState(wait.status)}</span>
									</div>
									{wait.request.summary !== undefined ? (
										<div className="mt-2">
											<WorkflowValue value={wait.request.summary} label="Request" />
										</div>
									) : null}
									{wait.request.timer ? (
										<p className="mt-2">Scheduled: {displayTime(wait.request.timer.fireAt)}</p>
									) : null}
									{wait.request.deadline ? (
										<p className="mt-2">Deadline: {displayTime(wait.request.deadline)}</p>
									) : null}
									{wait.error ? <p className="text-error mt-2">{wait.error.message}</p> : null}
								</div>
							))}
							<button type="button" className="btn btn-info btn-sm rounded-xl" onClick={onOpenReview}>
								Open request review
							</button>
						</section>
					) : null}

					<section className="space-y-2" aria-label="Workflow steps">
						<h2 className="text-sm font-medium">Workflow steps</h2>
						{execution.workItems.map(item => {
							const capturedStep = presentation?.workItems.find(candidate => candidate.id === item.id);
							const turnID = capturedStep?.baseTurnID ?? workflowWorkItemTurnID(execution, item);
							const turn = base.turns.find(candidate => candidate.id === turnID);
							const attempts = execution.attempts.filter(attempt => attempt.workItemID === item.id);
							const manual = manualItems.find(candidate => candidate.workItemID === item.id);

							return (
								<details key={item.id} className="border-base-content/10 rounded-xl border p-3">
									<summary className="cursor-pointer text-sm">
										<span className="font-medium">
											{capturedStep?.displayName || stepTitle(item, activities, execution.id)}
										</span>
										<span className="text-base-content/60 ml-2 text-xs">{humanizeWorkflowState(item.state)}</span>
										{attempts.length > 0 ? (
											<span className="text-base-content/60 ml-2 text-xs">
												{attempts.length} attempt{attempts.length === 1 ? '' : 's'}
											</span>
										) : null}
									</summary>

									<div className="mt-3 space-y-3">
										<p className="text-base-content/60 text-xs">
											{item.automatic ? 'Automatic runtime scheduling' : 'Manual workflow work'}
											{item.cleanup ? ' · Cleanup work' : ''}
										</p>
										{item.error ? <p className="text-error text-xs">{item.error.message}</p> : null}
										{item.retryState ? (
											<p className="text-xs">Next retry: {displayTime(item.retryState.nextAttemptAt)}</p>
										) : null}
										{item.resourceWait ? (
											<p className="text-xs">
												Waiting for {humanizeWorkflowState(item.resourceWait.reason).toLocaleLowerCase()}
												{item.resourceWait.wakeAt ? ` until ${displayTime(item.resourceWait.wakeAt)}` : ''}.
											</p>
										) : null}
										{manual ? (
											<div className="flex flex-wrap gap-2">
												<WorkflowWorkItemChips items={[manual]} onExecute={onExecute} onRetry={onRetry} />
											</div>
										) : null}
										{turn ? (
											<WorkflowTurnActivity
												snapshot={base}
												turn={turn}
												actions={actions}
												onTogglePause={
													onToggleResponsePause
														? () => {
																onToggleResponsePause(turn.id);
															}
														: undefined
												}
												onStop={
													onStopResponse
														? () => {
																onStopResponse(turn.id);
															}
														: undefined
												}
												onContinue={
													onContinueResponse
														? () => {
																onContinueResponse(turn.id);
															}
														: undefined
												}
											/>
										) : (
											<WorkItemOutput output={item.output} />
										)}

										{attempts.map(attempt => (
											<section key={attempt.id} className="bg-base-100 space-y-2 rounded-xl p-3">
												<h3 className="text-xs font-medium">
													Attempt {attempt.number} · {humanizeWorkflowState(attempt.state)}
												</h3>
												<p className="text-base-content/60 text-xs">
													Started: {displayTime(attempt.startedAt)}
													{attempt.finishedAt ? ` · Finished: ${displayTime(attempt.finishedAt)}` : ''}
												</p>
												{attempt.effectState ? (
													<p className="text-xs">External effect: {humanizeWorkflowState(attempt.effectState)}</p>
												) : null}
												{attempt.error ? <p className="text-error text-xs">{attempt.error.message}</p> : null}
												<ReceiptDetails receipt={attempt.receipt} />
												<WorkItemOutput output={attempt.output} />
											</section>
										))}
									</div>
								</details>
							);
						})}
						{execution.workItems.length === 0 ? (
							<p className="text-base-content/60 text-xs">No workflow step has been admitted yet.</p>
						) : null}
					</section>

					{children.length > 0 ? (
						<section className="space-y-2" aria-label="Child executions">
							<h2 className="text-sm font-medium">Child executions</h2>
							{children.map((child, index) => (
								<button
									key={child.id}
									type="button"
									className="btn btn-ghost btn-sm h-auto w-full justify-between rounded-xl py-2 text-left"
									onClick={() => {
										onInspectExecution(child.id);
									}}
								>
									<span>Child execution {index + 1}</span>
									<span className="text-xs">{humanizeWorkflowState(child.state)}</span>
								</button>
							))}
						</section>
					) : null}

					{execution.effects?.length ? (
						<section className="space-y-2" aria-label="External effects and compensation">
							<h2 className="text-sm font-medium">External effects and compensation</h2>
							{execution.effects.map((effect, index) => (
								<details key={effect.id} className="border-base-content/10 rounded-xl border p-3">
									<summary className="cursor-pointer text-xs">
										External operation {index + 1} · {humanizeWorkflowState(effect.completed.effectState)}
										{' · '}Compensation: {humanizeWorkflowState(effect.state)}
									</summary>
									<div className="mt-3 space-y-2">
										<ReceiptDetails receipt={effect.receipt ?? effect.completed.receipt} />
										<WorkflowValue value={effect.completed.input} label="Recorded operation input" />
										<WorkflowValue value={effect.completed.output} label="Recorded operation output" />
										{effect.error ? <p className="text-error text-xs">{effect.error.message}</p> : null}
									</div>
								</details>
							))}
						</section>
					) : null}

					{execution.cleanup.active || execution.cleanup.startedAt ? (
						<section className="border-base-content/10 space-y-2 rounded-xl border p-3">
							<h2 className="text-sm font-medium">Cleanup</h2>
							<p className="text-xs">
								{execution.cleanup.expired
									? 'Cleanup deadline reached'
									: execution.cleanup.stopping
										? 'Cleanup is settling'
										: execution.cleanup.active
											? 'Cleanup is active'
											: 'Cleanup settled'}
							</p>
							{execution.cleanup.deadline ? (
								<p className="text-xs">Deadline: {displayTime(execution.cleanup.deadline)}</p>
							) : null}
							{execution.cleanup.primary ? (
								<p className="text-error text-xs">{execution.cleanup.primary.message}</p>
							) : null}
						</section>
					) : null}

					{result?.present ? (
						<section className="space-y-2">
							<WorkflowValue value={result.value} label="Output" />
							<MessageMediaContent items={resultMedia} />
							<div className="flex flex-wrap gap-2">
								{result.value !== undefined && onUseResultInMessage ? (
									<button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onUseResultInMessage}>
										Use result in a message
									</button>
								) : null}
								{onPublishResult ? (
									<button
										type="button"
										className="btn btn-ghost btn-sm rounded-xl"
										disabled={resultPublished}
										onClick={onPublishResult}
									>
										{resultPublished ? 'Result published' : 'Publish result'}
									</button>
								) : null}
							</div>
						</section>
					) : null}

					<ExecutionUsage execution={execution} />
				</div>

				<ModalActions>
					{invocation && onReuseExecution ? (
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
