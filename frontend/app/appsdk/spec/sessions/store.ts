import type { SessionID, SessionRevision, TurnID } from '@/appsdk/spec/sessions/base_core';
import type {
	WorkflowExecutionID,
	WorkflowExecutionOutcome,
	WorkflowExecutionState,
} from '@/appsdk/spec/sessions/workflow';

export interface WorkflowSessionListItem {
	id: SessionID;
	revision: SessionRevision;
	workflowRevision?: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	workflowUpdatedAt: string;
	executionCount: number;
	activeExecutionIDs?: WorkflowExecutionID[];
	turnCount?: number;
	activeTurnIDs?: TurnID[];
}

export interface WorkflowSessionPage {
	items: WorkflowSessionListItem[];
	nextPageToken?: string;
}

export interface WorkflowExecutionListItem {
	id: WorkflowExecutionID;
	revision: SessionRevision;
	state: WorkflowExecutionState;
	createdAt: string;
	updatedAt: string;
	outcome?: WorkflowExecutionOutcome;
	waitCount: number;
}

export interface ListWorkflowSessionsRequest {
	pageSize?: number;
	pageToken?: string;
}

export interface SearchWorkflowSessionsRequest {
	query: string;
	pageSize?: number;
	pageToken?: string;
}

export interface ListWorkflowExecutionsRequest {
	sessionID: SessionID;
	activeOnly?: boolean;
	limit?: number;
}
