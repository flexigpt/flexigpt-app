import { memo, useMemo } from 'react';

import type { PluggableList } from 'unified';

import type {
	EnhancedMarkdownProps,
	MarkdownDiffInventoryProps,
	MarkdownInventoryPublisher,
	MarkdownPhase,
} from '@/appsdk/app/components/markdown_v2/core/contracts';
import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';
import { createMarkdownInventoryPlugin } from '@/appsdk/app/components/markdown_v2/core/inventory';
import { MarkdownCodeRendererContext } from '@/appsdk/app/components/markdown_v2/core/markdown_code_renderer_context';
import { MarkdownView } from '@/appsdk/app/components/markdown_v2/core/markdown_components';
import { MdErrorBoundary } from '@/appsdk/app/components/markdown_v2/core/markdown_error_boundary';
import { MarkdownPresentationContext } from '@/appsdk/app/components/markdown_v2/core/markdown_presentation_context';
import { preprocessMarkdown } from '@/appsdk/app/components/markdown_v2/core/pipeline';

interface ParsedMarkdownProps {
	text: string;
	phase: MarkdownPhase;
	publish?: MarkdownInventoryPublisher;
}

/**
 * Presentation changes must not rebuild the parsed document.
 */
const ParsedMarkdown = memo(function ParsedMarkdown({ text, phase, publish }: ParsedMarkdownProps) {
	const config = useRendererConfig();
	const pipeline = config.pipelines[phase];

	const processed = useMemo(() => preprocessMarkdown(text, pipeline), [pipeline, text]);

	const rehypePlugins = useMemo<PluggableList>(() => {
		if (!publish || !config.diff || phase === 'streaming') {
			return pipeline.rehypePlugins;
		}

		return [...pipeline.rehypePlugins, createMarkdownInventoryPlugin(config, publish, phase === 'inventory')];
	}, [config, phase, pipeline, publish]);

	return (
		<MarkdownView remarkPlugins={pipeline.remarkPlugins} rehypePlugins={rehypePlugins} skipHtml={pipeline.skipHtml}>
			{processed}
		</MarkdownView>
	);
});

interface MarkdownDocumentProps {
	text: string;
	phase: MarkdownPhase;
	collectDiffs: boolean;
}

const MarkdownDocument = memo(function MarkdownDocument({ text, phase, collectDiffs }: MarkdownDocumentProps) {
	const config = useRendererConfig();
	const Bridge = collectDiffs ? config.diff?.InventoryBridge : undefined;

	if (!Bridge) {
		return phase === 'inventory' ? null : <ParsedMarkdown text={text} phase={phase} />;
	}

	return (
		<Bridge>
			{publish => {
				if (phase === 'inventory' && !publish) {
					return null;
				}

				return <ParsedMarkdown text={text} phase={phase} publish={phase === 'streaming' ? undefined : publish} />;
			}}
		</Bridge>
	);
});

export const MarkdownDiffInventory = memo(function MarkdownDiffInventory({ text }: MarkdownDiffInventoryProps) {
	const config = useRendererConfig();

	if (!config.diff?.InventoryBridge) {
		return null;
	}

	return (
		<div hidden aria-hidden="true">
			<MdErrorBoundary source={text} resetKey={config}>
				<MarkdownDocument text={text} phase="inventory" collectDiffs />
			</MdErrorBoundary>
		</div>
	);
});

export const EnhancedMarkdown = memo(function EnhancedMarkdown({
	text,
	align,
	isBusy = false,
	hideH1Title,
	defaultCodeBlockExpanded,
	collectDiffs = false,
	onLinkClick,
}: EnhancedMarkdownProps) {
	const config = useRendererConfig();

	const presentation = useMemo(
		() => ({
			align: align ?? config.defaults.align,
			hideH1Title: hideH1Title ?? config.defaults.hideH1Title,
			onLinkClick,
		}),
		[align, config, hideH1Title, onLinkClick]
	);

	const codeSettings = useMemo(
		() => ({
			isBusy,
			defaultCodeBlockExpanded: defaultCodeBlockExpanded ?? config.defaults.defaultCodeBlockExpanded,
		}),
		[config, defaultCodeBlockExpanded, isBusy]
	);

	const resetKey = useMemo(
		() => ({
			config,
			collectDiffs,
			isBusy,
		}),
		[config, collectDiffs, isBusy]
	);

	return (
		<MdErrorBoundary source={text} resetKey={resetKey} fallback={config.errorFallback}>
			<MarkdownPresentationContext.Provider value={presentation}>
				<MarkdownCodeRendererContext.Provider value={codeSettings}>
					<MarkdownDocument text={text} phase={isBusy ? 'streaming' : 'settled'} collectDiffs={collectDiffs} />
				</MarkdownCodeRendererContext.Provider>
			</MarkdownPresentationContext.Provider>
		</MdErrorBoundary>
	);
});
