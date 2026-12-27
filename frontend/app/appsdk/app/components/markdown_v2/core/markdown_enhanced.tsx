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
 * Parsing is isolated from presentation settings.
 *
 * Changing alignment, code block preferences, or navigation callbacks
 * does not require reconstruction of the document pipeline.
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

interface DocumentProps {
	text: string;
	isBusy: boolean;
	enableMessageDiffs?: boolean;
	inventoryOnly?: boolean;
}

const MarkdownDocument = memo(function MarkdownDocument({
	text,
	isBusy,
	enableMessageDiffs = false,
	inventoryOnly = false,
}: DocumentProps) {
	const config = useRendererConfig();

	const phase: MarkdownPhase = inventoryOnly ? 'inventory' : isBusy ? 'streaming' : 'settled';

	// Keep the React parent chain stable across streaming and settlement.
	// Inventory publication is disabled separately while the source is busy.
	const Bridge = enableMessageDiffs ? config.diff?.InventoryBridge : undefined;

	if (!Bridge) {
		return inventoryOnly ? null : <ParsedMarkdown text={text} phase={phase} />;
	}

	return (
		<Bridge>
			{publish => {
				if (inventoryOnly && (!publish || isBusy)) {
					return null;
				}

				return <ParsedMarkdown text={text} phase={phase} publish={isBusy ? undefined : publish} />;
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
				<MarkdownDocument text={text} isBusy={false} enableMessageDiffs inventoryOnly />
			</MdErrorBoundary>
		</div>
	);
});

/**
 * The error boundary encloses preprocessing, AST processing, and all
 * React presentation components.
 */
export const EnhancedMarkdown = memo(function EnhancedMarkdown({
	text,
	align,
	isBusy = false,
	hideMermaidCode,
	hideH1Title,
	diffPathCache,
	diffPathCacheReady = true,
	defaultCodeBlockExpanded,
	enableMessageDiffs = false,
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

			hideMermaidCode: hideMermaidCode ?? config.defaults.hideMermaidCode,

			diffPathCache,
			diffPathCacheReady,

			defaultCodeBlockExpanded: defaultCodeBlockExpanded ?? config.defaults.defaultCodeBlockExpanded,
		}),
		[config, defaultCodeBlockExpanded, diffPathCache, diffPathCacheReady, hideMermaidCode, isBusy]
	);

	const resetKey = useMemo(
		() => ({
			config,
			enableMessageDiffs,
			isBusy,
		}),
		[config, enableMessageDiffs, isBusy]
	);

	return (
		<MdErrorBoundary source={text} resetKey={resetKey} fallback={config.errorFallback}>
			<MarkdownPresentationContext.Provider value={presentation}>
				<MarkdownCodeRendererContext.Provider value={codeSettings}>
					<MarkdownDocument text={text} isBusy={isBusy} enableMessageDiffs={enableMessageDiffs} />
				</MarkdownCodeRendererContext.Provider>
			</MarkdownPresentationContext.Provider>
		</MdErrorBoundary>
	);
});
