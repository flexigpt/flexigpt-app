import type { SessionConversationMessage, SessionListItem, SessionTurnListItem } from '@/spec/session';
import type { SessionID, TurnID } from '@/spec/session_base';

export interface SessionStoreConversationProjection {
	schemaVersion: string;
	sessionID: SessionID;
	sessionRevision: number;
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

export type SessionStoreSessionListItem = SessionListItem;

/**
 * Store search uses the canonical BaseSession list projection. It does not
 * expose a separate persisted Conversation aggregate.
 */
export interface SessionStoreSessionPage {
	items: SessionStoreSessionListItem[];
	nextPageToken?: string;
}

export interface SessionStoreListTurnsRequest {
	sessionID: SessionID;
	activeOnly?: boolean;
	limit?: number;
}

export type SessionStoreTurnListItem = SessionTurnListItem;
