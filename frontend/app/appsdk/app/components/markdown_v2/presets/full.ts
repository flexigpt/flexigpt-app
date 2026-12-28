import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { createMarkdownRenderer } from '@/appsdk/app/components/markdown_v2/core/create_renderer';
import { interactiveDiffPlugin } from '@/appsdk/app/components/markdown_v2/features/diff/plugin';
import { shikiPlugin } from '@/appsdk/app/components/markdown_v2/features/highlight/plugin';
import { hostLinksPlugin } from '@/appsdk/app/components/markdown_v2/features/markdown/host_links';
import {
	emojiPlugin,
	gfmPlugin,
	headingSlugsPlugin,
	rawHtmlPlugin,
	superscriptSubscriptPlugin,
} from '@/appsdk/app/components/markdown_v2/features/markdown/syntax';
import { mathPlugin } from '@/appsdk/app/components/markdown_v2/features/math/plugin';
import { mermaidPlugin } from '@/appsdk/app/components/markdown_v2/features/mermaid/plugin';
import { tablesPlugin } from '@/appsdk/app/components/markdown_v2/features/tables/plugin';
import { thinkingPlugin } from '@/appsdk/app/components/markdown_v2/features/thinking/plugin';

/**
 * Full presentation preset.
 *
 * Plugin order preserves the Markdown transformation order:
 *
 * Remark: GFM, math, inline-code math, supersub, emoji.
 * Rehype: raw HTML, sanitizer, heading slugs, KaTeX.
 *
 * Consumers can extend or replace individual named plugins without
 * modifying this preset or another renderer instance.
 */
const fullPlugins: readonly MarkdownPlugin[] = Object.freeze([
	shikiPlugin,
	hostLinksPlugin,
	rawHtmlPlugin,
	gfmPlugin,
	headingSlugsPlugin,
	mathPlugin,
	superscriptSubscriptPlugin,
	emojiPlugin,
	tablesPlugin,
	mermaidPlugin,
	thinkingPlugin,
	interactiveDiffPlugin,
]);

/** @public */
export const {
	createMarkdownConfig,
	defaultMarkdownConfig,
	useMarkdownConfig,
	MarkdownProvider,
	EnhancedMarkdown,
	BoundedMarkdown,
	MarkdownContent,
	MarkdownDiffInventory,
	CodeBlock,
	PlainMessageText,
} = createMarkdownRenderer(...fullPlugins);
