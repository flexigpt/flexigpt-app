import type { ReactNode } from 'react';
import { createElement, memo, useMemo } from 'react';

import type { MarkdownHighlightProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { useHighlight } from '@/appsdk/app/components/markdown_v2/features/highlight/use_highlight';

/**
 * Shiki presentation is reconstructed as React nodes. Only the
 * expected tags and presentation styles are retained.
 */
const allowedTags = new Set(['pre', 'code', 'span']);

function renderShikiNode(node: Node, key: string): ReactNode {
	if (node.nodeType === Node.TEXT_NODE) {
		return node.textContent;
	}

	if (node.nodeType !== Node.ELEMENT_NODE) {
		return null;
	}

	const element = node as HTMLElement;

	const children = Array.from(element.childNodes, (child, index) => renderShikiNode(child, `${key}-${index}`));

	const tagName = element.tagName.toLowerCase();

	if (!allowedTags.has(tagName)) {
		return children;
	}

	return createElement(
		tagName,
		{
			key,

			className: element.className || undefined,

			style: {
				backgroundColor: element.style.backgroundColor || undefined,

				color: element.style.color || undefined,

				fontStyle: element.style.fontStyle || undefined,

				fontWeight: element.style.fontWeight || undefined,
			},
		},
		children
	);
}

const HighlightedContent = memo(function HighlightedContent({ html, fallback }: { html: string; fallback: ReactNode }) {
	const content = useMemo(() => {
		if (typeof DOMParser === 'undefined') {
			return null;
		}

		const document = new DOMParser().parseFromString(html, 'text/html');

		return Array.from(document.body.childNodes, (node, index) => renderShikiNode(node, String(index)));
	}, [html]);

	if (!content?.length) {
		return <>{fallback}</>;
	}

	return <>{content}</>;
});

/**
 * The parent mounts this component only for expanded, settled code
 * near the viewport.
 */
export const MarkdownShikiHighlight = memo(function MarkdownShikiHighlight({
	language,
	value,
	fallback,
}: MarkdownHighlightProps) {
	const html = useHighlight(value, language, true);

	if (!html) {
		return <>{fallback}</>;
	}

	return (
		<div className="app-shiki-container max-w-full overflow-x-auto">
			<HighlightedContent html={html} fallback={fallback} />
		</div>
	);
});
