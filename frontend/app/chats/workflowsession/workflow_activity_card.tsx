import type { ReactNode } from 'react';
import {
	FiAlertTriangle,
	FiCheckCircle,
	FiClock,
	FiCpu,
	FiGitBranch,
	FiMessageSquare,
	FiRefreshCw,
	FiTool,
} from 'react-icons/fi';

import type { WorkflowExecutionPresentation } from '@/spec/session/workflow';
import { WorkflowActionKind, WorkflowExecutionState } from '@/spec/session/workflow';

import type { WorkflowTimelineActivity } from '@/chats/workflowsession/timeline';
import { MessageMediaContent } from '@/chats/messages/message_media_content';
import { WorkflowTimelineActivityOrigin } from '@/chats/workflowsession/timeline';
import { WorkflowValue } from '@/chats/workflowsession/workflow_value';
import { humanizeWorkflowState } from '@/chats/workflowsession/workflowsession_presentation';

function originPresentation(origin: WorkflowTimelineActivityOrigin) {
	switch (origin) {
		case WorkflowTimelineActivityOrigin.Model:
			return {
				label: 'Model response',
				icon: <FiCpu size={15} />,
			};

		case WorkflowTimelineActivityOrigin.Execution:
			return {
				label: 'Execution',
				icon: <FiGitBranch size={15} />,
			};

		case WorkflowTimelineActivityOrigin.WorkflowTool:
			return {
				label: 'Workflow step',
				icon: <FiTool size={15} />,
			};

		case WorkflowTimelineActivityOrigin.WorkflowDecision:
			return {
				label: 'Workflow decision',
				icon: <FiGitBranch size={15} />,
			};

		case WorkflowTimelineActivityOrigin.WorkflowTransformation:
			return {
				label: 'Workflow transformation',
				icon: <FiGitBranch size={15} />,
			};

		case WorkflowTimelineActivityOrigin.Request:
			return {
				label: 'Request',
				icon: <FiClock size={15} />,
			};

		case WorkflowTimelineActivityOrigin.HumanResponse:
			return {
				label: 'Human response',
				icon: <FiMessageSquare size={15} />,
			};

		case WorkflowTimelineActivityOrigin.Result:
			return {
				label: 'Execution result',
				icon: <FiCheckCircle size={15} />,
			};

		case WorkflowTimelineActivityOrigin.Recovery:
			return {
				label: 'Recovery activity',
				icon: <FiRefreshCw size={15} />,
			};

		default:
			return {
				label: 'Workflow activity',
				icon: <FiGitBranch size={15} />,
			};
	}
}

interface WorkflowActivityCardProps {
	activity: WorkflowTimelineActivity;
	children?: ReactNode;
	onUseResultInMessage?: () => void;
	onPublishResult?: () => void;
	onViewPublishedContent?: () => void;
	resultPublished?: boolean;
	execution?: WorkflowExecutionPresentation;
	onInspectExecution?: () => void;
	onToggleExecutionPause?: () => void;
	onCancelExecution?: () => void;
	onOpenReview?: () => void;
}

