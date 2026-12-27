import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { createMarkdownRenderer } from '@/appsdk/app/components/markdown_v2/core/create_renderer';
import { hostLinksPlugin } from '@/appsdk/app/components/markdown_v2/features/markdown/host_links';
import {
	emojiPlugin,
	gfmPlugin,
	headingSlugsPlugin,
	rawHtmlPlugin,
	superscriptSubscriptPlugin,
} from '@/appsdk/app/components/markdown_v2/features/markdown/syntax';
import { mathPlugin } from '@/appsdk/app/components/markdown_v2/features/math/plugin';
import { tablesPlugin } from '@/appsdk/app/components/markdown_v2/features/tables/plugin';
import { basePlugins } from '@/appsdk/app/components/markdown_v2/presets/base';

/**
 * The ordering preserves the original structural and rich transforms.
 *
 * Remark:
 * GFM, math, inline code math, supersub, emoji.
 *
 * Rehype:
 * raw HTML, sanitizer, heading slugs, KaTeX.
 */
export const richPlugins: readonly MarkdownPlugin[] = Object.freeze([
	...basePlugins,

	hostLinksPlugin,
	rawHtmlPlugin,

	gfmPlugin,
	headingSlugsPlugin,
	mathPlugin,
	superscriptSubscriptPlugin,
	emojiPlugin,

	tablesPlugin,
]);

export const richMarkdown = createMarkdownRenderer(...richPlugins);

export const {
	createMarkdownConfig,
	defaultMarkdownConfig,
	useMarkdownConfig,
	MarkdownProvider,
	EnhancedMarkdown,
	BoundedMarkdown,
	MarkdownContent,
	MessageContentCard,
	MarkdownDiffInventory,
	CodeBlock,
	PlainMessageText,
} = richMarkdown;
