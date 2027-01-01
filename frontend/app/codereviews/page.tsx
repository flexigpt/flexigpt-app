import type { Ref } from 'react';
import { forwardRef, useCallback } from 'react';

import { formatDateAsString } from '@/appsdk/app/lib/date_utils';
import type { DocumentWorkspaceHandle } from '@/appsdk/app/components/tabs/document_tabs_page';
import { DocumentTabsPage } from '@/appsdk/app/components/tabs/document_tabs_page';

import type {
	SessionSearchConfig,
	SessionSearchHandle,
	SessionSearchProps,
} from '@/appsdk/sessions/components/search/session_search_types';
import { SessionSearch } from '@/appsdk/sessions/components/search/session_search';

import type { ReviewDocumentSnapshot } from '@/codereviews/session/review_document';
import type { ReviewTab } from '@/codereviews/tabs/review_tabs';
import { ReviewWorkspace } from '@/codereviews/components/review_workspace';
import { REVIEW_SESSION_OWNER } from '@/codereviews/spec';
import {
	existingReviewTab,
	projectReviewTab,
	reviewTabsPersistence,
	reviewTabsPolicy,
} from '@/codereviews/tabs/review_tabs';

function reviewTitle(value?: string): string {
	return value?.trim() || 'Code review';
}

const searchConfig: SessionSearchConfig = {
	owner: REVIEW_SESSION_OWNER,

	labels: {
		search: 'Search code reviews',
		searchPlaceholder: 'Search code reviews...',
		empty: 'Open and save a review to see it here.',
		matches: 'Code review matches',
		searched: 'Searched code reviews',

		delete: 'Delete review',
		deleteTitle: 'Delete review?',
		deleteMessage: title =>
			`Delete "${reviewTitle(title)}" and its complete review history? Remote comments and applied file changes are not affected.`,

		loadFailed: 'Code reviews could not be loaded.',
		searchFailed: 'Code review search failed.',
		openFailed: 'The code review could not be opened.',
		ownerMismatch: 'This Session belongs to another application.',

		titles: 'Recent reviews',
		titleMatches: 'Title matches',
		working: 'AI review in progress',
	},

	getTitle: reviewTitle,
	normalizeQuery: value => value.trim(),
	formatDate: date => formatDateAsString(date),

	renderMetadata: item =>
		item.turnCount > 0 ? (
			<span className="hidden whitespace-nowrap md:inline">
				{item.turnCount} AI turn{item.turnCount === 1 ? '' : 's'}
			</span>
		) : null,
};

const ReviewSearch = forwardRef<SessionSearchHandle, Omit<SessionSearchProps, 'config'>>(
	function ReviewSearch(props, ref) {
		return <SessionSearch {...props} config={searchConfig} ref={ref} />;
	}
);

interface ReviewHostProps {
	tab: ReviewTab;
	active: boolean;
	workspaceRef: Ref<DocumentWorkspaceHandle>;
	update: (project: (previous: ReviewTab) => ReviewTab) => void;
}

function ReviewTabHost({ tab, active, workspaceRef, update }: ReviewHostProps) {
	const stateChanged = useCallback(
		(state: ReviewDocumentSnapshot, composerDirty: boolean) => {
			update(previous => projectReviewTab(previous, state, composerDirty));
		},
		[update]
	);

	return <ReviewWorkspace ref={workspaceRef} document={tab.document} active={active} onStateChange={stateChanged} />;
}

function renderWorkspace(
	tab: ReviewTab,
	active: boolean,
	ref: Ref<DocumentWorkspaceHandle>,
	update: (project: (previous: ReviewTab) => ReviewTab) => void
) {
	return <ReviewTabHost tab={tab} active={active} workspaceRef={ref} update={update} />;
}

function requiresConfirmation(tab: ReviewTab): boolean {
	const state = tab.document.getSnapshot();

	return Boolean(state.dirty || state.acting || state.board?.pendingOperation || state.session.recovery);
}

function canRename(tab: ReviewTab): boolean {
	return ['draft', 'ready'].includes(tab.document.getSnapshot().session.phase);
}

// oxlint-disable-next-line no-restricted-exports
export default function CodeReviewsPage() {
	return (
		<DocumentTabsPage
			owner={REVIEW_SESSION_OWNER}
			policy={reviewTabsPolicy}
			persistence={reviewTabsPersistence}
			createExisting={existingReviewTab}
			searchComponent={ReviewSearch}
			renderWorkspace={renderWorkspace}
			requiresConfirmation={requiresConfirmation}
			canRename={canRename}
			labels={{
				singular: 'review',
				newDocument: 'New review',
				tabs: 'Code review tabs',
				busy: 'Review work in progress',
				discard:
					'Unsaved review changes and composer drafts will be discarded. Saved comments and Session history will remain available.',
			}}
		/>
	);
}