export function WorkflowActivityCard({
	activity,
	children,
	onUseResultInMessage,
	onPublishResult,
	onViewPublishedContent,
	resultPublished = false,
	execution,
	onInspectExecution,
	onToggleExecutionPause,
	onCancelExecution,
	onOpenReview,
}: WorkflowActivityCardProps) {
	const origin = originPresentation(activity.origin);
	const hasContent = activity.content !== undefined;
	const canUseResult =
		activity.origin === WorkflowTimelineActivityOrigin.Result &&
		activity.executionID !== undefined &&
		activity.content !== undefined;
	const attribution = [activity.participantDisplayName, activity.workflowDisplayName]
		.filter((value): value is string => Boolean(value?.trim()))
		.join(' · ');
	const executionPauseAction = execution?.actions.find(
		action =>
			action.kind ===
			(execution.state === WorkflowExecutionState.Paused
				? WorkflowActionKind.ResumeExecution
				: WorkflowActionKind.PauseExecution)
	);
	const executionCancelAction = execution?.actions.find(action => action.kind === WorkflowActionKind.CancelExecution);
	const showExecutionSummary = activity.origin === WorkflowTimelineActivityOrigin.Execution && execution !== undefined;

	return (
		<article
			className="border-base-content/15 bg-base-200/70 mx-1 my-2 rounded-2xl border px-3 py-2 text-sm"
			data-workflow-activity-card={activity.origin}
		>
			<div className="flex min-w-0 items-start gap-2">
				<div className="text-base-content/70 mt-0.5 shrink-0" aria-hidden="true">
					{origin.icon}
				</div>

				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-base-content/70 text-xs font-medium">{origin.label}</span>
						{activity.state ? (
							<span className="badge badge-ghost badge-xs">{humanizeWorkflowState(activity.state)}</span>
						) : null}
						{attribution ? <span className="text-base-content/60 min-w-0 truncate text-xs">{attribution}</span> : null}
					</div>

					<div className="mt-1 font-medium wrap-break-word">{activity.title}</div>
					{activity.summary ? (
						<div className="text-base-content/70 mt-1 text-xs wrap-break-word">{activity.summary}</div>
					) : null}

					{showExecutionSummary ? (
						<section className="border-base-content/10 bg-base-100/60 mt-3 rounded-xl border p-2 text-xs">
							<div className="flex flex-wrap gap-x-3 gap-y-1">
								<span>{execution.progress.completedWorkItems} completed</span>
								<span>{execution.progress.runningWorkItems} running</span>
								<span>{execution.progress.waitingWorkItems} waiting</span>
								{execution.progress.failedWorkItems > 0 ? (
									<span>{execution.progress.failedWorkItems} failed</span>
								) : null}
								{execution.progress.pendingWaits > 0 ? (
									<span>{execution.progress.pendingWaits} requests need review</span>
								) : null}
							</div>
							<div className="mt-2 flex flex-wrap gap-2">
								{onToggleExecutionPause && executionPauseAction ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										disabled={!executionPauseAction.available}
										title={executionPauseAction.disabledReason}
										onClick={onToggleExecutionPause}
									>
										{execution.state === WorkflowExecutionState.Paused ? 'Resume workflow' : 'Pause workflow'}
									</button>
								) : null}
								{onCancelExecution && executionCancelAction ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs text-error rounded-lg"
										disabled={!executionCancelAction.available}
										title={executionCancelAction.disabledReason}
										onClick={onCancelExecution}
									>
										Cancel execution
									</button>
								) : null}
								{onOpenReview && execution.progress.pendingWaits > 0 ? (
									<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onOpenReview}>
										Review requests
									</button>
								) : null}
								{onInspectExecution ? (
									<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onInspectExecution}>
										Execution details
									</button>
								) : null}
							</div>
						</section>
					) : null}

					{activity.error ? (
						<div
							className="bg-error/10 text-error mt-2 flex items-start gap-2 rounded-xl px-2 py-1 text-xs"
							role="alert"
						>
							<FiAlertTriangle className="mt-0.5 shrink-0" size={13} aria-hidden="true" />
							<span>{activity.error.message}</span>
						</div>
					) : null}

					{children}
					{activity.origin === WorkflowTimelineActivityOrigin.Result && resultPublished ? (
						<div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
							<span className="text-base-content/70">The result is published in conversation history.</span>
							{onViewPublishedContent ? (
								<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onViewPublishedContent}>
									View published content
								</button>
							) : null}
						</div>
					) : null}

					<MessageMediaContent items={activity.media ?? []} />

					{hasContent &&
					!children &&
					!(activity.origin === WorkflowTimelineActivityOrigin.Result && resultPublished) ? (
						activity.origin === WorkflowTimelineActivityOrigin.Result ? (
							<div className="mt-2">
								<WorkflowValue value={activity.content} label="Business result" />
							</div>
						) : (
							<details className="mt-2">
								<summary className="cursor-pointer text-xs font-medium">Details</summary>
								<div className="mt-2">
									<WorkflowValue value={activity.content} label="Activity result" />
								</div>
							</details>
						)
					) : null}
					{canUseResult ? (
						<div className="mt-3 flex flex-wrap gap-2">
							{onUseResultInMessage ? (
								<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onUseResultInMessage}>
									Use result in a message
								</button>
							) : null}
							{onPublishResult ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									disabled={resultPublished}
									onClick={onPublishResult}
								>
									{resultPublished ? 'Result published' : 'Publish result'}
								</button>
							) : null}
						</div>
					) : null}
				</div>
			</div>
		</article>
	);
}
