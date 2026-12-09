import type { SessionListItem } from '@/spec/session_base';
import type { SessionID } from '@/spec/session_core';

/**
 * BaseSession Store read projections.
 *
 * Workflow execution listing belongs to `session_workflow.ts`.
 */

/** @public */
export interface BaseListSessionsRequest {
	pageSize?: number;
	pageToken?: string;
}

/** @public */
export interface BaseSearchSessionsRequest {
	query: string;
	pageSize?: number;
	pageToken?: string;
}

/** @public */
export interface BaseListTurnsRequest {
	sessionID: SessionID;
	activeOnly?: boolean;
	limit?: number;
}

/** @public */
export interface BaseSessionPage {
	items: SessionListItem[];
	nextPageToken?: string;
}

/** @public */
export interface ListSessionsRequest {
	pageSize?: number;
	pageToken?: string;
}

/** @public */
export interface SearchSessionsRequest {
	query: string;
	pageSize?: number;
	pageToken?: string;
}

/** @public */
export interface ListExecutionsRequest {
	sessionID: SessionID;
	activeOnly?: boolean;
	limit?: number;
}
