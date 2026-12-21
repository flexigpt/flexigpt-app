import type { TurnID } from '@/appsdk/sessions/base_core';
import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type {
	UnifiedSessionSnapshot,
	WorkflowExecutionPresentation,
	WorkflowWorkItemID,
	WorkflowWorkItemType,
} from '@/appsdk/sessions/workflow';
import type { MessageMediaItem } from '@/chats/messages/message_media_utils';
import { RoleEnum, Status } from '@/appsdk/models/inference';
import {
	WorkflowActivityVisibility,
	WorkflowExecutionOutcomeKind,
	WorkflowWorkItemType as WorkItemType,
} from '@/appsdk/sessions/workflow';
import { projectSessionSnapshotToConversation } from '@/chats/workflowsession/conversation_projection';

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

function isVisibleConversationMessage(message: UIConversationMessage): boolean {
	if (message.role === RoleEnum.Assistant) {
		return true;
	}

	if (message.role !== RoleEnum.User && message.role !== RoleEnum.Tool) {
		return false;
	}

	// Result-only input records have a footer, not an empty text bubble.
	return Boolean(
		message.uiContent?.trim() ||
		(message.attachmentHandles?.length ?? 0) > 0 ||
		(message.attachments?.length ?? 0) > 0 ||
		(message.uiToolOutputs?.length ?? 0) > 0 ||
		message.error ||
		message.status === Status.InProgress
	);
}

export function workflowExecutionIDForMessage(
	snapshot: UnifiedSessionSnapshot,
	message: UIConversationMessage
): string | undefined {
	const inputOwner = snapshot.workflow.executions.find(execution => execution.origin?.inputMessageID === message.id);
	if (inputOwner) {
		return inputOwner.id;
	}

	if (!message.modelOperationID) {
		return undefined;
	}

	const turn = snapshot.base.turns.find(candidate =>
		candidate.modelOperations?.some(operation => operation.id === message.modelOperationID)
	);
	if (!turn) {
		return undefined;
	}

	return snapshot.presentation.executions.find(presentation =>
		presentation.workItems.some(item => item.baseTurnID === turn.id)
	)?.executionID;
}

function executionMessages(
	snapshot: UnifiedSessionSnapshot,
	presentation: WorkflowExecutionPresentation,
	messages: UIConversationMessage[]
): UIConversationMessage[] {
	const turnIDs = new Set(presentation.workItems.flatMap(item => (item.baseTurnID ? [item.baseTurnID] : [])));
	const operationIDs = new Set(
		snapshot.base.turns
			.filter(turn => turnIDs.has(turn.id))
			.flatMap(turn => (turn.modelOperations ?? []).map(operation => operation.id))
	);

	return messages.filter(
		message =>
			message.role === RoleEnum.Assistant &&
			message.modelOperationID !== undefined &&
			operationIDs.has(message.modelOperationID)
	);
}

function hasAnswer(message: UIConversationMessage): boolean {
	return Boolean(
		message.uiContent?.trim() ||
		(message.outputs?.length ?? 0) > 0 ||
		(message.uiToolCalls?.length ?? 0) > 0 ||
		(message.uiToolOutputs?.length ?? 0) > 0
	);
}

export function projectBaseConversationTimeline(messages: UIConversationMessage[]): WorkflowTimelineItem[] {
	return messages.flatMap((message, messageIndex) =>
		isVisibleConversationMessage(message)
			? [
					{
						kind: 'message' as const,
						id: messageTimelineID(message),
						occurredAt: message.createdAt,
						message,
						messageIndex,
						tieBreaker: String(messageIndex).padStart(12, '0'),
					},
				]
			: []
	);
}

