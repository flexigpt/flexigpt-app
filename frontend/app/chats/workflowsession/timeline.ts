import type { ConversationMessage } from '@/spec/session';
import type { WorkflowActivity, WorkflowSessionSnapshot } from '@/spec/workflowsession';
import {
	WorkflowActionKind,
	WorkflowActivityKind,
	WorkflowActivityPhase,
	WorkflowActivityVisibility,
	WorkflowExecutionOutcomeKind,
	WorkflowWorkItemType,
} from '@/spec/workflowsession';

import { projectSessionSnapshotToConversation } from '@/chats/workflowsession/base_projection';
import { workflowSessionDisplayName } from '@/chats/workflowsession/workflowsession_presentation';

type WorkflowTimelineOrigin = 'workflow' | 'workflow-tool' | 'request' | 'result' | 'recovery';

export interface WorkflowTimelineActivity {
	id: string;
	occurredAt: string;
	origin: WorkflowTimelineOrigin;
	title: string;
	state?: string;
	summary?: string;
	content?: unknown;
	error?: {
		message: string;
	};
	workflowDisplayName?: string;
	participantDisplayName?: string;
	executionID?: string;
}

export type WorkflowTimelineItem =
	| {
			kind: 'message';
			id: string;
			occurredAt: string;
			message: ConversationMessage;
			messageIndex: number;
	  }
	| {
			kind: 'activity';
			id: string;
			occurredAt: string;
			activity: WorkflowTimelineActivity;
	  };

