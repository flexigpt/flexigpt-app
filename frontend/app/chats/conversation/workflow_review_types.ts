import type { SessionID, SessionOpaqueJSON, WaitID } from '@/appsdk/spec/sessions/base_core';
import type { SessionWaitKind, SessionWaitResolution, TurnWait } from '@/appsdk/spec/sessions/base_tool';
import type {
	WorkflowActionDescriptor,
	WorkflowExecutionID,
	WorkflowResponseTarget,
	WorkflowWaitKind,
	WorkflowWaitPresentation,
	WorkflowWaitResolution,
} from '@/appsdk/spec/sessions/workflow';

export enum WorkflowSessionReviewOwner {
	Response = 'response',
	Workflow = 'workflow',
}

interface WorkflowSessionReviewItemBase {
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
	/** Explicit public links only. A mirrored Workflow wait can own the resolution. */
	toolTarget?: WorkflowResponseTarget;
	toolCallIDs?: string[];
}

interface WorkflowSessionResponseReviewItem extends WorkflowSessionReviewItemBase {
	owner: WorkflowSessionReviewOwner.Response;
	target: WorkflowResponseTarget;
	baseWait: TurnWait;
}

interface WorkflowSessionExecutionReviewItem extends WorkflowSessionReviewItemBase {
	owner: WorkflowSessionReviewOwner.Workflow;
	executionID: WorkflowExecutionID;
	workflowWait: WorkflowWaitPresentation;
}

export type WorkflowSessionReviewItem = WorkflowSessionResponseReviewItem | WorkflowSessionExecutionReviewItem;

export type WorkflowSessionReviewAction =
	| {
			owner: WorkflowSessionReviewOwner.Response;
			item: WorkflowSessionResponseReviewItem;
			resolution: SessionWaitResolution;
			input?: SessionOpaqueJSON;
	  }
	| {
			owner: WorkflowSessionReviewOwner.Workflow;
			item: WorkflowSessionExecutionReviewItem;
			resolution: WorkflowWaitResolution;
			input?: SessionOpaqueJSON;
	  };
