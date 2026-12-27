import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { createMarkdownRenderer } from '@/appsdk/app/components/markdown_v2/core/create_renderer';
import { interactiveDiffPlugin } from '@/appsdk/app/components/markdown_v2/features/diff/plugin';
import { thinkingPlugin } from '@/appsdk/app/components/markdown_v2/features/thinking/plugin';
import { diagrammerPlugins } from '@/appsdk/app/components/markdown_v2/presets/diagrammer';

/**
 * Complete default application configuration.
 */
export const fullPlugins: readonly MarkdownPlugin[] = Object.freeze([
	...diagrammerPlugins,

	thinkingPlugin,
	interactiveDiffPlugin,
]);

export const fullMarkdown = createMarkdownRenderer(...fullPlugins);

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
} = fullMarkdown;
