import { forwardRef } from 'react';

import { formatDateAsString } from '@/appsdk/app/lib/date_utils';

import type {
	SessionSearchConfig,
	SessionSearchHandle,
	SessionSearchProps,
} from '@/appsdk/sessions/components/search/session_search_types';
import { SessionSearch } from '@/appsdk/sessions/components/search/session_search';

import { DIAGRAM_SESSION_OWNER } from '@/diagrams/spec';

type DiagramSearchProps = Omit<SessionSearchProps, 'config'>;

function diagramTitle(title?: string): string {
	return title?.trim() || 'Diagram';
}

const config: SessionSearchConfig = {
	owner: DIAGRAM_SESSION_OWNER,

	labels: {
		search: 'Search diagrams',
		searchPlaceholder: 'Search diagrams...',
		empty: 'Save a diagram or start an AI request to see it here.',
		matches: 'Diagram matches',
		searched: 'Searched diagrams',

		delete: 'Delete diagram',
		deleteTitle: 'Delete diagram?',
		deleteMessage: title =>
			`Delete "${diagramTitle(title)}" and its complete version history? This action cannot be undone.`,

		loadFailed: 'Diagrams could not be loaded.',
		searchFailed: 'Diagram search failed. Please try again.',
		openFailed: 'The diagram could not be opened.',
		ownerMismatch: 'This diagram belongs to another application.',

		titles: 'Recent diagrams',
		titleMatches: 'Title matches',
		working: 'Diagram generation in progress',
	},

	getTitle: diagramTitle,

	normalizeQuery: query => query.trim(),

	formatDate: date => formatDateAsString(date),

	renderMetadata: item =>
		item.turnCount > 0 ? (
			<span className="hidden whitespace-nowrap md:inline">
				{item.turnCount} turn{item.turnCount === 1 ? '' : 's'}
			</span>
		) : null,
};

export const DiagramSearch = forwardRef<SessionSearchHandle, DiagramSearchProps>(function DiagramSearch(props, ref) {
	return <SessionSearch {...props} config={config} ref={ref} />;
});
