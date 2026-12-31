import type { SvgAsset, SvgTheme } from '@/appsdk/app/components/svg/svg_asset';

export const DIAGRAM_SESSION_OWNER = 'diagrammer';
export const NEW_DIAGRAM_TITLE = 'New diagram';

export const MAX_DIAGRAM_SOURCE_BYTES = 2 * 1024 * 1024;

export const DIAGRAM_FORMATS = ['mermaid', 'd2', 'graphviz', 'excalidraw', 'drawio'] as const;

export type DiagramFormat = (typeof DIAGRAM_FORMATS)[number];

export interface DiagramSource {
	format: DiagramFormat;
	source: string;
}

export interface DiagramVersion extends DiagramSource {
	id: string;
	summary: string;
	createdAt: string;
	executionID?: string;
}

export interface SelectionContext {
	id: string;
	label: string;
	lineRange?: [number, number];
	charRange?: [number, number];
	snippet: string;
}

export interface DiagramRenderFailure {
	message: string;
	line?: number;
	column?: number;
}

export interface DiagramAdapter {
	readonly format: DiagramFormat;

	renderSvg(source: string, theme: SvgTheme): Promise<string>;

	resolveClick(target: SVGElement, source: string): SelectionContext | null;

	sanitizeForLlm(source: string): string;

	resolveAnchor?(target: SVGElement, selection: SelectionContext): Element | null;
}

export interface DiagramPreview extends DiagramSource {
	asset: SvgAsset;
}

export interface InvalidDiagramCandidate extends DiagramSource {
	id: string;
	summary: string;
	error: DiagramRenderFailure;
}

export interface DiagramHistory {
	versions: DiagramVersion[];
	invalid?: InvalidDiagramCandidate;
	lastAssistantID?: string;
	protocolError?: string;
}

const DIAGRAM_FORMAT_NAMES: readonly string[] = DIAGRAM_FORMATS;

export function isDiagramFormat(value: unknown): value is DiagramFormat {
	return typeof value === 'string' && DIAGRAM_FORMAT_NAMES.includes(value);
}

export function sameDiagram(left: DiagramSource | undefined, right: DiagramSource | undefined): boolean {
	return left?.format === right?.format && left?.source === right?.source;
}

export function emptyDiagram(format: DiagramFormat = 'mermaid'): DiagramSource {
	return { format, source: '' };
}
