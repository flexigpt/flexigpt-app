// oxlint-disable react/no-react-children

import type { HTMLAttributes, ReactNode } from 'react';
import type { ExtraProps } from 'react-markdown';
import { Children, isValidElement, useContext } from 'react';

import type { CodeProps } from '@/appsdk/app/components/markdown_v2/core/contracts';
import type { MarkdownFenceSource } from '@/appsdk/app/components/markdown_v2/core/fence_utils';
import { CodeBlock } from '@/appsdk/app/components/markdown_v2/code/markdown_code_block';
import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';
import {
	getMarkdownCodeLanguage,
	getMarkdownMessageDiffID,
	readMarkdownFence,
	removeMarkdownCodeTerminalNewline,
} from '@/appsdk/app/components/markdown_v2/core/fence_utils';
import { MarkdownCodeRendererContext } from '@/appsdk/app/components/markdown_v2/core/markdown_code_renderer_context';

interface MarkdownCodeRendererProps extends HTMLAttributes<HTMLElement>, ExtraProps {
	inline?: boolean;
}

export function MarkdownCodeRenderer({
	node: _node,
	inline: _inline,
	className,
	children,
	...props
}: MarkdownCodeRendererProps) {
	return (
		<code {...props} className={`bg-base-200 inline text-wrap wrap-break-word whitespace-pre-wrap ${className ?? ''}`}>
			{children}
		</code>
	);
}

function getReactText(children: ReactNode): string {
	const parts: string[] = [];

	Children.forEach(children, child => {
		if (typeof child === 'string' || typeof child === 'number') {
			parts.push(String(child));
		} else if (isValidElement<{ children?: ReactNode }>(child)) {
			parts.push(getReactText(child.props.children));
		}
	});

	return parts.join('');
}

function readReactFence(children: ReactNode): MarkdownFenceSource | undefined {
	const child = Children.toArray(children).find(value => isValidElement(value));

	if (
		!isValidElement<{
			className?: string;
			children?: ReactNode;
		}>(child)
	) {
		return undefined;
	}

	return {
		language: getMarkdownCodeLanguage(child.props.className ?? ''),

		value: removeMarkdownCodeTerminalNewline(getReactText(child.props.children)),
	};
}

/**
 * Dispatch order:
 *
 * 1. Registered language renderer.
 * 2. Configured ordinary code renderer.
 * 3. Built-in CodeBlock.
 */
export function MarkdownPreRenderer({ node, children, ...props }: HTMLAttributes<HTMLPreElement> & ExtraProps) {
	const config = useRendererConfig();

	const settings = useContext(MarkdownCodeRendererContext);

	const fence = node ? readMarkdownFence(node) : readReactFence(children);

	if (!fence) {
		return <pre {...props}>{children}</pre>;
	}

	const codeProps: CodeProps = {
		language: fence.language,
		value: fence.value,
		isBusy: settings.isBusy,
		hideMermaidCode: settings.hideMermaidCode,
		diffPathCache: settings.diffPathCache,
		diffPathCacheReady: settings.diffPathCacheReady,
		defaultExpanded: settings.defaultCodeBlockExpanded,
		disableControls: settings.isBusy,
		messageDiffID: getMarkdownMessageDiffID(node),
	};

	const Renderer = config.fenceFor(fence.language) ?? config.codeBlock ?? CodeBlock;

	// oxlint-disable-next-line react/static-components
	return <Renderer {...codeProps} />;
}
