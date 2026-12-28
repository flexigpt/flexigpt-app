import type { MarkdownPlugin } from '@/appsdk/app/components/markdown/core/contracts';
import { MarkdownShikiHighlight } from '@/appsdk/app/components/markdown/features/highlight/markdown_highlight';

/**
 * Install Shiki independently of ordinary code presentation.
 *
 * Removing this plugin retains plain source, download, copy, and
 * expansion controls.
 */
export const shikiPlugin: MarkdownPlugin = {
	name: 'highlight-shiki',

	highlighter: MarkdownShikiHighlight,
};