export function projectWorkflowSessionTimeline(
	snapshot: UnifiedSessionSnapshot,
	preprojectedMessages?: UIConversationMessage[]
): WorkflowTimelineItem[] {
	const messages = preprojectedMessages ?? projectSessionSnapshotToConversation(snapshot.base).messages;
	const items = projectBaseConversationTimeline(messages);
	const presentations = new Map(
		snapshot.presentation.executions.map(presentation => [presentation.executionID, presentation])
	);
	const executions = new Map(snapshot.workflow.executions.map(execution => [execution.id, execution]));
	const operationStarts = new Map(
		snapshot.base.turns.flatMap(turn =>
			(turn.modelOperations ?? []).map(
				operation => [operation.id, operation.startedAt || operation.current.createdAt] as const
			)
		)
	);

	for (const item of items) {
		if (item.kind !== 'message' || item.message.role !== RoleEnum.Assistant) {
			continue;
		}

		const startedAt = item.message.modelOperationID ? operationStarts.get(item.message.modelOperationID) : undefined;
		if (startedAt) {
			item.occurredAt = startedAt;
			item.occurredAtUnixMilli = timestamp(startedAt);
		}
	}

	// Keep one terminal milestone for an independent named Tool step.
	// Lifecycle, waits, private turns, decisions, transformations, and raw
	// outputs are inspection material, not conversation entries.
	const milestones = new Map<string, WorkflowTimelineActivity>();

	for (const source of snapshot.presentation.timeline) {
		const activity = source.activity;
		if (
			!activity ||
			activity.visibility === WorkflowActivityVisibility.Audit ||
			activity.wait ||
			!activity.executionID ||
			!activity.action
		) {
			continue;
		}

		const presentation = presentations.get(activity.executionID);
		const execution = executions.get(activity.executionID);
		const step = presentation?.workItems.find(item => item.id === activity.workItemID);
		const action = activity.action;

		if (
			!presentation ||
			execution?.origin?.inputMessageID ||
			presentation.foreground ||
			step?.type !== WorkItemType.Tool ||
			!action.title?.trim() ||
			action.outcome === undefined ||
			(!action.summary?.trim() && !action.error)
		) {
			continue;
		}

		const projected: WorkflowTimelineActivity = {
			id: `milestone:${activity.executionID}:${step.id}`,
			occurredAt: activity.createdAt,
			origin: WorkflowTimelineActivityOrigin.WorkflowTool,
			title: action.title.trim(),
			summary: action.summary?.trim(),
			workflowDisplayName: presentation.workflow?.workflowName,
			executionID: activity.executionID,
			workItemID: step.id,
			workItemType: step.type,
			...(action.error ? { error: { message: action.error.message } } : {}),
		};
		const key = projected.id;
		const previous = milestones.get(key);
		if (!previous || timestamp(projected.occurredAt) >= timestamp(previous.occurredAt)) {
			milestones.set(key, projected);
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

	for (const presentation of presentations.values()) {
		const outcome = presentation.outcome;
		if (!outcome) {
			continue;
		}

		const assistantMessages = executionMessages(snapshot, presentation, messages);
		const terminalMessagePresent = assistantMessages.some(
			message =>
				message.status === Status.Failed || message.status === Status.Cancelled || message.status === Status.Incomplete
		);
		const completed = outcome.kind === WorkflowExecutionOutcomeKind.Completed;
		const cancelled = outcome.kind === WorkflowExecutionOutcomeKind.Cancelled;
		const execution = executions.get(presentation.executionID);
		const conversationBacked = Boolean(execution?.origin?.inputMessageID || presentation.foreground);
		const milestoneFailurePresent = [...milestones.values()].some(
			activity => activity.executionID === presentation.executionID && activity.error !== undefined
		);

		if (terminalMessagePresent || milestoneFailurePresent) {
			continue;
		}
		// A successful run does not need a completion card. An existing
		// assistant row handles its own empty-answer state.
		if (
			completed &&
			(!conversationBacked ||
				assistantMessages.length > 0 ||
				presentation.result?.present ||
				assistantMessages.some(a => {
					return hasAnswer(a);
				}))
		) {
			continue;
		}

		const activity: WorkflowTimelineActivity = {
			id: `execution-notice:${presentation.executionID}`,
			occurredAt: outcome.completedAt,
			origin: WorkflowTimelineActivityOrigin.Workflow,
			title: completed ? 'No answer was returned' : cancelled ? 'Work stopped' : 'The workflow could not finish',
			workflowDisplayName: presentation.workflow?.workflowName,
			executionID: presentation.executionID,
			...(outcome.error ? { error: { message: outcome.error.message } } : {}),
		};

		items.push({
			kind: 'activity',
			id: `activity:${activity.id}`,
			occurredAt: activity.occurredAt,
			activity,
		});
	}

	return items.toSorted((left, right) => {
		const difference =
			(left.occurredAtUnixMilli ?? timestamp(left.occurredAt)) -
			(right.occurredAtUnixMilli ?? timestamp(right.occurredAt));
		return difference || (left.tieBreaker ?? left.id).localeCompare(right.tieBreaker ?? right.id);
	});
}
