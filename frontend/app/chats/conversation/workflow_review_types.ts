import type { SessionID, SessionOpaqueJSON, TurnID, WaitID } from '@/appsdk/sessions/base_core';
import type { SessionWaitKind, SessionWaitResolution, TurnWait } from '@/appsdk/sessions/base_tool';
import type {
	WorkflowActionDescriptor,
	WorkflowExecutionID,
	WorkflowWait,
	WorkflowWaitKind,
	WorkflowWaitResolution,
} from '@/appsdk/sessions/workflow';

export enum WorkflowSessionReviewOwner {
	Turn = 'turn',
	Workflow = 'workflow',
}

/** @public */
export interface WorkflowSessionReviewItemBase {
	key: string;
	sessionID: SessionID;
	title: string;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	createdAt: string;
	waitID: WaitID;
	requestKind: SessionWaitKind | WorkflowWaitKind;
	workflowDisplayName?: string;
	participantDisplayName?: string;
	assigneeUsers?: string[];
	assigneeRoles?: string[];
	actions?: WorkflowActionDescriptor[];
}

/** @public */
export interface WorkflowSessionTurnReviewItem extends WorkflowSessionReviewItemBase {
	owner: WorkflowSessionReviewOwner.Turn;
	turnID: TurnID;
	baseWait: TurnWait;
}

/** @public */
export interface WorkflowSessionExecutionReviewItem extends WorkflowSessionReviewItemBase {
	owner: WorkflowSessionReviewOwner.Workflow;
	executionID: WorkflowExecutionID;
	workflowWait: WorkflowWait;
}

export type WorkflowSessionReviewItem = WorkflowSessionTurnReviewItem | WorkflowSessionExecutionReviewItem;

/** @public */
export interface WorkflowSessionTurnReviewAction {
	owner: WorkflowSessionReviewOwner.Turn;
	item: WorkflowSessionTurnReviewItem;
	resolution: SessionWaitResolution;
	input?: SessionOpaqueJSON;
}

/** @public */
export interface WorkflowSessionExecutionReviewAction {
	owner: WorkflowSessionReviewOwner.Workflow;
	item: WorkflowSessionExecutionReviewItem;
	resolution: WorkflowWaitResolution;
	input?: SessionOpaqueJSON;
}

export type WorkflowSessionReviewAction = WorkflowSessionTurnReviewAction | WorkflowSessionExecutionReviewAction;
