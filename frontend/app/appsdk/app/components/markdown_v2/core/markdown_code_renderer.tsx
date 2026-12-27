import type { HTMLAttributes, ReactNode } from 'react';
import type { ExtraProps } from 'react-markdown';
import { isValidElement, useContext } from 'react';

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
	if (typeof children === 'string' || typeof children === 'number') {
		return String(children);
	}

	if (isValidElement<{ children?: ReactNode }>(children)) {
		return getReactText(children.props.children);
	}

	if (children && typeof children === 'object' && Symbol.iterator in children) {
		return Array.from(children, getReactText).join('');
	}

	return '';
}

function readReactFence(children: ReactNode): MarkdownFenceSource | undefined {
	if (children && typeof children === 'object' && Symbol.iterator in children) {
		for (const child of children) {
			const fence = readReactFence(child);
			if (fence) {
				return fence;
			}
		}
		return undefined;
	}

	if (
		!isValidElement<{
			className?: string;
			children?: ReactNode;
		}>(children)
	) {
		return undefined;
	}

	return {
		language: getMarkdownCodeLanguage(children.props.className ?? ''),
		value: removeMarkdownCodeTerminalNewline(getReactText(children.props.children)),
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

	const Renderer = config.fences[fence.language] ?? config.codeBlock ?? CodeBlock;

	return <Renderer {...codeProps} />;
}
