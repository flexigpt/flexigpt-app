import type { ComponentType, MouseEvent, ReactElement, ReactNode } from 'react';
import type { Components } from 'react-markdown';

import type { Pluggable, PluggableList } from 'unified';

import type { DiffPathCacheSnapshot } from '@/appsdk/app/components/markdown_v2/features/diff/diff_path_cache';

export type MarkdownPhase = 'streaming' | 'settled' | 'inventory';

export type MarkdownLinkHandler = (href: string, event: MouseEvent<HTMLAnchorElement>) => boolean;

// oxlint-disable-next-line typescript/no-invalid-void-type
export type MarkdownURLOpener = (href: string) => void | Promise<unknown>;

export interface MarkdownDefaults {
	align: string;
	hideMermaidCode: boolean;
	hideH1Title: boolean;
	defaultCodeBlockExpanded: boolean;
}

export interface MarkdownStreamingSettings {
	cardMode: 'plain' | 'bounded';
	maxCharacters: number;
	maxLines: number;
	maxMarkers: number;
	intervalMs: number;
}

export interface MarkdownCodeSettings {
	copy: boolean;
	download: boolean;
	viewportMargin: string;
}

export interface CodeProps {
	language: string;
	value: string;
	isBusy: boolean;
	hideMermaidCode: boolean;
	diffPathCache?: DiffPathCacheSnapshot;
	diffPathCacheReady?: boolean;
	defaultExpanded?: boolean;
	disableControls?: boolean;
	messageDiffID?: string;
}

export type MarkdownFenceRenderer = ComponentType<CodeProps>;

export interface MarkdownCodeActionProps extends CodeProps {
	isExpanded: boolean;
	toggleExpanded: () => void;
}

export type MarkdownCodeAction = ComponentType<MarkdownCodeActionProps>;

export interface MarkdownHighlightProps {
	language: string;
	value: string;
	fallback: ReactNode;
}

export type MarkdownHighlighter = ComponentType<MarkdownHighlightProps>;

export type MarkdownPreviewStatus = 'idle' | 'rendering' | 'rendered' | 'error';

export interface MarkdownPreviewProps {
	code: string;
	language: string;

	onRenderStatusChange: (status: MarkdownPreviewStatus, message?: string) => void;
}

/**
 * A preview augments a code block.
 *
 * Unlike a fence renderer, it does not replace the ordinary code
 * header, download, copy, highlighting, or expansion behavior.
 */
export interface MarkdownCodePreview {
	Component: ComponentType<MarkdownPreviewProps>;
	label?: string;
	errorLabel: string;

	defaultExpanded?: boolean;

	expandOnError?: (props: CodeProps) => boolean;
}

export interface MarkdownDiffSource {
	id: string;
	language: string;
	diffText: string;
}

export type MarkdownInventoryPublisher = (sources: MarkdownDiffSource[]) => void;

export interface MarkdownInventoryBridgeProps {
	children: (publish: MarkdownInventoryPublisher | undefined) => ReactElement | null;
}

export interface MarkdownDiffControlProps {
	language: string;
	diffText: string;
	isBusy: boolean;
	pathCache?: DiffPathCacheSnapshot;
	pathCacheReady?: boolean;
	messageDiffID?: string;
}

/**
 * The rendering engine depends on this contract, not on a particular
 * diff controller or conversation implementation.
 */
export interface MarkdownDiffAdapter {
	/**
	 * Optional instrumentation for an actual inventory traversal.
	 */
	onInventoryPass?: () => void;

	matches: (value: string, language: string) => boolean;

	Control: ComponentType<MarkdownDiffControlProps>;

	InventoryBridge?: ComponentType<MarkdownInventoryBridgeProps>;
}

export interface MarkdownErrorFallbackProps {
	source: string;
	error: Error;
}

/**
 * A plugin may contribute separate transforms for each rendering phase.
 *
 * Normal rehype transforms run before the sanitizer.
 *
 * trustedRehypePlugins is reserved for application-installed renderers
 * which generate trusted presentation markup, such as KaTeX.
 */
