import type { TurnID } from '@/spec/session/base_core';
import type { UIConversationMessage } from '@/spec/session/ui_conversation';
import type {
	UnifiedSessionSnapshot,
	WorkflowActivity,
	WorkflowExecutionID,
	WorkflowExecutionPresentation,
	WorkflowWorkItemID,
	WorkflowWorkItemPresentation,
} from '@/spec/session/workflow';
import { RoleEnum } from '@/spec/inference';
import {
	WorkflowActivityKind,
	WorkflowActivityPhase,
	WorkflowActivityVisibility,
	WorkflowEntryPresentationMode,
	WorkflowExecutionOutcomeKind,
	WorkflowWaitKind,
	WorkflowWaitStatus,
	WorkflowWorkItemType,
} from '@/spec/session/workflow';

import type { MessageMediaItem } from '@/chats/messages/message_media_utils';
import { mediaItemsFromToolOutputItems } from '@/chats/messages/message_media_utils';
import { projectSessionSnapshotToConversation } from '@/chats/workflowsession/base_projection';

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

function timestamp(value: string): number {
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function messageTimelineID(message: UIConversationMessage): string {
	return message.role === RoleEnum.Assistant && message.modelOperationID
		? `message:operation:${message.modelOperationID}`
		: `message:${message.id}`;
}

function stepOrigin(type: WorkflowWorkItemType | undefined): WorkflowTimelineActivityOrigin {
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
		case WorkflowWorkItemType.Compensation:
		case WorkflowWorkItemType.Reconciliation:
			return WorkflowTimelineActivityOrigin.Recovery;
		default:
			return WorkflowTimelineActivityOrigin.Workflow;
	}
}

function projectActivity(
	activity: WorkflowActivity,
	presentation: WorkflowExecutionPresentation | undefined,
	step: WorkflowWorkItemPresentation | undefined,
	humanWait: boolean
): WorkflowTimelineActivity {
	const wait = activity.wait;
	const action = activity.action;
	const workflow = activity.workflow;
	const resolvedHumanWait = humanWait && wait?.status === WorkflowWaitStatus.Resolved;
	const workflowName = presentation?.workflow?.workflowName || 'Workflow';
	const origin = wait
		? resolvedHumanWait
			? WorkflowTimelineActivityOrigin.HumanResponse
			: WorkflowTimelineActivityOrigin.Request
		: stepOrigin(step?.type);
	const submissionFailedBeforeExecution =
		activity.kind === WorkflowActivityKind.Workflow &&
		workflow?.phase === WorkflowActivityPhase.Started &&
		workflow?.error !== undefined;
	const title = wait
		? humanWait
			? resolvedHumanWait
				? 'Human response'
				: 'Human response request'
			: 'Workflow request'
		: action?.title.trim() ||
			step?.displayName.trim() ||
			(submissionFailedBeforeExecution
				? 'Workflow submission failed'
				: activity.kind === WorkflowActivityKind.Workflow && workflow?.phase === WorkflowActivityPhase.Started
					? `${workflowName} started`
					: workflow?.summary?.trim() || 'Workflow activity');
	const error = action?.error ?? wait?.error ?? workflow?.error;

	return {
		id: activity.id,
		occurredAt: activity.createdAt,
		origin,
		title,
		state: wait?.status ?? action?.outcome ?? workflow?.phase,
		summary: wait?.summary ?? action?.summary ?? workflow?.summary,
		content: action?.output ?? workflow?.output,
		...(error ? { error: { message: error.message } } : {}),
		workflowDisplayName: workflowName,
		participantDisplayName: step?.displayName,
		executionID: activity.executionID,
		workItemType: step?.type,
		workItemID: step?.id,
		turnID: step?.baseTurnID,
	};
}

function isOrdinaryForegroundBaseExecution(
	presentation: WorkflowExecutionPresentation,
	presentationMode: WorkflowEntryPresentationMode | undefined
): boolean {
	return (
		presentation.foreground &&
		presentationMode === WorkflowEntryPresentationMode.WorkflowEntryPresentationModeOrdinaryMessage
	);
}

