// appsdk/utils/markdown/markdown_utils_interface.ts

import type { TextRange } from '@/appsdk/utils/text/text_range';

/** Code-block metadata without dependency on a particular Markdown parser AST. */
export interface MarkdownCodeBlock {
	readonly id: string;
	readonly language?: string;
	readonly text: string;
	readonly fullRange: TextRange;
	readonly contentRange: TextRange;
	readonly complete: boolean;
}

/** Parsed link data. Parsing does not authorize navigation or fetching. */
export interface MarkdownLink {
	readonly text: string;
	readonly url: string;
	readonly range: TextRange;
}

/** Bounded structural information used by renderers and diff discovery. */
export interface MarkdownAnalysis {
	readonly codeBlocks: readonly MarkdownCodeBlock[];
	readonly links: readonly MarkdownLink[];
	readonly messages: readonly string[];
}

/** Pure analysis and copy-text operations. */
export interface IMarkdownUtilities {
	analyze(request: {
		readonly source: string;
		readonly sourceComplete: boolean;
		readonly maxCharacters?: number;
	}): MarkdownAnalysis;

	toPlainText(source: string): string;
}
