import type { MarkdownPlugin } from '@/appsdk/app/components/markdown/core/contracts';
import { createMarkdownRenderer } from '@/appsdk/app/components/markdown/core/create_renderer';
import { interactiveDiffPlugin } from '@/appsdk/app/components/markdown/features/diff/plugin';
import { shikiPlugin } from '@/appsdk/app/components/markdown/features/highlight/plugin';
import { hostLinksPlugin } from '@/appsdk/app/components/markdown/features/markdown/host_links';
import {
	emojiPlugin,
	gfmPlugin,
	headingSlugsPlugin,
	rawHtmlPlugin,
	superscriptSubscriptPlugin,
} from '@/appsdk/app/components/markdown/features/markdown/syntax';
import { mathPlugin } from '@/appsdk/app/components/markdown/features/math/plugin';
import { mermaidPlugin } from '@/appsdk/app/components/markdown/features/mermaid/plugin';
import { tablesPlugin } from '@/appsdk/app/components/markdown/features/tables/plugin';
import { thinkingPlugin } from '@/appsdk/app/components/markdown/features/thinking/plugin';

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
const boundedStreamingPlugin: MarkdownPlugin = {
	name: 'full-bounded-streaming',

	/*
	 * Keep normal chat output rich while it is within the existing
	 * streaming budget. BoundedMarkdown still falls back to plain source
	 * for oversized or markup-heavy partial documents.
	 */
	streaming: {
		cardMode: 'bounded',
	},
};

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
	boundedStreamingPlugin,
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
