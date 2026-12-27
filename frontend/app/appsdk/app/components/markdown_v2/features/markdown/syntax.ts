import rehypeRaw from 'rehype-raw';
import rehypeSlug from 'rehype-slug';
import remarkGemoji from 'remark-gemoji';
import remarkGfm from 'remark-gfm';
import supersub from 'remark-supersub';

import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';

export const gfmPlugin: MarkdownPlugin = {
	name: 'gfm',

	pipeline: () => ({
		remarkPlugins: [remarkGfm],
	}),
};

export const rawHtmlPlugin: MarkdownPlugin = {
	name: 'raw-html',

	rawHtml: rehypeRaw,
};

export const headingSlugsPlugin: MarkdownPlugin = {
	name: 'heading-slugs',

	pipeline: () => ({
		trustedRehypePlugins: [rehypeSlug],
	}),
};

export const superscriptSubscriptPlugin: MarkdownPlugin = {
	name: 'superscript-subscript',

	pipeline: phase => ({
		remarkPlugins: phase === 'settled' ? [supersub] : [],
	}),
};

export const emojiPlugin: MarkdownPlugin = {
	name: 'emoji',

	pipeline: phase => ({
		remarkPlugins: phase === 'settled' ? [remarkGemoji] : [],
	}),
};
