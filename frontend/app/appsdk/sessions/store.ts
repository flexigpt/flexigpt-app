import type { Session, SessionListItem } from '@/appsdk/sessions/base';
import type { SessionID, SessionRevision, TurnID } from '@/appsdk/sessions/base_core';
import type {
	WorkflowExecutionID,
	WorkflowExecutionOutcome,
	WorkflowExecutionState,
	WorkflowState,
} from '@/appsdk/sessions/workflow';

/**
 * Session Store read and export projections.
 */

export interface ListBaseSessionsRequest {
	pageSize?: number;
	pageToken?: string;
}

export interface SearchBaseSessionsRequest {
	query: string;
	pageSize?: number;
	pageToken?: string;
}

export interface ListBaseTurnsRequest {
	sessionID: SessionID;
	activeOnly?: boolean;
	limit?: number;
}

export interface BaseSessionPage {
	items: SessionListItem[];
	nextPageToken?: string;
}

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

export interface SemanticSessionExport {
	base: Session;
	workflow?: WorkflowState;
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
