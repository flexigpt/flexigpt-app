import type { TurnID } from '@/spec/session/base_core';
import type { UIConversationMessage } from '@/spec/session/ui_conversation';
import type {
	UnifiedSessionSnapshot,
	WorkflowActivity,
	WorkflowExecution,
	WorkflowExecutionPresentation,
	WorkflowWorkItem,
	WorkflowWorkItemID,
} from '@/spec/session/workflow';
import { RoleEnum } from '@/spec/inference';
import {
	WorkflowActivityActionKind,
	WorkflowActivityKind,
	WorkflowActivityPhase,
	WorkflowActivityVisibility,
	WorkflowExecutionOutcomeKind,
	WorkflowExecutionState,
	WorkflowWaitKind,
	WorkflowWaitStatus,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/spec/session/workflow';

import type { MessageMediaItem } from '@/chats/messages/message_media_content';
import { mediaItemsFromToolOutputItems } from '@/chats/messages/message_media_content';
import { projectSessionSnapshotToConversation } from '@/chats/workflowsession/base_projection';
import { workflowWorkItemTurnID } from '@/chats/workflowsession/workflowsession_lifecycle';

export enum WorkflowTimelineActivityOrigin {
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
	workItemID?: WorkflowWorkItemID;
	turnID?: TurnID;
	media?: MessageMediaItem[];
}

interface WorkflowMessageTimelineItem {
	kind: 'message';
	id: string;
	occurredAt: string;
	message: UIConversationMessage;
	messageIndex: number;
	occurredAtUnixMilli?: number;
	tieBreaker?: string;
}

interface WorkflowActivityTimelineItem {
	kind: 'activity';
	id: string;
	occurredAt: string;
	activity: WorkflowTimelineActivity;
	occurredAtUnixMilli?: number;
	tieBreaker?: string;
}

export type WorkflowTimelineItem = WorkflowMessageTimelineItem | WorkflowActivityTimelineItem;

function timestamp(value: string | undefined): number {
	const parsed = Date.parse(value ?? '');

	return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

interface WorkflowTimelineOccurrence {
	occurredAtUnixMilli: number;
	tieBreaker: string;
}

function workflowTimelineOccurrences(snapshot: UnifiedSessionSnapshot): {
	messages: Map<string, WorkflowTimelineOccurrence>;
	activities: Map<string, WorkflowTimelineOccurrence>;
} {
	const messages = new Map<string, WorkflowTimelineOccurrence>();
	const activities = new Map<string, WorkflowTimelineOccurrence>();

	for (const item of snapshot.presentation.timeline) {
		const occurrence = {
			occurredAtUnixMilli: item.occurredAtUnixMilli,
			tieBreaker: item.tieBreaker,
		};

		if (item.message) {
			messages.set(item.message.id, occurrence);
		}
		if (item.activity) {
			activities.set(item.activity.id, occurrence);
		}
	}

	return { messages, activities };
}

function executionPresentation(
	snapshot: UnifiedSessionSnapshot,
	executionID: string | undefined
): WorkflowExecutionPresentation | undefined {
	if (!executionID) {
		return undefined;
	}

	return snapshot.presentation.executions.find(presentation => presentation.executionID === executionID);
}

function workflowDisplayNameForExecution(snapshot: UnifiedSessionSnapshot, executionID: string | undefined): string {
	return executionPresentation(snapshot, executionID)?.workflow?.workflowName.trim() || 'Workflow';
}

function workItemPresentation(
	snapshot: UnifiedSessionSnapshot,
	executionID: string | undefined,
	workItemID: string | undefined
) {
	return executionPresentation(snapshot, executionID)?.workItems.find(workItem => workItem.id === workItemID);
}

function messageTimelineID(message: UIConversationMessage): string {
	if (message.role === RoleEnum.Assistant && message.modelOperationID) {
		return `message:operation:${message.modelOperationID}`;
	}

	return `message:${message.id}`;
}

function executionProgressSummary(presentation: WorkflowExecutionPresentation | undefined): string | undefined {
	const progress = presentation?.progress;
	if (!progress || progress.totalWorkItems === 0) {
		return undefined;
	}

	const parts = [`${progress.completedWorkItems} steps completed`];
	if (progress.runningWorkItems > 0) {
		parts.push(`${progress.runningWorkItems} running`);
	}
	if (progress.waitingWorkItems > 0) {
		parts.push(`${progress.waitingWorkItems} waiting`);
	}
	if (progress.failedWorkItems > 0) {
		parts.push(`${progress.failedWorkItems} failed`);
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

function executionTriggerSummary(snapshot: UnifiedSessionSnapshot, execution: WorkflowExecution): string | undefined {
	if (!execution.trigger) {
		return undefined;
	}

	const registration = snapshot.workflow.triggers.find(trigger => trigger.id === execution.trigger?.registrationID);

	return registration?.displayName.trim() || 'Workflow trigger';
}

function executionStartActivities(
	snapshot: UnifiedSessionSnapshot,
	messages: UIConversationMessage[]
): WorkflowTimelineActivity[] {
	return snapshot.workflow.executions.flatMap(execution => {
		const presentation = executionPresentation(snapshot, execution.id);
		const workflowDisplayName = workflowDisplayNameForExecution(snapshot, execution.id);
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

		if (hasPublishedInput || hasMeaningfulRuntimeStart) {
			return [];
		}

		const summary = [
			executionTriggerSummary(snapshot, execution)
				? `Started by ${executionTriggerSummary(snapshot, execution)}`
				: undefined,
			executionProgressSummary(presentation) ?? executionStateSummary(execution),
		]
			.filter((value): value is string => Boolean(value))
			.join(' · ');

		return [
			{
				id: `execution-start:${execution.id}`,
				occurredAt: execution.createdAt,
				origin: WorkflowTimelineActivityOrigin.Execution,
				title: execution.parentExecutionID
					? 'Child execution started'
					: execution.trigger
						? 'Triggered execution started'
						: 'Execution started',
				state: execution.state,
				...(summary ? { summary } : {}),
				workflowDisplayName,
				executionID: execution.id,
			},
		];
	});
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

function workflowWaitForActivity(snapshot: UnifiedSessionSnapshot, activity: WorkflowActivity) {
	if (!activity.executionID || !activity.wait?.waitID) {
		return undefined;
	}

	return snapshot.workflow.executions
		.find(execution => execution.id === activity.executionID)
		?.waits.find(wait => wait.id === activity.wait?.waitID);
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

const USER_VISIBLE_WORK_ITEM_TYPES = new Set<WorkflowWorkItemType>([
	WorkflowWorkItemType.Tool,
	WorkflowWorkItemType.Transform,
	WorkflowWorkItemType.Condition,
	WorkflowWorkItemType.ChildCall,
	WorkflowWorkItemType.Wait,
	WorkflowWorkItemType.Compensation,
	WorkflowWorkItemType.Reconciliation,
]);

function workItemActivityKey(executionID: string, workItemID: string): string {
	return `${executionID}:${workItemID}`;
}

function shouldProjectSyntheticWorkItem(
	snapshot: UnifiedSessionSnapshot,
	execution: WorkflowExecution,
	item: WorkflowWorkItem
): boolean {
	if (item.type === WorkflowWorkItemType.BaseTurn) {
		const turnID =
			workItemPresentation(snapshot, execution.id, item.id)?.baseTurnID ?? workflowWorkItemTurnID(execution, item);
		const turn = snapshot.base.turns.find(candidate => candidate.id === turnID);
		return turn?.scope.isolated === true;
	}

	if (!USER_VISIBLE_WORK_ITEM_TYPES.has(item.type)) {
		return false;
	}

	return (
		item.state !== WorkflowWorkItemState.Ready ||
		item.dispatchedAt !== undefined ||
		item.completedAt !== undefined ||
		item.output !== undefined ||
		item.error !== undefined
	);
}

function workItemStateSummary(item: WorkflowWorkItem): string | undefined {
	switch (item.state) {
		case WorkflowWorkItemState.Binding:
			return 'Preparing this workflow step.';
		case WorkflowWorkItemState.Dispatched:
			return 'This workflow step is running.';
		case WorkflowWorkItemState.RetryWaiting:
			return 'Waiting before the next workflow retry.';
		case WorkflowWorkItemState.ResourceWaiting:
			return 'Waiting for workflow capacity.';
		case WorkflowWorkItemState.Waiting:
			return 'Waiting for a workflow response or dependency.';
		case WorkflowWorkItemState.Reconciling:
			return 'Reconciling an external outcome.';
		case WorkflowWorkItemState.Completed:
			return 'Workflow step completed.';
		case WorkflowWorkItemState.Failed:
			return 'Workflow step failed.';
		case WorkflowWorkItemState.Uncertain:
			return 'The external outcome needs review.';
		case WorkflowWorkItemState.Cancelled:
			return 'Workflow step was cancelled.';
		case WorkflowWorkItemState.Blocked:
			return 'Workflow step is blocked.';
		default:
			return undefined;
	}
}

function syntheticWorkItemActivities(
	snapshot: UnifiedSessionSnapshot,
	runtimeWorkItemKeys: ReadonlySet<string>
): WorkflowTimelineActivity[] {
	const activities: WorkflowTimelineActivity[] = [];

	for (const execution of snapshot.workflow.executions) {
		for (const item of execution.workItems) {
			const key = workItemActivityKey(execution.id, item.id);
			if (!shouldProjectSyntheticWorkItem(snapshot, execution, item) || runtimeWorkItemKeys.has(key)) {
				continue;
			}

			const presentation = workItemPresentation(snapshot, execution.id, item.id);
			const workflowDisplayName = workflowDisplayNameForExecution(snapshot, execution.id);
			activities.push({
				id: `work-item:${key}`,
				// A WorkItem can update repeatedly. Its creation time is stable,
				// so an update does not move its card in the timeline.
				occurredAt: item.createdAt,
				origin: workItemOrigin(item.type),
				title:
					item.type === WorkflowWorkItemType.BaseTurn
						? presentation?.displayName?.trim() || 'Isolated model response'
						: presentation?.displayName?.trim() || workItemTitle(item.type),
				state: item.state,
				summary: workItemStateSummary(item),
				...(item.error?.message ? { error: { message: item.error.message } } : {}),
				workflowDisplayName,
				...(item.type === WorkflowWorkItemType.BaseTurn && presentation?.displayName
					? { participantDisplayName: presentation.displayName }
					: {}),
				executionID: execution.id,
				workItemType: item.type,
				workItemID: item.id,
				turnID: presentation?.baseTurnID ?? workflowWorkItemTurnID(execution, item),
			});
		}
	}

	return activities;
}

function activityTitle(
	snapshot: UnifiedSessionSnapshot,
	activity: WorkflowActivity,
	workItem: WorkflowWorkItem | undefined
): string {
	const actionTitle = activity.action?.title?.trim();
	if (actionTitle) {
		return actionTitle;
	}
	const presentation = workItemPresentation(snapshot, activity.executionID, workItem?.id);

	switch (activity.kind) {
		case WorkflowActivityKind.Wait:
			if (workflowWaitForActivity(snapshot, activity)?.request.kind !== WorkflowWaitKind.Human) {
				return 'Request';
			}

			return activity.wait?.status === WorkflowWaitStatus.Resolved ? 'Human response' : 'Human response request';

		case WorkflowActivityKind.Workflow:
			return activity.workflow?.summary?.trim() || 'Workflow activity';
		default:
			return presentation?.displayName?.trim() || (workItem ? workItemTitle(workItem.type) : 'Workflow activity');
	}
}

function activityOrigin(
	snapshot: UnifiedSessionSnapshot,
	activity: WorkflowActivity,
	workItem: WorkflowWorkItem | undefined
): WorkflowTimelineActivityOrigin {
	if (workItem) {
		return workItemOrigin(workItem.type);
	}

	switch (activity.kind) {
		case WorkflowActivityKind.Wait:
			if (workflowWaitForActivity(snapshot, activity)?.request.kind !== WorkflowWaitKind.Human) {
				return WorkflowTimelineActivityOrigin.Request;
			}

			return activity.wait?.status === WorkflowWaitStatus.Resolved
				? WorkflowTimelineActivityOrigin.HumanResponse
				: WorkflowTimelineActivityOrigin.Request;

		case WorkflowActivityKind.Action:
			return activity.action?.actionKind === WorkflowActivityActionKind.Tool
				? WorkflowTimelineActivityOrigin.WorkflowTool
				: WorkflowTimelineActivityOrigin.Workflow;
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
	activity: WorkflowActivity
): WorkflowTimelineActivity | undefined {
	const workItem = workItemForActivity(snapshot, activity);
	const presentation = workItemPresentation(snapshot, activity.executionID, workItem?.id);
	const workflowDisplayName = workflowDisplayNameForExecution(snapshot, activity.executionID);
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
		origin: activityOrigin(snapshot, activity, workItem),
		title: activityTitle(snapshot, activity, workItem),
		state: activityState(activity),
		workflowDisplayName,
		...(workItem?.type === WorkflowWorkItemType.BaseTurn && presentation?.displayName
			? { participantDisplayName: presentation.displayName }
			: {}),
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
		workItemID: workItem?.id,
		turnID: workItem
			? (snapshot.workflow.executions
					.find(execution => execution.id === activity.executionID)
					?.attempts.findLast(attempt => attempt.workItemID === workItem.id && attempt.baseTurnID)?.baseTurnID ??
				workItem.input.baseTurn?.reference?.turnID)
			: undefined,
		media: mediaItemsFromToolOutputItems(workItem?.output?.tool?.contents),
	};
}

function terminalActivityForExecution(snapshot: UnifiedSessionSnapshot): WorkflowTimelineActivity[] {
	const activities: WorkflowTimelineActivity[] = [];

	for (const execution of snapshot.workflow.executions) {
		if (!execution.outcome) {
			continue;
		}

		const presentation = executionPresentation(snapshot, execution.id);
		const result = presentation?.result;
		const workflowDisplayName = workflowDisplayNameForExecution(snapshot, execution.id);
		const hasBaseTurn = execution.workItems.some(item => item.type === WorkflowWorkItemType.BaseTurn);
		const suppressOrdinaryForegroundCompletion =
			presentation?.foreground === true &&
			execution.workItems.length === 1 &&
			hasBaseTurn &&
			execution.outcome.kind === WorkflowExecutionOutcomeKind.Completed &&
			!result?.present &&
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
					? result?.present
						? 'The declared business result is available.'
						: 'Completed without declared business output.'
					: execution.outcome.kind === WorkflowExecutionOutcomeKind.Cancelled
						? 'Execution was cancelled.'
						: 'Execution failed.'),
			content: result?.present ? result.value : undefined,
			error: execution.outcome.error?.message ? { message: execution.outcome.error.message } : undefined,
			workflowDisplayName,
			executionID: execution.id,
			media:
				result?.media?.flatMap(media =>
					mediaItemsFromToolOutputItems(media.contents, `workflow-result:${execution.id}:${media.workItemID}`)
				) ?? [],
		});
	}

	return activities;
}

function projectAuthoritativeWorkflowSessionTimeline(
	snapshot: UnifiedSessionSnapshot,
	messages: UIConversationMessage[]
): WorkflowTimelineItem[] {
	const messagesByID = new Map(messages.map(message => [message.id, message] as const));
	const includedMessageIDs = new Set<string>();
	const includedActivityIDs = new Set<string>();
	const items: Array<WorkflowTimelineItem & { occurrence: number }> = [];
	let occurrence = 0;

	const append = (
		item: WorkflowTimelineItem,
		source?: {
			occurredAtUnixMilli: number;
			tieBreaker: string;
		}
	) => {
		items.push({
			...item,
			...(source
				? {
						occurredAtUnixMilli: source.occurredAtUnixMilli,
						tieBreaker: source.tieBreaker,
					}
				: {}),
			occurrence: occurrence++,
		});
	};

	for (const timelineItem of snapshot.presentation.timeline) {
		if (timelineItem.message) {
			const message = messagesByID.get(timelineItem.message.id);

			if (!message || includedMessageIDs.has(message.id)) {
				continue;
			}

			includedMessageIDs.add(message.id);
			append(
				{
					kind: 'message',
					id: messageTimelineID(message),
					occurredAt: message.createdAt,
					message,
					messageIndex: messages.findIndex(candidate => candidate.id === message.id),
				},
				timelineItem
			);
			continue;
		}

		if (!timelineItem.activity || includedActivityIDs.has(timelineItem.activity.id)) {
			continue;
		}

		const activity = timelineActivityFromRuntime(snapshot, timelineItem.activity);
		if (!activity) {
			continue;
		}

		includedActivityIDs.add(timelineItem.activity.id);
		append(
			{
				kind: 'activity',
				id: `activity:${activity.id}`,
				occurredAt: activity.occurredAt,
				activity,
			},
			timelineItem
		);
	}

	for (const [messageIndex, message] of messages.entries()) {
		if (includedMessageIDs.has(message.id)) {
			continue;
		}

		append({
			kind: 'message',
			id: messageTimelineID(message),
			occurredAt: message.createdAt,
			message,
			messageIndex,
		});
	}

	return items
		.toSorted((left, right) => {
			const leftTime = left.occurredAtUnixMilli ?? timestamp(left.occurredAt);
			const rightTime = right.occurredAtUnixMilli ?? timestamp(right.occurredAt);

			if (leftTime !== rightTime) {
				return leftTime - rightTime;
			}

			const tieBreak = (left.tieBreaker ?? left.id).localeCompare(right.tieBreaker ?? right.id);
			return tieBreak === 0 ? left.occurrence - right.occurrence : tieBreak;
		})
		.map(({ occurrence: _occurrence, ...item }) => item);
}

export function projectBaseConversationTimeline(messages: UIConversationMessage[]): WorkflowTimelineItem[] {
	return messages.map((message, messageIndex) => ({
		kind: 'message',
		id: messageTimelineID(message),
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
	const authoritativeTimeline = snapshot.presentation.timeline;

	if (authoritativeTimeline) {
		return projectAuthoritativeWorkflowSessionTimeline(snapshot, messages);
	}

	const items: Array<WorkflowTimelineItem & { occurrence: number }> = [];
	const occurrences = workflowTimelineOccurrences(snapshot);
	let occurrence = 0;
	const append = (item: WorkflowTimelineItem, known?: WorkflowTimelineOccurrence) => {
		items.push({
			...item,
			...(known
				? {
						occurredAtUnixMilli: known.occurredAtUnixMilli,
						tieBreaker: known.tieBreaker,
					}
				: {}),
			occurrence: occurrence++,
		});
	};

	for (const item of projectBaseConversationTimeline(messages)) {
		if (item.kind !== 'message') {
			continue;
		}
		append(item, occurrences.messages.get(item.message.id));
	}

	const runtimeWorkItemKeys = new Set(
		snapshot.workflow.activities
			.filter(activity => activity.visibility !== WorkflowActivityVisibility.Audit)
			.flatMap(activity =>
				activity.executionID && activity.workItemID
					? [workItemActivityKey(activity.executionID, activity.workItemID)]
					: []
			)
	);

	for (const activity of executionStartActivities(snapshot, messages)) {
		append({ kind: 'activity', id: `activity:${activity.id}`, occurredAt: activity.occurredAt, activity });
	}

	for (const activity of snapshot.workflow.activities) {
		if (activity.visibility === WorkflowActivityVisibility.Audit) {
			continue;
		}

		const projected = timelineActivityFromRuntime(snapshot, activity);
		if (!projected) {
			continue;
		}

		append(
			{ kind: 'activity', id: `activity:${projected.id}`, occurredAt: projected.occurredAt, activity: projected },
			occurrences.activities.get(activity.id)
		);
	}

	for (const activity of syntheticWorkItemActivities(snapshot, runtimeWorkItemKeys)) {
		append({ kind: 'activity', id: `activity:${activity.id}`, occurredAt: activity.occurredAt, activity });
	}

	for (const activity of terminalActivityForExecution(snapshot)) {
		append({ kind: 'activity', id: `activity:${activity.id}`, occurredAt: activity.occurredAt, activity });
	}

	return items
		.toSorted((left, right) => {
			const leftTime = timestamp(left.occurredAt);
			const rightTime = timestamp(right.occurredAt);

			const leftOccurrenceTime = left.occurredAtUnixMilli ?? leftTime;
			const rightOccurrenceTime = right.occurredAtUnixMilli ?? rightTime;

			if (leftOccurrenceTime !== rightOccurrenceTime) {
				return leftOccurrenceTime - rightOccurrenceTime;
			}

			const tieBreak = (left.tieBreaker ?? left.id).localeCompare(right.tieBreaker ?? right.id);

			return tieBreak === 0 ? left.occurrence - right.occurrence : tieBreak;
		})
		.map(({ occurrence: _occurrence, ...item }) => item);
}
