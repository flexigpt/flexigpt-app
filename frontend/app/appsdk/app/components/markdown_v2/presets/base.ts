import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { shikiPlugin } from '@/appsdk/app/components/markdown_v2/features/highlight/plugin';

/**
 * General-purpose source code presentation.
 */
export const codePlugin: MarkdownPlugin = {
	name: 'code',

	code: {
		copy: true,
		download: true,
		viewportMargin: '800px 0px',
	},
};

export const basePlugins: readonly MarkdownPlugin[] = Object.freeze([codePlugin, shikiPlugin]);
