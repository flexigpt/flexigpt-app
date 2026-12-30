import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import type { WorkflowWorkItemType } from '@/appsdk/sessions/spec/workflow';
import {
	WorkflowActivityVisibility,
	WorkflowExecutionOutcomeKind,
	WorkflowWorkItemType as WorkItemType,
} from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeView } from '@/appsdk/sessions/lib/session_runtime_store';

import type { MessageMediaItem } from '@/chats/messages/message_media_utils';

enum WorkflowTimelineActivityOrigin {
	Model = 'model',
	Execution = 'execution',
	Workflow = 'workflow',
	WorkflowTool = 'workflowTool',
	WorkflowDecision = 'workflowDecision',
	WorkflowTransformation = 'workflowTransformation',
	Request = 'request',
	HumanResponse = 'humanResponse',
	Result = 'result',
	Recovery = 'recovery',
}

export interface WorkflowTimelineActivity {
	id: string;
	occurredAt: string;
	origin: WorkflowTimelineActivityOrigin;
	title: string;
	state?: string;
	summary?: string;
	content?: unknown;
	error?: { message: string };
	workflowDisplayName?: string;
	participantDisplayName?: string;
	executionID?: string;
	workItemType?: WorkflowWorkItemType;
	workItemID?: string;
	media?: MessageMediaItem[];
}

export type WorkflowTimelineItem =
	| {
			kind: 'message';
			id: string;
			occurredAt: string;
			message: UIConversationMessage;
			messageIndex: number;
			occurredAtUnixMilli?: number;
			tieBreaker?: string;
	  }
	| {
			kind: 'activity';
			id: string;
			occurredAt: string;
			activity: WorkflowTimelineActivity;
			occurredAtUnixMilli?: number;
			tieBreaker?: string;
	  };

function timestamp(value: string): number {
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function visible(message: UIConversationMessage): boolean {
	if (message.role === RoleEnum.Assistant) {
		return true;
	}
	return (
		(message.role === RoleEnum.User || message.role === RoleEnum.Tool) &&
		Boolean(
			message.uiContent.trim() ||
			message.attachmentHandles?.length ||
			message.attachments?.length ||
			message.uiToolOutputs?.length ||
			message.error ||
			message.status === Status.InProgress
		)
	);
}

function projectBaseConversationTimeline(messages: UIConversationMessage[]): WorkflowTimelineItem[] {
	return messages.flatMap((message, messageIndex) =>
		visible(message)
			? [
					{
						kind: 'message' as const,
						id: `message:${message.id}`,
						occurredAt: message.createdAt,
						message,
						messageIndex,
						tieBreaker: String(messageIndex).padStart(12, '0'),
					},
				]
			: []
	);
}

export function projectRuntimeConversationTimeline(
	view: SessionRuntimeView,
	messages: UIConversationMessage[],
	executionIDForMessage: (messageID: string) => string | undefined
): WorkflowTimelineItem[] {
	const items = projectBaseConversationTimeline(messages);
	const sourceMessages = new Map(
		view.timeline.flatMap(item => (item.message ? [[item.message.id, item] as const] : []))
	);

	for (const item of items) {
		if (item.kind === 'message') {
			const source = sourceMessages.get(item.message.id);
			if (source) {
				item.occurredAtUnixMilli = source.occurredAtUnixMilli;
				item.tieBreaker = source.tieBreaker;
			}
		}
	}

	const executions = new Map(view.executions.map(execution => [execution.executionID, execution]));
	const milestones = new Map<string, WorkflowTimelineActivity>();

	for (const source of view.timeline) {
		const activity = source.activity;
		if (
			!activity?.executionID ||
			activity.visibility === WorkflowActivityVisibility.Audit ||
			activity.wait ||
			!activity.action
		) {
			continue;
		}
		const execution = executions.get(activity.executionID);
		const step = execution?.workItems.find(item => item.id === activity.workItemID);
		const action = activity.action;
		if (
			!execution ||
			execution.foreground ||
			step?.type !== WorkItemType.Tool ||
			!action.title.trim() ||
			action.outcome === undefined ||
			(!action.summary?.trim() && !action.error)
		) {
			continue;
		}

		const id = `milestone:${execution.executionID}:${step.id}`;
		const projected: WorkflowTimelineActivity = {
			id,
			occurredAt: activity.createdAt,
			origin: WorkflowTimelineActivityOrigin.WorkflowTool,
			title: action.title.trim(),
			summary: action.summary?.trim(),
			error: action.error ? { message: action.error.message } : undefined,
			executionID: execution.executionID,
			workItemID: step.id,
			workItemType: step.type,
			workflowDisplayName: execution.workflow?.workflowName,
		};
		const previous = milestones.get(id);
		if (!previous || timestamp(projected.occurredAt) >= timestamp(previous.occurredAt)) {
			milestones.set(id, projected);
		}
	}

	for (const activity of milestones.values()) {
		items.push({
			kind: 'activity',
			id: `activity:${activity.id}`,
			occurredAt: activity.occurredAt,
			activity,
		});
	}

	for (const execution of view.executions) {
		const outcome = execution.outcome;
		if (!outcome) {
			continue;
		}
		const assistants = messages.filter(
			message => message.role === RoleEnum.Assistant && executionIDForMessage(message.id) === execution.executionID
		);
		if (
			assistants.some(message => [Status.Failed, Status.Cancelled, Status.Incomplete].includes(message.status)) ||
			[...milestones.values()].some(activity => activity.executionID === execution.executionID && activity.error)
		) {
			continue;
		}

		const completed = outcome.kind === WorkflowExecutionOutcomeKind.Completed;
		if (completed && (!execution.foreground || assistants.length > 0 || execution.result?.present)) {
			continue;
		}

		const activity: WorkflowTimelineActivity = {
			id: `execution-notice:${execution.executionID}`,
			occurredAt: outcome.completedAt,
			origin: WorkflowTimelineActivityOrigin.Workflow,
			title: completed
				? 'No answer was returned'
				: outcome.kind === WorkflowExecutionOutcomeKind.Cancelled
					? 'Work stopped'
					: 'The workflow could not finish',
			executionID: execution.executionID,
			workflowDisplayName: execution.workflow?.workflowName,
			error: outcome.error ? { message: outcome.error.message } : undefined,
		};
		items.push({
			kind: 'activity',
			id: `activity:${activity.id}`,
			occurredAt: activity.occurredAt,
			activity,
		});
	}

	return items.toSorted(
		(left, right) =>
			(left.occurredAtUnixMilli ?? timestamp(left.occurredAt)) -
				(right.occurredAtUnixMilli ?? timestamp(right.occurredAt)) ||
			(left.tieBreaker ?? left.id).localeCompare(right.tieBreaker ?? right.id)
	);
}
