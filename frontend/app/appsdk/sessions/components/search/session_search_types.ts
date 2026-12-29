import type { ReactNode } from 'react';

import type { SearchSessionListItem } from '@/appsdk/sessions/components/search/session_search_utils';
import type { SessionListItem } from '@/appsdk/sessions/spec/base';
import type { SessionID, SessionOwner } from '@/appsdk/sessions/spec/base_core';

export interface SessionSearchHandle {
	focusInput(): void;
}

/** @public */
export interface SessionSearchLabels {
	search: string;
	searchPlaceholder: string;
	empty: string;
	matches: string;
	searched: string;

	delete: string;
	deleteTitle: string;
	deleteMessage: (title?: string) => string;

	loadFailed: string;
	searchFailed: string;
	openFailed: string;

	ownerMismatch: string;

	titles?: string;
	titleMatches?: string;
	typeToSearch?: string;
	searchAllHint?: string;
	noMatches?: string;
	working?: string;
	loadMore?: string;
	endOfResults?: string;
	retry?: string;
}

export interface SessionSearchConfig {
	/**
	 * Required, exact backend owner.
	 *
	 * An empty owner must never become an unscoped request.
	 */
	owner: SessionOwner;

	labels: SessionSearchLabels;

	/**
	 * Product-specific title fallback.
	 */
	getTitle: (title?: string) => string;

	/**
	 * Applied before remote search and cache lookup.
	 * Local title matching continues to use the authored query.
	 */
	normalizeQuery?: (query: string) => string;

	formatDate?: (date: Date) => string;

	/**
	 * Optional additional non-interactive result metadata.
	 */
	renderMetadata?: (item: SearchSessionListItem) => ReactNode;

	/**
	 * Additional application restrictions.
	 *
	 * Owner validation and open-session protection are always applied
	 * even when this callback returns true.
	 */
	canDelete?: (item: SessionListItem) => boolean;

	onDeleteAttempt?: (sessionID: SessionID) => void;

	onError?: (operation: 'open' | 'delete', error: unknown, sessionID: SessionID) => void;
}

export interface SessionSearchProps {
	config: SessionSearchConfig;

	onSelectSession: (item: SessionListItem) => Promise<void> | void;

	/**
	 * Application-owned invalidation signal.
	 * This does not request runtime hydration.
	 */
	refreshKey?: number | string;

	openSessionIds?: readonly SessionID[];

	compact?: boolean;

	onDeleted?: (sessionID: SessionID) => void;
}
