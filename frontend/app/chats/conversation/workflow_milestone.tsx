import type { ReactNode } from 'react';
import { FiAlertTriangle } from 'react-icons/fi';

import type { WorkflowExecutionPresentation } from '@/appsdk/sessions/spec/workflow';

import type { WorkflowTimelineActivity } from '@/chats/conversation/conversation_timeline';
import { WorkflowValue } from '@/chats/conversation/workflow_value';
import { MessageMediaContent } from '@/chats/messages/message_media_content';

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

export function WorkflowActivityCard({ activity, children, onInspectExecution }: WorkflowActivityCardProps) {
	return (
		<article
			className="border-base-content/15 m-auto max-w-[90%] rounded-xl border px-4 py-2 text-sm"
			data-workflow-activity-card={activity.origin}
		>
			<div className="flex flex-wrap items-center gap-2">
				{activity.error ? <FiAlertTriangle className="text-warning shrink-0" size={14} aria-hidden="true" /> : null}
				<span className="min-w-0 flex-1 font-medium wrap-break-word">{activity.title}</span>
				{onInspectExecution ? (
					<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onInspectExecution}>
						Details
					</button>
				) : null}
			</div>

			{activity.summary ? (
				<p className="text-base-content/70 mt-1 text-xs wrap-break-word">{activity.summary}</p>
			) : null}

			<MessageMediaContent items={activity.media ?? []} />

			{activity.error || activity.content !== undefined || children ? (
				<details className="mt-2 text-xs">
					<summary className="cursor-pointer">Additional details</summary>
					<div className="mt-2 space-y-2">
						{activity.error ? <p className="text-error wrap-break-word">{activity.error.message}</p> : null}
						{activity.content !== undefined ? <WorkflowValue value={activity.content} label="Recorded output" /> : null}
						{children}
					</div>
				</details>
			) : null}
		</article>
	);
}