function executionStartActivity(
	presentation: WorkflowExecutionPresentation,
	triggered: boolean,
	presentationMode: WorkflowEntryPresentationMode | undefined
): WorkflowTimelineActivity | undefined {
	if (isOrdinaryForegroundBaseExecution(presentation, presentationMode)) {
		return undefined;
	}

	return {
		id: `execution-start:${presentation.executionID}`,
		occurredAt: presentation.createdAt,
		origin: WorkflowTimelineActivityOrigin.Execution,
		title: `${presentation.workflow?.workflowName || 'Workflow'} started`,
		state: presentation.state,
		summary: triggered ? 'Started automatically.' : 'Started.',
		workflowDisplayName: presentation.workflow?.workflowName || 'Workflow',
		executionID: presentation.executionID,
	};
}

function resultActivity(
	presentation: WorkflowExecutionPresentation,
	presentationMode: WorkflowEntryPresentationMode | undefined
): WorkflowTimelineActivity | undefined {
	const outcome = presentation.outcome;
	if (!outcome) {
		return undefined;
	}

	const result = presentation.result;
	const ordinaryForegroundCompletion =
		isOrdinaryForegroundBaseExecution(presentation, presentationMode) &&
		outcome.kind === WorkflowExecutionOutcomeKind.Completed &&
		!result?.present &&
		!outcome.error;

	if (ordinaryForegroundCompletion) {
		return undefined;
	}

	const name = presentation.workflow?.workflowName || 'Workflow';
	return {
		id: `execution-outcome:${presentation.executionID}`,
		occurredAt: outcome.completedAt,
		origin: WorkflowTimelineActivityOrigin.Result,
		title: `${name} result`,
		state: outcome.kind,
		summary:
			outcome.message ||
			(outcome.kind === WorkflowExecutionOutcomeKind.Completed
				? result?.present
					? 'The declared business result is available.'
					: 'Completed without declared business output.'
				: outcome.kind === WorkflowExecutionOutcomeKind.Cancelled
					? 'Execution was cancelled.'
					: 'Execution failed.'),
		content: result?.present ? result.value : undefined,
		...(outcome.error ? { error: { message: outcome.error.message } } : {}),
		workflowDisplayName: name,
		executionID: presentation.executionID,
		media:
			result?.media?.flatMap(media =>
				mediaItemsFromToolOutputItems(media.contents, `workflow-result:${presentation.executionID}:${media.workItemID}`)
			) ?? [],
	};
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
	preprojectedMessages?: UIConversationMessage[],
	presentationModesByExecutionID: ReadonlyMap<WorkflowExecutionID, WorkflowEntryPresentationMode> = new Map()
): WorkflowTimelineItem[] {
	const messages = preprojectedMessages ?? projectSessionSnapshotToConversation(snapshot.base).messages;
	const messagesByID = new Map(messages.map((message, messageIndex) => [message.id, { message, messageIndex }]));
	const presentations = new Map(
		snapshot.presentation.executions.map(presentation => [presentation.executionID, presentation])
	);
	const executions = new Map(snapshot.workflow.executions.map(execution => [execution.id, execution]));
	const turns = new Map(snapshot.base.turns.map(turn => [turn.id, turn]));
	const operationStarts = new Map(
		snapshot.base.turns.flatMap(turn =>
			(turn.modelOperations ?? []).map(
				operation => [operation.id, operation.startedAt || operation.current.createdAt] as const
			)
		)
	);
	const includedMessages = new Set<string>();
	const includedActivities = new Set<string>();
	const visibleExecutionStarts = new Set<string>();
	const items: WorkflowTimelineItem[] = [];

	for (const source of snapshot.presentation.timeline) {
		if (source.message) {
			const projected = messagesByID.get(source.message.id);
			if (!projected || includedMessages.has(source.message.id)) {
				continue;
			}

			includedMessages.add(source.message.id);
			const { message, messageIndex } = projected;
			const startedAt =
				message.role === RoleEnum.Assistant && message.modelOperationID
					? operationStarts.get(message.modelOperationID)
					: undefined;
			items.push({
				kind: 'message',
				id: messageTimelineID(message),
				occurredAt: startedAt ?? message.createdAt,
				occurredAtUnixMilli: startedAt ? timestamp(startedAt) : source.occurredAtUnixMilli,
				tieBreaker: startedAt ? messageTimelineID(message) : source.tieBreaker,
				message,
				messageIndex,
			});
			continue;
		}

		const activity = source.activity;
		if (!activity || activity.visibility === WorkflowActivityVisibility.Audit || includedActivities.has(activity.id)) {
			continue;
		}

		const presentation = activity.executionID ? presentations.get(activity.executionID) : undefined;
		const step = presentation?.workItems.find(item => item.id === activity.workItemID);
		const presentationMode = activity.executionID
			? presentationModesByExecutionID.get(activity.executionID)
			: undefined;
		const isolatedTurn = step?.baseTurnID ? turns.get(step.baseTurnID) : undefined;

		if (isolatedTurn?.scope.isolated && activity.kind !== WorkflowActivityKind.Wait) {
			continue;
		}
		const isExecutionStart =
			activity.kind === WorkflowActivityKind.Workflow &&
			activity.workflow?.phase === WorkflowActivityPhase.Started &&
			activity.executionID !== undefined;
		if (
			isExecutionStart &&
			!activity.workflow?.summary?.trim() &&
			activity.workflow?.output === undefined &&
			!activity.workflow?.error &&
			presentation !== undefined &&
			isOrdinaryForegroundBaseExecution(presentation, presentationMode)
		) {
			continue;
		}
		if (isExecutionStart && activity.executionID) {
			visibleExecutionStarts.add(activity.executionID);
		}

		const wait = activity.executionID
			? executions.get(activity.executionID)?.waits.find(candidate => candidate.id === activity.wait?.waitID)
			: undefined;
		const projected = projectActivity(activity, presentation, step, wait?.request.kind === WorkflowWaitKind.Human);
		includedActivities.add(activity.id);
		items.push({
			kind: 'activity',
			id: `activity:${projected.id}`,
			occurredAt: projected.occurredAt,
			occurredAtUnixMilli: source.occurredAtUnixMilli,
			tieBreaker: source.tieBreaker,
			activity: projected,
		});
	}

	for (const presentation of presentations.values()) {
		if (visibleExecutionStarts.has(presentation.executionID)) {
			continue;
		}

		const execution = executions.get(presentation.executionID);
		const activity = executionStartActivity(
			presentation,
			execution?.trigger !== undefined,
			presentationModesByExecutionID.get(presentation.executionID)
		);
		if (!activity) {
			continue;
		}

		items.push({
			kind: 'activity',
			id: `activity:${activity.id}`,
			occurredAt: activity.occurredAt,
			occurredAtUnixMilli: timestamp(activity.occurredAt),
			tieBreaker: activity.id,
			activity,
		});
	}

	for (const [messageIndex, message] of messages.entries()) {
		if (includedMessages.has(message.id)) {
			continue;
		}

		const startedAt = message.modelOperationID ? operationStarts.get(message.modelOperationID) : undefined;
		items.push({
			kind: 'message',
			id: messageTimelineID(message),
			occurredAt: startedAt ?? message.createdAt,
			message,
			messageIndex,
		});
	}

	for (const presentation of presentations.values()) {
		for (const step of presentation.workItems) {
			const turn = step.baseTurnID ? turns.get(step.baseTurnID) : undefined;
			if (!turn?.scope.isolated) {
				continue;
			}

			const activity: WorkflowTimelineActivity = {
				id: `participant:${presentation.executionID}:${step.id}`,
				occurredAt: step.createdAt,
				origin: WorkflowTimelineActivityOrigin.Model,
				title: step.displayName || 'Participant response',
				state: step.state,
				workflowDisplayName: presentation.workflow?.workflowName || 'Workflow',
				participantDisplayName: step.displayName || 'Participant',
				executionID: presentation.executionID,
				workItemID: step.id,
				workItemType: step.type,
				turnID: turn.id,
				...(step.error ? { error: { message: step.error.message } } : {}),
			};
			items.push({
				kind: 'activity',
				id: `activity:${activity.id}`,
				occurredAt: activity.occurredAt,
				activity,
			});
		}

		const activity = resultActivity(presentation, presentationModesByExecutionID.get(presentation.executionID));
		if (activity) {
			items.push({
				kind: 'activity',
				id: `activity:${activity.id}`,
				occurredAt: activity.occurredAt,
				activity,
			});
		}
	}

	return items.toSorted((left, right) => {
		const timeDifference =
			(left.occurredAtUnixMilli ?? timestamp(left.occurredAt)) -
			(right.occurredAtUnixMilli ?? timestamp(right.occurredAt));
		return timeDifference || (left.tieBreaker ?? left.id).localeCompare(right.tieBreaker ?? right.id);
	});
}
