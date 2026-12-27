import { createElement } from 'react';

import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { createMarkdownRenderer } from '@/appsdk/app/components/markdown_v2/core/create_renderer';
import { basePlugins } from '@/appsdk/app/components/markdown_v2/presets/base';

/**
 * Details and inspection surfaces need formatted text and source
 * blocks, not executable previews or interactive patch controls.
 *
 * Images are represented by their alternative text. Links are
 * represented by their visible text without navigation.
 */
export const textPresentationPlugin: MarkdownPlugin = {
	name: 'text-presentation',

	components: {
		img: ({ alt }) => (alt ? createElement('span', { className: 'text-base-content/70' }, alt) : null),

		a: ({ children }) => createElement('span', null, children),
	},
};

export const textCodePlugins: readonly MarkdownPlugin[] = Object.freeze([...basePlugins, textPresentationPlugin]);

export const textCodeMarkdown = createMarkdownRenderer(...textCodePlugins);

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
} = textCodeMarkdown;
