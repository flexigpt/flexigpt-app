// oxlint-disable unicorn/consistent-function-scoping func-name-matching
import type { AnchorHTMLAttributes, HTMLAttributes, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { memo, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { FiExternalLink } from 'react-icons/fi';

// oxlint-disable-next-line import/no-unassigned-import
import 'katex/dist/katex.min.css';

import type { Components, ExtraProps } from 'react-markdown';

import type { PluggableList } from 'unified';
import Markdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import remarkGemoji from 'remark-gemoji';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import supersub from 'remark-supersub';

import type { MessageDiffBlockSource } from '@/appsdk/app/components/markdown/diff/diff_inventory';
import type { DiffPathCacheSnapshot } from '@/appsdk/app/components/markdown/diff/diff_path_cache';
import { createMessageDiffInventoryPlugin } from '@/appsdk/app/components/markdown/diff/diff_inventory';
import { useMessageDiffScope } from '@/appsdk/app/components/markdown/diff/diff_scope';
import { remarkInlineCodeMath, sanitizeLaTeXOutsideFences } from '@/appsdk/app/components/markdown/latex_utils';
import { MarkdownCodeRenderer, MarkdownPreRenderer } from '@/appsdk/app/components/markdown/markdown_code_renderer';
import { MarkdownCodeRendererContext } from '@/appsdk/app/components/markdown/markdown_code_renderer_context';
import { MdErrorBoundary } from '@/appsdk/app/components/markdown/markdown_error_boundary';
import { MarkdownPresentationContext } from '@/appsdk/app/components/markdown/markdown_presentation_context';
import { MarkdownTable } from '@/appsdk/app/components/markdown/markdown_table';
import { hostAppAPI } from '@/appsdk/app/spec/appapi';

const strictSchema = {
	...defaultSchema,
	attributes: {
		...defaultSchema.attributes,
		code: [['className', /^language-./, /^math-./]],
		input: defaultSchema.attributes?.input.filter(a => a !== 'value'),
	},
};

// Keep structural parsing, but postpone non-essential tree transforms.
// In particular, inline-code math can walk the entire tree twice.
const streamingRemarkPlugins: PluggableList = [remarkGfm, remarkMath];
const richRemarkPlugins: PluggableList = [remarkGfm, remarkMath, remarkInlineCodeMath, supersub, remarkGemoji];

const rehypeKatexOptions = {
	throwOnError: false,
};

const streamingRehypePlugins: PluggableList = [rehypeRaw, [rehypeSanitize, strictSchema], rehypeSlug];
const richRehypePlugins: PluggableList = [
	rehypeRaw,
	[rehypeSanitize, strictSchema],
	rehypeSlug,
	[rehypeKatex, rehypeKatexOptions] as const,
];

interface CustomComponentProps extends HTMLAttributes<HTMLElement>, ExtraProps {
	className?: string;
	children?: ReactNode;
	id?: string;
}

interface RefComponentProps extends AnchorHTMLAttributes<HTMLAnchorElement>, ExtraProps {
	href?: string;
	className?: string;
	children?: ReactNode;
}

interface EnhancedMarkdownProps {
	text: string;
	align?: string;
	isBusy?: boolean;
	hideMermaidCode?: boolean;
	hideH1Title?: boolean;
	diffPathCache?: DiffPathCacheSnapshot;
	diffPathCacheReady?: boolean;
	defaultCodeBlockExpanded?: boolean;
	enableMessageDiffs?: boolean;
	onLinkClick?: (href: string, event: ReactMouseEvent<HTMLAnchorElement>) => boolean;
}

const isExternalHref = (href?: string) => !!href && /^(https?:)?\/\/|^mailto:|^tel:/i.test(href);

const renderHeading = (
	tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6',
	baseClassName: string,
	options?: { hide?: boolean }
) =>
	function MarkdownHeading({ node: _node, children, className, id, ...rest }: CustomComponentProps) {
		const { hideH1Title } = useContext(MarkdownPresentationContext);
		if (options?.hide && hideH1Title) {
			return id ? <div id={id} className="scroll-mt-4" aria-hidden="true" /> : null;
		}

		const HeadingTag = tag;

		return (
			<HeadingTag {...rest} id={id} className={`${baseClassName} scroll-mt-4 ${className ?? ''}`.trim()}>
				{children}
			</HeadingTag>
		);
	};

function createMarkdownComponents(): Components {
	return {
		h1: renderHeading('h1', 'my-2 pt-2 text-xl font-bold', { hide: true }),
		h2: renderHeading('h2', 'my-2 pt-2 text-lg font-bold'),
		h3: renderHeading('h3', 'my-1 pt-2 text-base font-semibold'),
		h4: renderHeading('h4', 'my-1 pt-1 text-sm font-semibold'),
		h5: renderHeading('h5', 'my-1 pt-1 text-sm font-semibold'),
		h6: renderHeading('h6', 'my-1 pt-1 text-xs font-semibold uppercase tracking-wide'),

		ul: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<ul {...rest} className={`ml-4 list-disc py-1.5 pl-2 ${className ?? ''}`} style={{ fontSize: 14 }}>
				{children}
			</ul>
		),

		ol: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<ol {...rest} className={`ml-4 list-decimal py-1.5 pl-2 ${className ?? ''}`} style={{ fontSize: 14 }}>
				{children}
			</ol>
		),

		li: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<li {...rest} className={`p-0.5 ${className ?? ''}`} style={{ fontSize: 14 }}>
				{children}
			</li>
		),

		table: MarkdownTable,

		thead: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<thead {...rest} className={`bg-base-300 ${className ?? ''}`}>
				{children}
			</thead>
		),

		tbody: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<tbody {...rest} className={className ?? ''}>
				{children}
			</tbody>
		),

		tr: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<tr {...rest} className={`border-t ${className ?? ''}`}>
				{children}
			</tr>
		),

		th: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<th {...rest} className={`px-3 py-2 text-left align-top ${className ?? ''}`}>
				{children}
			</th>
		),

		td: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<td {...rest} className={`px-3 py-2 align-top ${className ?? ''}`}>
				{children}
			</td>
		),

		p: function MarkdownParagraph({ node: _node, className, children, ...rest }: CustomComponentProps) {
			const { align } = useContext(MarkdownPresentationContext);
			return (
				<p
					{...rest}
					className={`${className ?? ''} p-1 ${align} wrap-break-word`}
					style={{ lineHeight: 1.5, fontSize: 14 }}
				>
					{children}
				</p>
			);
		},

		blockquote: ({ node: _node, children, className, ...rest }: CustomComponentProps) => (
			<blockquote {...rest} className={`border-neutral/20 border-l-4 pl-4 italic ${className ?? ''}`}>
				{children}
			</blockquote>
		),

		a: function MarkdownLink({ node: _node, href, children, className, ...rest }: RefComponentProps) {
			const { onLinkClick } = useContext(MarkdownPresentationContext);
			const isExternal = isExternalHref(href);

			return (
				<a
					{...rest}
					href={href}
					target={isExternal ? '_blank' : undefined}
					rel={isExternal ? 'noopener noreferrer' : undefined}
					className={`cursor-pointer text-blue-600 hover:text-blue-800 ${className ?? ''}`}
					onClick={e => {
						if (!href) {
							e.preventDefault();
							return;
						}

						const handled = onLinkClick?.(href, e);
						if (handled) {
							e.preventDefault();
							return;
						}

						if (href.startsWith('#')) {
							return;
						}
						e.preventDefault();
						void hostAppAPI.openExternalURL(href);
					}}
				>
					{children}
					{isExternal && <FiExternalLink aria-hidden="true" size="0.9em" className="ml-1 inline align-[-0.1em]" />}
				</a>
			);
		},

		code: MarkdownCodeRenderer,
		pre: MarkdownPreRenderer,
	};
}

