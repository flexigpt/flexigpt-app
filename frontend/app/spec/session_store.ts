import type { SessionConversationMessage } from '@/spec/session_base';
import type { SessionID, SessionRevision, TurnID } from '@/spec/session_core';

/**
 * BaseSession Store read projections.
 *
 * Workflow execution listing belongs to `session_workflow.ts`.
 */

export interface SessionStoreConversationProjection {
	schemaVersion: string;
	sessionID: SessionID;
	sessionRevision: SessionRevision;
	title?: string;
	createdAt: string;
	updatedAt: string;
	messages: SessionConversationMessage[];
	associatedTurnIDs?: TurnID[];
}

export interface SessionStoreListSessionsRequest {
	pageSize?: number;
	pageToken?: string;
}

export interface SessionStoreSearchSessionsRequest {
	query: string;
	pageSize?: number;
	pageToken?: string;
}
