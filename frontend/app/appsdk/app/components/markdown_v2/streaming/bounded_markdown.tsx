// oxlint-disable react/only-export-components
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type {
	EnhancedMarkdownProps,
	MarkdownStreamingSettings,
} from '@/appsdk/app/components/markdown_v2/core/contracts';
import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';
import { EnhancedMarkdown } from '@/appsdk/app/components/markdown_v2/core/markdown_enhanced';
import { PlainMessageText } from '@/appsdk/app/components/markdown_v2/streaming/plain_message_text';

const MARKUP_CHARACTERS = '*_~`|<>[]$\\';

export function exceedsStreamingMarkdownBudget(text: string, settings: Readonly<MarkdownStreamingSettings>): boolean {
	if (text.length > settings.maxCharacters) {
		return true;
	}

	let lines = 1;
	let markers = 0;

	for (const character of text) {
		if (character === '\n' && ++lines > settings.maxLines) {
			return true;
		}

		if (MARKUP_CHARACTERS.includes(character) && ++markers > settings.maxMarkers) {
			return true;
		}
	}

	return false;
}

/**
 * Coalesce append-only updates.
 *
 * Replacements, new streaming sessions, and final source values must
 * never display a stale source snapshot.
 */
function useCoalescedText(text: string, enabled: boolean, intervalMs: number): string {
	const active = enabled && intervalMs > 0;

	const [snapshot, setSnapshot] = useState<string | null>(() => (active ? text : null));

	const latest = useRef(text);

	if (!active && snapshot !== null) {
		setSnapshot(null);
	} else if (active && (snapshot === null || !text.startsWith(snapshot) || (snapshot === '' && text !== ''))) {
		setSnapshot(text);
	}

	useLayoutEffect(() => {
		latest.current = text;
	}, [text]);

	const pending = active && snapshot !== null && snapshot !== '' && snapshot !== text && text.startsWith(snapshot);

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

	return pending && snapshot !== null ? snapshot : text;
}

export const BoundedMarkdown = memo(function BoundedMarkdown(props: EnhancedMarkdownProps) {
	const config = useRendererConfig();

	const { text, isBusy = false, align } = props;

	const renderedText = useCoalescedText(text, isBusy, config.streaming.intervalMs);

	const sourcePreview = useMemo(
		() => isBusy && exceedsStreamingMarkdownBudget(renderedText, config.streaming),
		[config.streaming, isBusy, renderedText]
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

			<PlainMessageText text={renderedText} align={align ?? config.defaults.align} />
		</div>
	);
});
