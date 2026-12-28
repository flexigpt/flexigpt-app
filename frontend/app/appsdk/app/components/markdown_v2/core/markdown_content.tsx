import { memo } from 'react';

import type { MarkdownContentProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';
import { MarkdownDiffInventory } from '@/appsdk/app/components/markdown_v2/core/markdown_enhanced';
import { BoundedMarkdown } from '@/appsdk/app/components/markdown_v2/streaming/bounded_markdown';
import { PlainMessageText } from '@/appsdk/app/components/markdown_v2/streaming/plain_message_text';

/**
 * Present one document.
 *
 * The consumer supplies the current source. The renderer owns the
 * presentation policy, streaming budget, and settled inventory.
 */
export const MarkdownContent = memo(function MarkdownContent({
	documentID,
	text,
	mode = 'markdown',
	isBusy = false,
	align,
	collectDiffs = false,
	...props
}: MarkdownContentProps) {
	const config = useRendererConfig();

	if (!/\S/.test(text)) {
		return null;
	}

	const alignment = align ?? config.defaults.align;
	const streamAsPlain = isBusy && config.streaming.cardMode === 'plain';

	if (mode !== 'markdown' || streamAsPlain) {
		const inventory = mode === 'plain' && !isBusy && collectDiffs && Boolean(config.diff?.InventoryBridge);

		return (
			<>
				<PlainMessageText text={text} align={alignment} />
				{inventory ? <MarkdownDiffInventory key={documentID} text={text} /> : null}
			</>
		);
	}

	return (
		<BoundedMarkdown
			key={documentID}
			{...props}
			text={text}
			align={alignment}
			isBusy={isBusy}
			collectDiffs={collectDiffs}
		/>
	);
});
