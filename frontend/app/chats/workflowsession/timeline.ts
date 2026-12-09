import type { UIConversationMessage } from '@/spec/session_base';
import type {
	UnifiedSessionSnapshot,
	WorkflowActivity,
	WorkflowExecution,
	WorkflowWorkItem,
} from '@/spec/session_workflow';
import {
	WorkflowActionKind,
	WorkflowActivityKind,
	WorkflowActivityPhase,
	WorkflowActivityVisibility,
	WorkflowExecutionOutcomeKind,
	WorkflowExecutionState,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/spec/session_workflow';

import { projectSessionSnapshotToConversation } from '@/chats/workflowsession/base_projection';
import { workflowSessionDisplayName } from '@/chats/workflowsession/workflowsession_presentation';

export enum WorkflowTimelineActivityOrigin {
	Model = 'model',
	Execution = 'execution',
	Workflow = 'workflow',
	WorkflowTool = 'workflowTool',
	WorkflowDecision = 'workflowDecision',
	WorkflowTransformation = 'workflowTransformation',
	Request = 'request',
	Result = 'result',
	Recovery = 'recovery',
}

interface WorkflowTimelineActivityError {
	message: string;
}

export interface WorkflowTimelineActivity {
	id: string;
	occurredAt: string;
	origin: WorkflowTimelineActivityOrigin;
	title: string;
	state?: string;
	summary?: string;
	content?: unknown;
	error?: WorkflowTimelineActivityError;
	workflowDisplayName?: string;
	participantDisplayName?: string;
	executionID?: string;
	workItemType?: WorkflowWorkItemType;
}

interface WorkflowMessageTimelineItem {
	kind: 'message';
	id: string;
	occurredAt: string;
	message: UIConversationMessage;
	messageIndex: number;
}

interface WorkflowActivityTimelineItem {
	kind: 'activity';
	id: string;
	occurredAt: string;
	activity: WorkflowTimelineActivity;
}

export type WorkflowTimelineItem = WorkflowMessageTimelineItem | WorkflowActivityTimelineItem;

function timestamp(value: string | undefined): number {
	const parsed = Date.parse(value ?? '');

	return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function executionProgressSummary(execution: WorkflowExecution): string | undefined {
	const total = execution.workItems.length;
	if (total === 0) {
		return undefined;
	}

	let completed = 0;
	let running = 0;
	let waiting = 0;
	let ready = 0;

	for (const workItem of execution.workItems) {
		switch (workItem.state) {
			case WorkflowWorkItemState.Completed:
				completed += 1;
				break;
			case WorkflowWorkItemState.Binding:
			case WorkflowWorkItemState.Dispatched:
			case WorkflowWorkItemState.Reconciling:
				running += 1;
				break;
			case WorkflowWorkItemState.Waiting:
			case WorkflowWorkItemState.ResourceWaiting:
			case WorkflowWorkItemState.RetryWaiting:
				waiting += 1;
				break;
			case WorkflowWorkItemState.Ready:
				ready += 1;
				break;
			default:
				break;
		}
	}

	const parts = [`${completed} of ${total} step${total === 1 ? '' : 's'} completed`];
	if (running > 0) {
		parts.push(`${running} running`);
	}
	if (waiting > 0) {
		parts.push(`${waiting} waiting`);
	}
	if (ready > 0) {
		parts.push(`${ready} ready`);
	}

	return parts.join(' · ');
}

function executionStateSummary(execution: WorkflowExecution): string | undefined {
	switch (execution.state) {
		case WorkflowExecutionState.Queued:
			return 'Queued for workflow scheduling.';
		case WorkflowExecutionState.Waiting:
			return 'Waiting for a workflow response or dependency.';
		case WorkflowExecutionState.Paused:
			return 'Workflow scheduling is paused.';
		case WorkflowExecutionState.Cancelling:
			return 'Cancellation and cleanup are in progress.';
		default:
			return undefined;
	}
}

function executionStartActivities(
	snapshot: UnifiedSessionSnapshot,
	messages: UIConversationMessage[],
	workflowDisplayName: string
): WorkflowTimelineActivity[] {
	return snapshot.workflow.executions.flatMap(execution => {
		const hasBaseTurn = execution.workItems.some(item => item.type === WorkflowWorkItemType.BaseTurn);
		const hasPublishedInput = Boolean(
			execution.origin?.inputMessageID && messages.some(message => message.id === execution.origin?.inputMessageID)
		);
		const hasMeaningfulRuntimeStart = snapshot.workflow.activities.some(
			activity =>
				activity.executionID === execution.id &&
				activity.kind === WorkflowActivityKind.Workflow &&
				activity.workflow?.phase === WorkflowActivityPhase.Started &&
				(Boolean(activity.workflow.summary?.trim()) ||
					activity.workflow.output !== undefined ||
					activity.workflow.error !== undefined)
		);

		if ((hasBaseTurn && hasPublishedInput) || hasMeaningfulRuntimeStart) {
			return [];
		}

		const summary = executionProgressSummary(execution) ?? executionStateSummary(execution);

		return [
			{
				id: `execution-start:${execution.id}`,
				occurredAt: execution.createdAt,
				origin: WorkflowTimelineActivityOrigin.Execution,
				title: execution.parentExecutionID ? 'Child execution started' : 'Execution started',
				state: execution.state,
				...(summary ? { summary } : {}),
				workflowDisplayName,
				executionID: execution.id,
			},
		];
	});
}

function executionResultValue(execution: WorkflowExecution): unknown {
	return execution.programFrames.findLast(frame => frame.output !== undefined)?.output;
}

function workItemForActivity(
	snapshot: UnifiedSessionSnapshot,
	activity: WorkflowActivity
): WorkflowWorkItem | undefined {
	if (!activity.executionID || !activity.workItemID) {
		return undefined;
	}

	return snapshot.workflow.executions
		.find(execution => execution.id === activity.executionID)
		?.workItems.find(workItem => workItem.id === activity.workItemID);
}

function workItemTitle(type: WorkflowWorkItemType): string {
	switch (type) {
		case WorkflowWorkItemType.BaseTurn:
			return 'Model response';
		case WorkflowWorkItemType.Tool:
			return 'Workflow Tool';
		case WorkflowWorkItemType.Transform:
			return 'Workflow transformation';
		case WorkflowWorkItemType.Condition:
			return 'Workflow decision';
		case WorkflowWorkItemType.ChildCall:
			return 'Child workflow';
		case WorkflowWorkItemType.StateUpdate:
			return 'Workflow update';
		case WorkflowWorkItemType.Wait:
			return 'Workflow wait';
		case WorkflowWorkItemType.Emit:
			return 'Workflow event';
		case WorkflowWorkItemType.Compensation:
			return 'Workflow compensation';
		case WorkflowWorkItemType.Reconciliation:
			return 'Workflow reconciliation';
		default:
			return 'Workflow step';
	}
}

function workItemOrigin(type: WorkflowWorkItemType): WorkflowTimelineActivityOrigin {
	switch (type) {
		case WorkflowWorkItemType.BaseTurn:
			return WorkflowTimelineActivityOrigin.Model;
		case WorkflowWorkItemType.Tool:
			return WorkflowTimelineActivityOrigin.WorkflowTool;
		case WorkflowWorkItemType.Condition:
			return WorkflowTimelineActivityOrigin.WorkflowDecision;
		case WorkflowWorkItemType.Transform:
		case WorkflowWorkItemType.StateUpdate:
			return WorkflowTimelineActivityOrigin.WorkflowTransformation;
		case WorkflowWorkItemType.Wait:
			return WorkflowTimelineActivityOrigin.Request;
		case WorkflowWorkItemType.Compensation:
		case WorkflowWorkItemType.Reconciliation:
			return WorkflowTimelineActivityOrigin.Recovery;
		default:
			return WorkflowTimelineActivityOrigin.Workflow;
	}
}

function activityTitle(activity: WorkflowActivity, workItem: WorkflowWorkItem | undefined): string {
	const actionTitle = activity.action?.title?.trim();
	if (actionTitle) {
		return actionTitle;
	}

	switch (activity.kind) {
		case WorkflowActivityKind.Wait:
			return 'Request';
		case WorkflowActivityKind.Workflow:
			return activity.workflow?.summary?.trim() || 'Workflow activity';
		default:
			return workItem ? workItemTitle(workItem.type) : 'Workflow activity';
	}
}

function activityOrigin(
	activity: WorkflowActivity,
	workItem: WorkflowWorkItem | undefined
): WorkflowTimelineActivityOrigin {
	if (workItem) {
		return workItemOrigin(workItem.type);
	}

	switch (activity.kind) {
		case WorkflowActivityKind.Action:
			return activity.action?.actionKind === WorkflowActionKind.Tool
				? WorkflowTimelineActivityOrigin.WorkflowTool
				: WorkflowTimelineActivityOrigin.Workflow;
		case WorkflowActivityKind.Wait:
			return WorkflowTimelineActivityOrigin.Request;
		case WorkflowActivityKind.Workflow:
			return WorkflowTimelineActivityOrigin.Workflow;
		default:
			return WorkflowTimelineActivityOrigin.Workflow;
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
	snapshot: UnifiedSessionSnapshot,
	activity: WorkflowActivity,
	workflowDisplayName: string
): WorkflowTimelineActivity | undefined {
	const workItem = workItemForActivity(snapshot, activity);
	const waitSummary = activity.wait?.summary;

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
		origin: activityOrigin(activity, workItem),
		title: activityTitle(activity, workItem),
		state: activityState(activity),
		workflowDisplayName,
		summary:
			activity.kind === WorkflowActivityKind.Action
				? activity.action?.summary
				: activity.kind === WorkflowActivityKind.Workflow
					? activity.workflow?.summary
					: typeof waitSummary === 'string'
						? waitSummary
						: undefined,
		content: activityContent(activity),
		error: activityError(activity),
		executionID: activity.executionID,
		workItemType: workItem?.type,
	};
}

function terminalActivityForExecution(
	snapshot: UnifiedSessionSnapshot,
	workflowDisplayName: string
): WorkflowTimelineActivity[] {
	const activities: WorkflowTimelineActivity[] = [];

	for (const execution of snapshot.workflow.executions) {
		if (!execution.outcome) {
			continue;
		}

		const hasBaseTurn = execution.workItems.some(item => item.type === WorkflowWorkItemType.BaseTurn);
		const lastOutput = executionResultValue(execution);
		const suppressOrdinaryForegroundCompletion =
			hasBaseTurn &&
			execution.outcome.kind === WorkflowExecutionOutcomeKind.Completed &&
			lastOutput === undefined &&
			execution.outcome.error === undefined;

		if (suppressOrdinaryForegroundCompletion) {
			continue;
		}

		const outcome =
			execution.outcome.kind === WorkflowExecutionOutcomeKind.Completed
				? 'Completed'
				: execution.outcome.kind === WorkflowExecutionOutcomeKind.Cancelled
					? 'Cancelled'
					: 'Failed';

		activities.push({
			id: `execution-outcome:${execution.id}`,
			occurredAt: execution.outcome.completedAt,
			origin: WorkflowTimelineActivityOrigin.Result,
			title: `${workflowDisplayName} ${outcome.toLowerCase()}`,
			state: outcome,
			summary:
				execution.outcome.message?.trim() ||
				(execution.outcome.kind === WorkflowExecutionOutcomeKind.Completed
					? 'Completed without a published result.'
					: execution.outcome.kind === WorkflowExecutionOutcomeKind.Cancelled
						? 'Execution was cancelled.'
						: 'Execution failed.'),
			content: lastOutput,
			error: execution.outcome.error?.message ? { message: execution.outcome.error.message } : undefined,
			workflowDisplayName,
			executionID: execution.id,
		});
	}

	return activities;
}

export function projectBaseConversationTimeline(messages: UIConversationMessage[]): WorkflowTimelineItem[] {
	return messages.map((message, messageIndex) => ({
		kind: 'message',
		id: `message:${message.id}`,
		occurredAt: message.createdAt,
		message,
		messageIndex,
	}));
}

export function projectWorkflowSessionTimeline(
	snapshot: UnifiedSessionSnapshot,
	preprojectedMessages?: UIConversationMessage[]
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

	for (const activity of executionStartActivities(snapshot, messages, workflowDisplayName)) {
		items.push({
			kind: 'activity',
			id: `activity:${activity.id}`,
			occurredAt: activity.occurredAt,
			activity,
			occurrence: occurrence++,
		});
	}

	for (const activity of snapshot.workflow.activities) {
		if (activity.visibility === WorkflowActivityVisibility.Audit) {
			continue;
		}

		const projected = timelineActivityFromRuntime(snapshot, activity, workflowDisplayName);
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
