import type { ComponentType, MouseEvent, ReactNode } from 'react';
import type { Components } from 'react-markdown';

import type { Pluggable, PluggableList } from 'unified';

export type MarkdownPhase = 'streaming' | 'settled' | 'inventory';

type MarkdownLinkHandler = (href: string, event: MouseEvent<HTMLAnchorElement>) => boolean;

// oxlint-disable-next-line typescript/no-invalid-void-type
export type MarkdownURLOpener = (href: string) => void | Promise<unknown>;

export interface MarkdownDefaults {
	align: string;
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
	isBusy?: boolean;
	defaultExpanded?: boolean;
	messageDiffID?: string;
}

export type MarkdownFenceRenderer = ComponentType<CodeProps>;

interface MarkdownCodeActionProps extends CodeProps {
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
 * A preview augments the ordinary source block.
 * A fence renderer replaces the source block.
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
	children: (publish: MarkdownInventoryPublisher | undefined) => ReactNode;
}

export interface MarkdownDiffControlProps {
	language: string;
	diffText: string;
	messageDiffID?: string;
}

export interface MarkdownDiffAdapter {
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
 * Ordinary rehype transforms run before sanitization.
 * Trusted transforms run after sanitization.
 */
interface MarkdownTransforms {
	preprocess?: (source: string) => string;
	remarkPlugins?: PluggableList;
	rehypePlugins?: PluggableList;
	trustedRehypePlugins?: PluggableList;
}

export interface MarkdownPlugin {
	/**
	 * A later plugin with the same name replaces the earlier plugin
	 * without changing its registration position.
	 */
	name?: string;

	defaults?: Partial<MarkdownDefaults>;
	streaming?: Partial<MarkdownStreamingSettings>;
	code?: Partial<MarkdownCodeSettings>;

	pipeline?: (phase: MarkdownPhase) => MarkdownTransforms;

	rawHtml?: Pluggable | null;

	/**
	 * The engine owns the pre renderer and fence dispatcher.
	 */
	components?: Omit<Components, 'pre'>;

	fences?: Readonly<Record<string, MarkdownFenceRenderer | null>>;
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
	hideH1Title?: boolean;
	defaultCodeBlockExpanded?: boolean;

	/**
	 * Publish diff occurrences to the surrounding inventory scope.
	 * Standalone diff controls remain available without collection.
	 */
	collectDiffs?: boolean;

	onLinkClick?: MarkdownLinkHandler;
	config?: MarkdownConfig;
}

export interface MarkdownContentProps extends EnhancedMarkdownProps {
	documentID?: string;

	/**
	 * markdown: normal configured presentation.
	 * plain: source presentation with optional settled inventory.
	 * deferred: source presentation without parsing or inventory.
	 */
	mode?: 'markdown' | 'plain' | 'deferred';
}

export interface MarkdownDiffInventoryProps {
	text: string;
	config?: MarkdownConfig;
}

export interface MarkdownProviderProps {
	config: MarkdownConfig;
	children: ReactNode;
}
