import type { MarkdownPlugin } from '@/appsdk/app/components/markdown/core/contracts';
import { createMarkdownRenderer } from '@/appsdk/app/components/markdown/core/create_renderer';
import { shikiPlugin } from '@/appsdk/app/components/markdown/features/highlight/plugin';
import { hostLinksPlugin } from '@/appsdk/app/components/markdown/features/markdown/host_links';
import { gfmPlugin, headingSlugsPlugin } from '@/appsdk/app/components/markdown/features/markdown/syntax';
import { tablesPlugin } from '@/appsdk/app/components/markdown/features/tables/plugin';

const readOnlyPresentation: MarkdownPlugin = {
	name: 'read-only-presentation',

	code: {
		copy: true,
		download: true,
	},

	diff: null,
	rawHtml: null,

	components: {
		img: ({ alt }) => (
			<span className="text-base-content/60 text-xs">{alt ? `[Image: ${alt}]` : '[Image omitted]'}</span>
		),
	},

	streaming: {
		cardMode: 'plain',
	},
};

export const { MarkdownContent, CodeBlock } = createMarkdownRenderer(
	shikiPlugin,
	hostLinksPlugin,
	gfmPlugin,
	headingSlugsPlugin,
	tablesPlugin,
	readOnlyPresentation
);
