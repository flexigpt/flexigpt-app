import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { createMarkdownRenderer } from '@/appsdk/app/components/markdown_v2/core/create_renderer';
import { mermaidPlugin } from '@/appsdk/app/components/markdown_v2/features/mermaid/plugin';
import { richPlugins } from '@/appsdk/app/components/markdown_v2/presets/rich';

export const diagrammerPlugins: readonly MarkdownPlugin[] = Object.freeze([...richPlugins, mermaidPlugin]);

export const diagrammerMarkdown = createMarkdownRenderer(...diagrammerPlugins);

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
} = diagrammerMarkdown;
