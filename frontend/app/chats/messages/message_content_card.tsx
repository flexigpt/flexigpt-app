import { memo } from 'react';

import { BoundedMarkdown, PlainMessageText } from '@/components/markdown/bounded_markdown';
import { MarkdownDiffInventory } from '@/components/markdown/markdown_enhanced';

interface MessageContentCardProps {
	messageID: string;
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

function samePaths(left?: string[], right?: string[]): boolean {
	return (
		left === right ||
		(Boolean(left && right) &&
			left?.length === right?.length &&
			(left?.every((value, index) => value === right?.[index]) ?? false))
	);
}

function areEqual(previous: MessageContentCardProps, next: MessageContentCardProps): boolean {
	return (
		previous.messageID === next.messageID &&
		previous.content === next.content &&
		previous.isBusy === next.isBusy &&
		previous.align === next.align &&
		previous.renderAsMarkdown === next.renderAsMarkdown &&
		previous.deferRichRendering === next.deferRichRendering &&
		samePaths(previous.diffCandidatePaths, next.diffCandidatePaths) &&
		previous.diffCandidatePathsReady === next.diffCandidatePathsReady &&
		previous.streamingText === next.streamingText &&
		previous.enableMessageDiffs === next.enableMessageDiffs &&
		previous.defaultCodeBlockExpanded === next.defaultCodeBlockExpanded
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
	const text = isBusy && streamingText ? streamingText : content;

	if (!/\S/.test(text)) {
		return null;
	}

	// Parsing and syntax rendering Markdown on every streamed update is a
	// dominant cost in WebKit for long responses. Stream plain text, then
	// perform the rich parse once the response becomes stable.
	if (!renderAsMarkdown || deferRichRendering || isBusy) {
		return (
			<>
				<PlainMessageText text={text} align={align} />
				{!renderAsMarkdown && !deferRichRendering && enableMessageDiffs && !isBusy ? (
					<MarkdownDiffInventory text={text} />
				) : null}
			</>
		);
	}

	return (
		<BoundedMarkdown
			key={messageID}
			text={text}
			align={align}
			isBusy={isBusy}
			diffCandidatePaths={diffCandidatePaths}
			diffCandidatePathsReady={diffCandidatePathsReady}
			defaultCodeBlockExpanded={defaultCodeBlockExpanded}
			enableMessageDiffs={enableMessageDiffs}
		/>
	);
}, areEqual);