function timestamp(value: string | undefined): number {
	const parsed = Date.parse(value ?? '');

	return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function activityTitle(activity: WorkflowActivity): string {
	switch (activity.kind) {
		case WorkflowActivityKind.Action:
			return activity.action?.title?.trim() || 'Workflow step';

		case WorkflowActivityKind.Wait:
			return 'Request';

		case WorkflowActivityKind.Workflow:
			return activity.workflow?.summary?.trim() || 'Workflow activity';

		default:
			return 'Workflow activity';
	}
}

function activityOrigin(activity: WorkflowActivity): WorkflowTimelineOrigin {
	switch (activity.kind) {
		case WorkflowActivityKind.Action:
			return activity.action?.actionKind === WorkflowActionKind.Tool ? 'workflow-tool' : 'workflow';

		case WorkflowActivityKind.Wait:
			return 'request';

		case WorkflowActivityKind.Workflow:
			return activity.workflow?.phase === WorkflowActivityPhase.Triggered ? 'recovery' : 'workflow';

		default:
			return 'workflow';
	}
}

function activityState(activity: WorkflowActivity): string | undefined {
	switch (activity.kind) {
		case WorkflowActivityKind.Action:
			return activity.action?.outcome;

		case WorkflowActivityKind.Wait:
			return activity.wait?.status;

		case WorkflowActivityKind.Workflow:
			return activity.workflow?.phase;

		default:
			return undefined;
	}
}

function activityContent(activity: WorkflowActivity): unknown {
	switch (activity.kind) {
		case WorkflowActivityKind.Action:
			return activity.action?.output;

		case WorkflowActivityKind.Wait:
			return activity.wait?.summary;

		case WorkflowActivityKind.Workflow:
			return activity.workflow?.output;

		default:
			return undefined;
	}
}

function activityError(activity: WorkflowActivity): { message: string } | undefined {
	const error = activity.action?.error ?? activity.wait?.error ?? activity.workflow?.error;
	const message = error?.message?.trim();

	return message ? { message } : undefined;
}

function timelineActivityFromRuntime(
	activity: WorkflowActivity,
	workflowDisplayName: string
): WorkflowTimelineActivity | undefined {
	/*
	 * Start records with no summary or output duplicate the admitted user
	 * message for ordinary Base Workflow submissions. Keep meaningful starts,
	 * decisions, waits, retries, and direct activity.
	 */
	if (
		activity.kind === WorkflowActivityKind.Workflow &&
		activity.workflow?.phase === WorkflowActivityPhase.Started &&
		!activity.workflow.summary?.trim() &&
		activity.workflow.output === undefined
	) {
		return undefined;
	}

	return {
		id: activity.id,
		occurredAt: activity.createdAt,
		origin: activityOrigin(activity),
		title: activityTitle(activity),
		state: activityState(activity),
		workflowDisplayName,
		participantDisplayName:
			typeof activity.participantDisplayName === 'string'
				? activity.participantDisplayName.trim() || undefined
				: undefined,
		summary:
			activity.kind === WorkflowActivityKind.Action
				? activity.action?.summary
				: activity.kind === WorkflowActivityKind.Workflow
					? activity.workflow?.summary
					: activity.wait?.summary && typeof activity.wait.summary === 'string'
						? activity.wait.summary
						: undefined,
		content: activityContent(activity),
		error: activityError(activity),
		executionID: activity.executionID,
	};
}

function terminalActivityForExecution(
	snapshot: WorkflowSessionSnapshot,
	workflowDisplayName: string
): WorkflowTimelineActivity[] {
	const activities: WorkflowTimelineActivity[] = [];

	for (const execution of snapshot.workflow.executions) {
		if (!execution.outcome) {
			continue;
		}

		const hasBaseTurn = execution.workItems.some(item => item.type === WorkflowWorkItemType.BaseTurn);
		const hasVisibleTerminalActivity = snapshot.workflow.activities.some(
			activity =>
				activity.executionID === execution.id &&
				(activity.action?.outcome === 'completed' ||
					activity.action?.outcome === 'failed' ||
					activity.workflow?.phase === WorkflowActivityPhase.Signal)
		);

		if (hasBaseTurn && hasVisibleTerminalActivity) {
			continue;
		}

		const lastOutput = execution.programFrames.findLast(frame => frame.output !== undefined)?.output;
		const outcome =
			execution.outcome.kind === WorkflowExecutionOutcomeKind.Completed
				? 'Completed'
				: execution.outcome.kind === WorkflowExecutionOutcomeKind.Cancelled
					? 'Cancelled'
					: 'Failed';

		activities.push({
			id: `execution-outcome:${execution.id}`,
			occurredAt: execution.outcome.completedAt,
			origin: 'result',
			title: `${workflowDisplayName} ${outcome.toLowerCase()}`,
			state: outcome,
			summary: execution.outcome.message,
			content: lastOutput,
			error: execution.outcome.error?.message ? { message: execution.outcome.error.message } : undefined,
			workflowDisplayName,
			executionID: execution.id,
		});
	}

	return activities;
}

export function projectBaseConversationTimeline(messages: ConversationMessage[]): WorkflowTimelineItem[] {
	return messages.map((message, messageIndex) => ({
		kind: 'message',
		id: `message:${message.id}`,
		occurredAt: message.createdAt,
		message,
		messageIndex,
	}));
}

export function projectWorkflowSessionTimeline(
	snapshot: WorkflowSessionSnapshot,
	preprojectedMessages?: ConversationMessage[]
): WorkflowTimelineItem[] {
	const messages = preprojectedMessages ?? projectSessionSnapshotToConversation(snapshot.base).messages;

	const items: Array<WorkflowTimelineItem & { occurrence: number }> = [];
	const workflowDisplayName = workflowSessionDisplayName(snapshot.selection);
	let occurrence = 0;

	for (const item of projectBaseConversationTimeline(messages)) {
		items.push({
			...item,
			occurrence: occurrence++,
		});
	}

	for (const activity of snapshot.workflow.activities) {
		if (activity.visibility === WorkflowActivityVisibility.Audit) {
			continue;
		}

		const projected = timelineActivityFromRuntime(activity, workflowDisplayName);
		if (!projected) {
			continue;
		}

		items.push({
			kind: 'activity',
			id: `activity:${projected.id}`,
			occurredAt: projected.occurredAt,
			activity: projected,
			occurrence: occurrence++,
		});
	}

	for (const activity of terminalActivityForExecution(snapshot, workflowDisplayName)) {
		items.push({
			kind: 'activity',
			id: `activity:${activity.id}`,
			occurredAt: activity.occurredAt,
			activity,
			occurrence: occurrence++,
		});
	}

	return items
		.toSorted((left, right) => {
			const leftTime = timestamp(left.occurredAt);
			const rightTime = timestamp(right.occurredAt);

			return leftTime === rightTime ? left.occurrence - right.occurrence : leftTime - rightTime;
		})
		.map(({ occurrence: _occurrence, ...item }) => item);
}