export interface MarkdownTransforms {
	preprocess?: (source: string) => string;
	remarkPlugins?: PluggableList;
	rehypePlugins?: PluggableList;
	trustedRehypePlugins?: PluggableList;
}

export interface MarkdownPlugin {
	/**
	 * A later plugin with the same name replaces an earlier plugin.
	 * Unnamed extensions are appended independently.
	 */
	name?: string;

	defaults?: Partial<MarkdownDefaults>;
	streaming?: Partial<MarkdownStreamingSettings>;
	code?: Partial<MarkdownCodeSettings>;

	pipeline?: (phase: MarkdownPhase) => MarkdownTransforms;

	/**
	 * Raw HTML parser. Absence disables raw HTML presentation.
	 */
	rawHtml?: Pluggable | null;

	/**
	 * The pre renderer is reserved for the fence dispatcher.
	 */
	components?: Omit<Components, 'pre'>;

	/**
	 * Exact language registrations. null removes a registration.
	 */
	fences?: Readonly<Record<string, MarkdownFenceRenderer | null>>;

	/**
	 * Case-insensitive preview registrations.
	 */
	previews?: Readonly<Record<string, MarkdownCodePreview | null>>;

	codeActions?: Readonly<Record<string, MarkdownCodeAction | null>>;

	codeBlock?: MarkdownFenceRenderer | null;
	highlighter?: MarkdownHighlighter | null;
	diff?: MarkdownDiffAdapter | null;

	openExternalURL?: MarkdownURLOpener | null;

	errorFallback?: ComponentType<MarkdownErrorFallbackProps> | null;
}

export interface MarkdownPipeline {
	readonly preprocess: readonly ((source: string) => string)[];

	readonly remarkPlugins: PluggableList;
	readonly rehypePlugins: PluggableList;
	readonly skipHtml: boolean;
}

export interface MarkdownConfig {
	readonly defaults: Readonly<MarkdownDefaults>;

	readonly streaming: Readonly<MarkdownStreamingSettings>;

	readonly code: Readonly<MarkdownCodeSettings>;

	readonly components: Readonly<Omit<Components, 'pre'>>;

	readonly fences: Readonly<Record<string, MarkdownFenceRenderer | undefined>>;

	readonly previewFor: (language: string) => MarkdownCodePreview | undefined;

	readonly codeActions: readonly {
		readonly id: string;
		readonly Component: MarkdownCodeAction;
	}[];

	readonly codeBlock: MarkdownFenceRenderer | null;
	readonly highlighter: MarkdownHighlighter | null;
	readonly diff: MarkdownDiffAdapter | null;
	readonly openExternalURL: MarkdownURLOpener | null;

	readonly errorFallback: ComponentType<MarkdownErrorFallbackProps> | null;

	readonly pipelines: Readonly<Record<MarkdownPhase, MarkdownPipeline>>;
}

export interface EnhancedMarkdownProps {
	text: string;
	align?: string;
	isBusy?: boolean;
	hideMermaidCode?: boolean;
	hideH1Title?: boolean;
	defaultCodeBlockExpanded?: boolean;
	diffPathCache?: DiffPathCacheSnapshot;
	diffPathCacheReady?: boolean;
	enableMessageDiffs?: boolean;
	onLinkClick?: MarkdownLinkHandler;
	config?: MarkdownConfig;
}

export interface MarkdownContentProps extends EnhancedMarkdownProps {
	documentID?: string;
	renderAsMarkdown?: boolean;
	deferRichRendering?: boolean;
	streamingText?: string;
}

export interface MessageContentCardProps extends Omit<MarkdownContentProps, 'documentID' | 'text'> {
	messageID: string;
	content: string;
}

export interface MarkdownDiffInventoryProps {
	text: string;
	config?: MarkdownConfig;
}

export interface MarkdownProviderProps {
	config: MarkdownConfig;
	children: ReactNode;
}
