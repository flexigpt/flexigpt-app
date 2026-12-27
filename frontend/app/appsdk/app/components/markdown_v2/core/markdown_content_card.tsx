import { memo } from 'react';

import type { MarkdownContentProps, MessageContentCardProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import type { DiffPathCacheSnapshot } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';
import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';
import { MarkdownDiffInventory } from '@/appsdk/app/components/markdown_v2/core/markdown_enhanced';
import { BoundedMarkdown } from '@/appsdk/app/components/markdown_v2/streaming/bounded_markdown';
import { PlainMessageText } from '@/appsdk/app/components/markdown_v2/streaming/plain_message_text';

type PathSnapshot = DiffPathCacheSnapshot | undefined;

/**
 * Structural comparison deliberately avoids a runtime dependency on
 * the interactive diff implementation.
 */
function samePathSnapshot(left: PathSnapshot, right: PathSnapshot): boolean {
	if (left === right) {
		return true;
	}

	const leftFiles = left?.filePaths ?? [];
	const rightFiles = right?.filePaths ?? [];

	const leftDirectories = left?.directoryPaths ?? [];
	const rightDirectories = right?.directoryPaths ?? [];

	return (
		left?.scopeKey === right?.scopeKey &&
		Boolean(left?.populated) === Boolean(right?.populated) &&
		leftFiles.length === rightFiles.length &&
		leftDirectories.length === rightDirectories.length &&
		leftFiles.every((path, index) => path === rightFiles[index]) &&
		leftDirectories.every((path, index) => path === rightDirectories[index])
	);
}

type ContentSettings = Omit<MarkdownContentProps, 'text' | 'documentID'>;

function sameSettings(previous: ContentSettings, next: ContentSettings): boolean {
	return (
		previous.align === next.align &&
		previous.isBusy === next.isBusy &&
		previous.renderAsMarkdown === next.renderAsMarkdown &&
		previous.deferRichRendering === next.deferRichRendering &&
		previous.streamingText === next.streamingText &&
		previous.hideMermaidCode === next.hideMermaidCode &&
		previous.hideH1Title === next.hideH1Title &&
		previous.defaultCodeBlockExpanded === next.defaultCodeBlockExpanded &&
		previous.diffPathCacheReady === next.diffPathCacheReady &&
		previous.enableMessageDiffs === next.enableMessageDiffs &&
		previous.onLinkClick === next.onLinkClick &&
		previous.config === next.config &&
		samePathSnapshot(previous.diffPathCache, next.diffPathCache)
	);
}

function sameContent(previous: MarkdownContentProps, next: MarkdownContentProps): boolean {
	return previous.documentID === next.documentID && previous.text === next.text && sameSettings(previous, next);
}

function sameMessage(previous: MessageContentCardProps, next: MessageContentCardProps): boolean {
	return previous.messageID === next.messageID && previous.content === next.content && sameSettings(previous, next);
}

/**
 * Application-neutral content surface.
 *
 * A document ID is optional. When supplied, changing the ID resets
 * state belonging to the previous document.
 */
export const MarkdownContent = memo(function MarkdownContent({
	documentID,
	text: content,
	isBusy = false,
	align,
	renderAsMarkdown = true,
	deferRichRendering = false,
	streamingText,
	enableMessageDiffs = false,
	...markdownProps
}: MarkdownContentProps) {
	const config = useRendererConfig();

	const text = isBusy && streamingText ? streamingText : content;

	if (!/\S/.test(text)) {
		return null;
	}

	const streamAsPlain = isBusy && config.streaming.cardMode === 'plain';

	if (!renderAsMarkdown || deferRichRendering || streamAsPlain) {
		return (
			<>
				<PlainMessageText text={text} align={align ?? config.defaults.align} />

				{!renderAsMarkdown && !deferRichRendering && !isBusy && enableMessageDiffs && config.diff?.InventoryBridge ? (
					<MarkdownDiffInventory text={text} />
				) : null}
			</>
		);
	}

	return (
		<BoundedMarkdown
			key={documentID}
			{...markdownProps}
			text={text}
			align={align ?? config.defaults.align}
			isBusy={isBusy}
			enableMessageDiffs={enableMessageDiffs}
		/>
	);
}, sameContent);

/**
 * Existing message-oriented prop names.
 */
export const MessageContentCard = memo(function MessageContentCard({
	messageID,
	content,
	...props
}: MessageContentCardProps) {
	return <MarkdownContent {...props} documentID={messageID} text={content} />;
}, sameMessage);
