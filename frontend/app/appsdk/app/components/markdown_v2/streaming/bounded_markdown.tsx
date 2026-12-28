import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { EnhancedMarkdownProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';
import { EnhancedMarkdown } from '@/appsdk/app/components/markdown_v2/core/markdown_enhanced';
import { exceedsStreamingMarkdownBudget } from '@/appsdk/app/components/markdown_v2/streaming/markdown_budget';
import { PlainMessageText } from '@/appsdk/app/components/markdown_v2/streaming/plain_message_text';

/**
 * Coalesce append-only updates without delaying replacements.
 *
 * Only timer callbacks publish state. The latest source ref is
 * updated after React commits the corresponding render.
 */
function useCoalescedText(text: string, intervalMs: number): string {
	const [snapshot, setSnapshot] = useState(text);
	const latest = useRef(text);

	useLayoutEffect(() => {
		latest.current = text;
	}, [text]);

	const pending = intervalMs > 0 && text !== snapshot;

	useEffect(() => {
		if (!pending) {
			return;
		}

		const timer = window.setTimeout(() => {
			setSnapshot(latest.current);
		}, intervalMs);

		return () => {
			window.clearTimeout(timer);
		};
	}, [intervalMs, pending, snapshot]);

	if (!pending || !snapshot || !text.startsWith(snapshot)) {
		return text;
	}

	return snapshot;
}

const StreamingMarkdown = memo(function StreamingMarkdown(props: EnhancedMarkdownProps) {
	const config = useRendererConfig();
	const renderedText = useCoalescedText(props.text, config.streaming.intervalMs);

	const sourcePreview = useMemo(
		() => exceedsStreamingMarkdownBudget(renderedText, config.streaming),
		[config.streaming, renderedText]
	);

	if (!sourcePreview) {
		return <EnhancedMarkdown {...props} text={renderedText} />;
	}

	return (
		<div>
			<div className="border-base-300 text-base-content/70 mb-2 flex flex-wrap items-center gap-2 rounded-lg border p-2 text-xs">
				<span>
					Large or complex response: showing source while streaming. Markdown renders automatically when complete.
				</span>
			</div>

			<PlainMessageText text={renderedText} align={props.align ?? config.defaults.align} />
		</div>
	);
});

export const BoundedMarkdown = memo(function BoundedMarkdown(props: EnhancedMarkdownProps) {
	if (props.isBusy) {
		return <StreamingMarkdown {...props} />;
	}

	return <EnhancedMarkdown {...props} />;
});