const markdownComponents = createMarkdownComponents();

const MarkdownDocument = memo(function MarkdownDocument({
	text,
	isBusy,
	enableMessageDiffs = false,
	inventoryOnly = false,
}: {
	text: string;
	isBusy: boolean;
	enableMessageDiffs?: boolean;
	inventoryOnly?: boolean;
}) {
	const messageScope = useMessageDiffScope();
	const scope = enableMessageDiffs && !isBusy ? messageScope : null;
	const inventoryRef = useRef<MessageDiffBlockSource[] | null>(null);
	const rehypePlugins = useMemo<PluggableList>(() => {
		const base = isBusy || inventoryOnly ? streamingRehypePlugins : richRehypePlugins;
		if (!scope) {
			return base;
		}
		return [
			...base,
			// The Markdown parser invokes this callback while it builds the tree during render.
			// The ref stages inventory for the layout effect; state here would schedule a render from the parser.
			// oxlint-disable-next-line react/refs
			createMessageDiffInventoryPlugin(sources => {
				inventoryRef.current = sources;
			}),
		];
	}, [inventoryOnly, isBusy, scope]);

	useLayoutEffect(() => {
		if (scope && inventoryRef.current) {
			scope.setSources(inventoryRef.current);
		}
	}, [inventoryOnly, scope, text]);

	return (
		<Markdown
			remarkPlugins={isBusy || inventoryOnly ? streamingRemarkPlugins : richRemarkPlugins}
			rehypePlugins={rehypePlugins}
			components={markdownComponents}
			allowedElements={inventoryOnly ? [] : undefined}
			skipHtml={false}
		>
			{text}
		</Markdown>
	);
});

export const MarkdownDiffInventory = memo(function MarkdownDiffInventory({ text }: { text: string }) {
	const processedText = useMemo(() => sanitizeLaTeXOutsideFences(text), [text]);

	return (
		<div hidden aria-hidden="true">
			<MdErrorBoundary source={text}>
				<MarkdownDocument text={processedText} isBusy={false} enableMessageDiffs inventoryOnly />
			</MdErrorBoundary>
		</div>
	);
});

export const EnhancedMarkdown = memo(function EnhancedMarkdown({
	text,
	align = 'left',
	isBusy = false,
	hideMermaidCode = false,
	hideH1Title = false,
	diffPathCache,
	diffPathCacheReady = true,
	defaultCodeBlockExpanded = true,
	enableMessageDiffs = false,
	onLinkClick,
}: EnhancedMarkdownProps) {
	const processedText = useMemo(() => (isBusy ? text : sanitizeLaTeXOutsideFences(text)), [isBusy, text]);
	const presentation = useMemo(() => ({ align, hideH1Title, onLinkClick }), [align, hideH1Title, onLinkClick]);
	const codeRendererSettings = useMemo(
		() => ({
			isBusy,
			hideMermaidCode,
			diffPathCache,
			diffPathCacheReady,
			defaultCodeBlockExpanded,
		}),
		[defaultCodeBlockExpanded, diffPathCache, diffPathCacheReady, hideMermaidCode, isBusy]
	);

	return (
		<MdErrorBoundary source={text} resetKey={isBusy}>
			<MarkdownPresentationContext.Provider value={presentation}>
				<MarkdownCodeRendererContext.Provider value={codeRendererSettings}>
					<MarkdownDocument text={processedText} isBusy={isBusy} enableMessageDiffs={enableMessageDiffs} />
				</MarkdownCodeRendererContext.Provider>
			</MarkdownPresentationContext.Provider>
		</MdErrorBoundary>
	);
});
