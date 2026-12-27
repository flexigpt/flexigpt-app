import type { ComponentType } from 'react';
import { createContext, memo, useContext } from 'react';

import type {
	CodeProps,
	EnhancedMarkdownProps,
	MarkdownConfig,
	MarkdownContentProps,
	MarkdownDiffInventoryProps,
	MarkdownPlugin,
	MarkdownProviderProps,
	MessageContentCardProps,
} from '@/appsdk/app/components/markdown_v2/core/contracts';
import { CodeBlock as CoreCodeBlock } from '@/appsdk/app/components/markdown_v2/code/markdown_code_block';
import { compileMarkdownConfig } from '@/appsdk/app/components/markdown_v2/core/config';
import { MarkdownRuntimeProvider } from '@/appsdk/app/components/markdown_v2/core/context';
import {
	MarkdownContent as CoreMarkdownContent,
	MessageContentCard as CoreMessageContentCard,
} from '@/appsdk/app/components/markdown_v2/core/markdown_content_card';
import {
	EnhancedMarkdown as CoreEnhancedMarkdown,
	MarkdownDiffInventory as CoreMarkdownDiffInventory,
} from '@/appsdk/app/components/markdown_v2/core/markdown_enhanced';
import { BoundedMarkdown as CoreBoundedMarkdown } from '@/appsdk/app/components/markdown_v2/streaming/bounded_markdown';
import { PlainMessageText } from '@/appsdk/app/components/markdown_v2/streaming/plain_message_text';

/**
 * Construct one renderer family.
 *
 * Each family owns its provider context. A details renderer nested in
 * a full Markdown application therefore retains its own lightweight
 * defaults.
 */
export function createMarkdownRenderer(...plugins: readonly MarkdownPlugin[]) {
	const defaultMarkdownConfig = compileMarkdownConfig(...plugins);

	const PresetContext = createContext<MarkdownConfig>(defaultMarkdownConfig);

	function createMarkdownConfig(...additional: readonly MarkdownPlugin[]): MarkdownConfig {
		return compileMarkdownConfig(...plugins, ...additional);
	}

	function useMarkdownConfig(override?: MarkdownConfig): MarkdownConfig {
		const inherited = useContext(PresetContext);

		return override ?? inherited;
	}

	// oxlint-disable-next-line unicorn/consistent-function-scoping
	function MarkdownProvider({ config, children }: MarkdownProviderProps) {
		return (
			<PresetContext.Provider value={config}>
				<MarkdownRuntimeProvider config={config}>{children}</MarkdownRuntimeProvider>
			</PresetContext.Provider>
		);
	}

	function bind<P extends object>(name: string, Component: ComponentType<P>) {
		const BoundComponent = memo(function BoundMarkdownComponent(props: P & { config?: MarkdownConfig }) {
			const config = useMarkdownConfig(props.config);

			return (
				<MarkdownProvider config={config}>
					<Component {...props} />
				</MarkdownProvider>
			);
		});

		BoundComponent.displayName = name;

		return BoundComponent;
	}

	return Object.freeze({
		createMarkdownConfig,
		defaultMarkdownConfig,
		useMarkdownConfig,
		MarkdownProvider,

		EnhancedMarkdown: bind<EnhancedMarkdownProps>('EnhancedMarkdown', CoreEnhancedMarkdown),

		BoundedMarkdown: bind<EnhancedMarkdownProps>('BoundedMarkdown', CoreBoundedMarkdown),

		MarkdownContent: bind<MarkdownContentProps>('MarkdownContent', CoreMarkdownContent),

		MessageContentCard: bind<MessageContentCardProps>('MessageContentCard', CoreMessageContentCard),

		MarkdownDiffInventory: bind<MarkdownDiffInventoryProps>('MarkdownDiffInventory', CoreMarkdownDiffInventory),

		CodeBlock: bind<CodeProps>('CodeBlock', CoreCodeBlock),

		PlainMessageText,
	});
}

export type MarkdownRenderer = ReturnType<typeof createMarkdownRenderer>;
