import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { MarkdownShikiHighlight } from '@/appsdk/app/components/markdown_v2/code/markdown_highlight';

/**
 * General-purpose source code presentation.
 */
export const codePlugin: MarkdownPlugin = {
	name: 'code',

	highlighter: MarkdownShikiHighlight,

	code: {
		copy: true,
		download: true,
		viewportMargin: '800px 0px',
	},
};

export const basePlugins: readonly MarkdownPlugin[] = Object.freeze([codePlugin]);
