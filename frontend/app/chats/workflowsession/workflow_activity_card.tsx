import { FiAlertTriangle, FiCheckCircle, FiClock, FiCpu, FiGitBranch, FiRefreshCw, FiTool } from 'react-icons/fi';

import { normalizeStructuredJSONStringDeep } from '@/lib/jsonschema_utils';
import { redactInternalPresentationFields } from '@/lib/user_facing_presentation';

import type { WorkflowTimelineActivity } from '@/chats/workflowsession/timeline';
import { WorkflowTimelineActivityOrigin } from '@/chats/workflowsession/timeline';
import {
	formatWorkflowCanonicalValue,
	humanizeWorkflowState,
} from '@/chats/workflowsession/workflowsession_presentation';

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

export function WorkflowActivityCard({ activity }: { activity: WorkflowTimelineActivity }) {
	const origin = originPresentation(activity.origin);
	const hasContent = activity.content !== undefined;
	const details = hasContent
		? formatWorkflowCanonicalValue(
				redactInternalPresentationFields(normalizeStructuredJSONStringDeep(activity.content))
			)
		: undefined;
	const visibleDetails = details === '' ? '""' : details;
	const attribution = [activity.participantDisplayName, activity.workflowDisplayName]
		.filter((value): value is string => Boolean(value?.trim()))
		.join(' · ');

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

					{activity.error ? (
						<div
							className="bg-error/10 text-error mt-2 flex items-start gap-2 rounded-xl px-2 py-1 text-xs"
							role="alert"
						>
							<FiAlertTriangle className="mt-0.5 shrink-0" size={13} aria-hidden="true" />
							<span>{activity.error.message}</span>
						</div>
					) : null}

					{details !== undefined ? (
						activity.origin === WorkflowTimelineActivityOrigin.Result ? (
							<section className="border-base-content/10 bg-base-100 mt-2 rounded-xl border p-2">
								<div className="text-xs font-medium">Business result</div>
								<pre className="mt-2 max-h-64 overflow-auto text-xs whitespace-pre-wrap">{visibleDetails}</pre>
							</section>
						) : (
							<details className="mt-2">
								<summary className="cursor-pointer text-xs font-medium">Details</summary>
								<pre className="bg-base-100 mt-2 max-h-64 overflow-auto rounded-xl p-2 text-xs whitespace-pre-wrap">
									{visibleDetails}
								</pre>
							</details>
						)
					) : null}
				</div>
			</div>
		</article>
	);
}
