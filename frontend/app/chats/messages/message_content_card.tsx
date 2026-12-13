import { memo, useEffect, useState } from 'react';

import { BoundedMarkdown, PlainMessageText } from '@/components/markdown/bounded_markdown';
import { MarkdownDiffInventory } from '@/components/markdown/markdown_enhanced';

const MAX_INITIAL_RICH_RENDER_DELAY_MS = 150;

interface MessageContentCardProps {
	messageID: string;
	// Final text
	content: string;
	isBusy?: boolean;
	align: string;
	renderAsMarkdown?: boolean;
	deferRichRendering?: boolean;
	diffCandidatePaths?: string[];
	diffCandidatePathsReady?: boolean;
	streamingText?: string;
	defaultCodeBlockExpanded?: boolean;
	enableMessageDiffs?: boolean;
}

function stringArraysEqual(left?: string[], right?: string[]): boolean {
	if (left === right) {
		return true;
	}
	if (!left || !right || left.length !== right.length) {
		return false;
	}

	return left.every((value, index) => value === right[index]);
}

function areEqual(prev: MessageContentCardProps, next: MessageContentCardProps) {
	return (
		prev.messageID === next.messageID &&
		prev.content === next.content &&
		prev.isBusy === next.isBusy &&
		prev.align === next.align &&
		prev.renderAsMarkdown === next.renderAsMarkdown &&
		prev.deferRichRendering === next.deferRichRendering &&
		stringArraysEqual(prev.diffCandidatePaths, next.diffCandidatePaths) &&
		prev.diffCandidatePathsReady === next.diffCandidatePathsReady &&
		prev.streamingText === next.streamingText &&
		prev.enableMessageDiffs === next.enableMessageDiffs &&
		prev.defaultCodeBlockExpanded === next.defaultCodeBlockExpanded
	);
}

export const MessageContentCard = memo(function MessageContentCard({
	messageID,
	content,
	isBusy = false,
	align,
	renderAsMarkdown = true,
	deferRichRendering = false,
	diffCandidatePaths,
	diffCandidatePathsReady = true,
	streamingText,
	defaultCodeBlockExpanded = true,
	enableMessageDiffs = false,
}: MessageContentCardProps) {
	const [richRenderingReady, setRichRenderingReady] = useState(!deferRichRendering);

	useEffect(() => {
		if (richRenderingReady || !renderAsMarkdown) {
			return;
		}
		const timeout = window.setTimeout(
			() => {
				setRichRenderingReady(true);
			},
			deferRichRendering ? MAX_INITIAL_RICH_RENDER_DELAY_MS : 0
		);
		return () => {
			window.clearTimeout(timeout);
		};
	}, [deferRichRendering, renderAsMarkdown, richRenderingReady]);

	const hasPublishedStreamingText = typeof streamingText === 'string' && streamingText.length > 0;
	const textToRender = isBusy && hasPublishedStreamingText ? streamingText : content;

	if (!/\S/.test(textToRender)) {
		return null;
	}

	// Deferral is an initial scheduling hint, not a permanent veto on final Markdown.
	if (!renderAsMarkdown || (deferRichRendering && !isBusy && !richRenderingReady)) {
		return (
			<>
				<PlainMessageText text={textToRender} align={align} />
				{enableMessageDiffs && !isBusy && (!deferRichRendering || richRenderingReady) ? (
					<MarkdownDiffInventory text={textToRender} />
				) : null}
			</>
		);
	}

	return (
		<div className="p-0">
			<BoundedMarkdown
				key={messageID}
				text={textToRender}
				align={align}
				isBusy={isBusy}
				diffCandidatePaths={diffCandidatePaths}
				defaultCodeBlockExpanded={defaultCodeBlockExpanded}
				diffCandidatePathsReady={diffCandidatePathsReady}
				enableMessageDiffs={enableMessageDiffs}
			/>
		</div>
	);
}, areEqual);
