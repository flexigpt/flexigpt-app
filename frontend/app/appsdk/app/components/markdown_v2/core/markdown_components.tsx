import type { AnchorHTMLAttributes, HTMLAttributes } from 'react';
import type { Components, ExtraProps, Options } from 'react-markdown';
import { useContext, useMemo } from 'react';
import { FiExternalLink } from 'react-icons/fi';

import Markdown from 'react-markdown';

import { useRendererConfig } from '@/appsdk/app/components/markdown_v2/core/context';
import { INVENTORY_ELEMENT } from '@/appsdk/app/components/markdown_v2/core/inventory';
import {
	MarkdownCodeRenderer,
	MarkdownPreRenderer,
} from '@/appsdk/app/components/markdown_v2/core/markdown_code_renderer';
import { MarkdownInventoryMarker } from '@/appsdk/app/components/markdown_v2/core/markdown_inventory_marker';
import { MarkdownPresentationContext } from '@/appsdk/app/components/markdown_v2/core/markdown_presentation_context';

type ElementProps = HTMLAttributes<HTMLElement> & ExtraProps;

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & ExtraProps;

function isExternalHref(href?: string): boolean {
	return Boolean(href && /^(https?:)?\/\/|^mailto:|^tel:/i.test(href));
}

function heading(tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', baseClassName: string) {
	return function MarkdownHeading({ node: _node, children, className, id, ...rest }: ElementProps) {
		const { hideH1Title } = useContext(MarkdownPresentationContext);

		if (tag === 'h1' && hideH1Title) {
			return id ? <div id={id} className="scroll-mt-4" aria-hidden="true" /> : null;
		}

		const Heading = tag;

		return (
			<Heading {...rest} id={id} className={`${baseClassName} scroll-mt-4 ${className ?? ''}`.trim()}>
				{children}
			</Heading>
		);
	};
}

function Paragraph({ node: _node, className, children, ...rest }: ElementProps) {
	const { align } = useContext(MarkdownPresentationContext);

	return (
		<p
			{...rest}
			className={`${className ?? ''} p-1 ${align} wrap-break-word`}
			style={{
				lineHeight: 1.5,
				fontSize: 14,
			}}
		>
			{children}
		</p>
	);
}

function Link({ node: _node, href, children, className, ...rest }: LinkProps) {
	const config = useRendererConfig();

	const { onLinkClick } = useContext(MarkdownPresentationContext);

	const external = isExternalHref(href);

	return (
		<a
			{...rest}
			href={href}
			target={external ? '_blank' : undefined}
			rel={external ? 'noopener noreferrer' : undefined}
			className={`cursor-pointer text-blue-600 hover:text-blue-800 ${className ?? ''}`}
			onClick={event => {
				if (!href) {
					event.preventDefault();
					return;
				}

				const handled = onLinkClick?.(href, event);

				if (handled || event.defaultPrevented) {
					event.preventDefault();
					return;
				}

				if (href.startsWith('#')) {
					return;
				}

				event.preventDefault();

				const open = config.openExternalURL;

				if (!open) {
					return;
				}

				void (async () => {
					try {
						await open(href);
					} catch (error) {
						console.error('Markdown URL opening failed.', error);
					}
				})();
			}}
		>
			{children}

			{external ? <FiExternalLink aria-hidden="true" size="0.9em" className="ml-1 inline align-[-0.1em]" /> : null}
		</a>
	);
}

const defaultMarkdownComponents: Components = {
	h1: heading('h1', 'my-2 pt-2 text-xl font-bold'),

	h2: heading('h2', 'my-2 pt-2 text-lg font-bold'),

	h3: heading('h3', 'my-1 pt-2 text-base font-semibold'),

	h4: heading('h4', 'my-1 pt-1 text-sm font-semibold'),

	h5: heading('h5', 'my-1 pt-1 text-sm font-semibold'),

	h6: heading('h6', 'my-1 pt-1 text-xs font-semibold uppercase tracking-wide'),

	ul: ({ node: _node, children, className, ...rest }) => (
		<ul {...rest} className={`ml-4 list-disc py-1.5 pl-2 ${className ?? ''}`} style={{ fontSize: 14 }}>
			{children}
		</ul>
	),

	ol: ({ node: _node, children, className, ...rest }) => (
		<ol {...rest} className={`ml-4 list-decimal py-1.5 pl-2 ${className ?? ''}`} style={{ fontSize: 14 }}>
			{children}
		</ol>
	),

	li: ({ node: _node, children, className, ...rest }) => (
		<li {...rest} className={`p-0.5 ${className ?? ''}`} style={{ fontSize: 14 }}>
			{children}
		</li>
	),

	thead: ({ node: _node, children, className, ...rest }) => (
		<thead {...rest} className={`bg-base-300 ${className ?? ''}`}>
			{children}
		</thead>
	),

	tbody: ({ node: _node, children, className, ...rest }) => (
		<tbody {...rest} className={className ?? ''}>
			{children}
		</tbody>
	),

	tr: ({ node: _node, children, className, ...rest }) => (
		<tr {...rest} className={`border-t ${className ?? ''}`}>
			{children}
		</tr>
	),

	th: ({ node: _node, children, className, ...rest }) => (
		<th {...rest} className={`px-3 py-2 text-left align-top ${className ?? ''}`}>
			{children}
		</th>
	),

	td: ({ node: _node, children, className, ...rest }) => (
		<td {...rest} className={`px-3 py-2 align-top ${className ?? ''}`}>
			{children}
		</td>
	),

	p: Paragraph,

	blockquote: ({ node: _node, children, className, ...rest }) => (
		<blockquote {...rest} className={`border-neutral/20 border-l-4 pl-4 italic ${className ?? ''}`}>
			{children}
		</blockquote>
	),

	a: Link,

	code: MarkdownCodeRenderer,
	pre: MarkdownPreRenderer,
};

function useMarkdownComponents(): Components {
	const config = useRendererConfig();

	return useMemo(() => {
		const components = {
			...defaultMarkdownComponents,
			...config.components,

			/*
			 * These two dispatchers are owned by the engine.
			 */
			pre: MarkdownPreRenderer,

			[INVENTORY_ELEMENT]: MarkdownInventoryMarker,
		};

		return components;
	}, [config]);
}

/**
 * Presentation registration is owned by this component.
 * The parser supplies the source and the selected plugin lists.
 */
export function MarkdownView(props: Omit<Options, 'components'>) {
	const components = useMarkdownComponents();

	return <Markdown {...props} components={components} />;
}
