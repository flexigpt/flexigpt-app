// oxlint-disable unicorn/prefer-dom-node-dataset
import { Inflate } from 'fflate';

import type { DiagramAdapter, SelectionContext } from '@/diagrams/spec';
import { elementLabel } from '@/diagrams/lib/selection';
import { MAX_DIAGRAM_SOURCE_BYTES } from '@/diagrams/spec';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const DRAWIO_CACHE_LIMIT = 8;
const PAGE_GAP = 40;
const VIEW_PADDING = 24;

interface DrawioCellInfo {
	label: string;
	snippet: string;
}

interface DrawioCellRange {
	lineRange: [number, number];
	charRange: [number, number];
	snippet: string;
}

interface DrawioPage {
	index: number;
	id: string;
	name: string;
	attributes: readonly (readonly [string, string])[];
	modelRange?: [number, number];
	model: XMLDocument;
	cells: ReadonlyMap<string, DrawioCellInfo>;
	rangeCache: Map<string, DrawioCellRange | null>;
}

interface DrawioDocument {
	standaloneModel: boolean;
	rootAttributes: readonly (readonly [string, string])[];
	pages: readonly DrawioPage[];
}

interface RenderedPage {
	page: DrawioPage;
	svg: SVGSVGElement;
	bounds: {
		x: number;
		y: number;
		width: number;
		height: number;
	};
}

interface MaxGraphRectangle {
	x?: number;
	y?: number;
	width?: number;
	height?: number;
}

interface MaxGraphModel {
	beginUpdate?: () => void;
	endUpdate?: () => void;
	getRoot?: () => unknown;
	getChildCount?: (cell: unknown) => number;
	getChildAt?: (cell: unknown, index: number) => unknown;
}

interface MaxGraphView {
	getState?: (cell: unknown) => unknown;
	validate?: () => void;
	getGraphBounds?: () => MaxGraphRectangle;
	graphBounds?: MaxGraphRectangle;
}

interface MaxGraphStylesheet {
	getDefaultVertexStyle?: () => unknown;
	getDefaultEdgeStyle?: () => unknown;
}

interface MaxGraphGraph {
	getDataModel?: () => MaxGraphModel | undefined;
	getModel?: () => MaxGraphModel | undefined;
	getView?: () => MaxGraphView | undefined;
	getGraphBounds?: () => MaxGraphRectangle;
	getStylesheet?: () => MaxGraphStylesheet | undefined;
	view?: MaxGraphView;
	refresh?: () => void;
	destroy?: () => void;
	setEnabled?: (enabled: boolean) => void;
	setPanning?: (enabled: boolean) => void;
	setTooltips?: (enabled: boolean) => void;
	setCellsEditable?: (enabled: boolean) => void;
	setCellsMovable?: (enabled: boolean) => void;
	setCellsResizable?: (enabled: boolean) => void;
	setCellsBendable?: (enabled: boolean) => void;
}

interface MaxGraphCodec {
	decode(node: Node, into: unknown): unknown;
}

interface MaxGraphModule {
	Graph: new (container: HTMLElement) => MaxGraphGraph;
	Codec: new (document?: XMLDocument) => MaxGraphCodec;
	Stencil?: new (description: Element) => unknown;
	StencilRegistry?: {
		addStencil?: (name: string, stencil: unknown) => void;
	};
	registerAllCodecs?: () => void;
	registerCoreCodecs?: () => void;
}

interface MaxGraphCandidate extends Partial<MaxGraphModule> {
	default?: Partial<MaxGraphModule> & {
		mxCodec?: MaxGraphModule['Codec'];
	};
	mxCodec?: MaxGraphModule['Codec'];
}

let maxGraphPromise: Promise<MaxGraphModule> | undefined;

const drawioDocumentCache = new Map<string, DrawioDocument>();

function assertDrawioSourceSize(source: string): void {
	if (new TextEncoder().encode(source).byteLength > MAX_DIAGRAM_SOURCE_BYTES) {
		throw new Error('The Draw.io source exceeds the 2 MiB source limit.');
	}
}

async function loadMaxGraph(): Promise<MaxGraphModule> {
	if (maxGraphPromise) {
		return maxGraphPromise;
	}

	// oxlint-disable-next-line no-restricted-imports
	const request = import('@maxgraph/core').then(loaded => {
		const candidate = loaded as unknown as MaxGraphCandidate;
		const graph = candidate.Graph ?? candidate.default?.Graph;
		const codec = candidate.Codec ?? candidate.mxCodec ?? candidate.default?.Codec ?? candidate.default?.mxCodec;

		if (typeof graph !== 'function' || typeof codec !== 'function') {
			throw new TypeError('The installed @maxgraph/core package does not expose Graph and Codec.');
		}

		const registerCodecs =
			candidate.registerAllCodecs ??
			candidate.registerCoreCodecs ??
			candidate.default?.registerAllCodecs ??
			candidate.default?.registerCoreCodecs;

		registerCodecs?.();

		return {
			Graph: graph as MaxGraphModule['Graph'],
			Codec: codec as MaxGraphModule['Codec'],
			...((candidate.Stencil ?? candidate.default?.Stencil)
				? { Stencil: (candidate.Stencil ?? candidate.default?.Stencil) as MaxGraphModule['Stencil'] }
				: {}),
			...((candidate.StencilRegistry ?? candidate.default?.StencilRegistry)
				? {
						StencilRegistry: (candidate.StencilRegistry ??
							candidate.default?.StencilRegistry) as MaxGraphModule['StencilRegistry'],
					}
				: {}),
		};
	});

	maxGraphPromise = request;

	void request.catch(() => {
		if (maxGraphPromise === request) {
			maxGraphPromise = undefined;
		}
	});

	return request;
}

function parseXml(source: string): XMLDocument {
	if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
		throw new Error('Draw.io document type and entity declarations are not supported.');
	}

	const parsed = new DOMParser().parseFromString(source, 'application/xml');
	const error = parsed.querySelector('parsererror');

	if (error) {
		throw new Error(error.textContent?.trim() || 'Invalid Draw.io XML.');
	}

	return parsed;
}

function parseGraphModel(source: string): XMLDocument {
	const parsed = parseXml(source);

	if (parsed.documentElement.localName !== 'mxGraphModel') {
		throw new Error('A Draw.io page must contain an mxGraphModel element.');
	}

	return parsed;
}

function decodeCompressedDiagram(source: string): string {
	let binary: string;

	try {
		binary = atob(source.replaceAll(/\s/g, ''));
	} catch {
		throw new Error('The compressed Draw.io page is not valid base64.');
	}

	const data = Uint8Array.from(binary, character => character.charCodeAt(0));
	const chunks: Uint8Array[] = [];
	let size = 0;

	const inflater = new Inflate(chunk => {
		size += chunk.length;

		if (size > MAX_DIAGRAM_SOURCE_BYTES * 3) {
			throw new Error('The decompressed Draw.io document is too large.');
		}

		chunks.push(new Uint8Array(chunk));
	});

	for (let offset = 0; offset < data.length; offset += 4096) {
		const end = Math.min(offset + 4096, data.length);
		inflater.push(data.subarray(offset, end), end === data.length);
	}

	const inflated = new Uint8Array(size);
	let offset = 0;

	for (const chunk of chunks) {
		inflated.set(chunk, offset);
		offset += chunk.length;
	}

	let decoded: string;

	try {
		decoded = decodeURIComponent(new TextDecoder('utf-8', { fatal: true }).decode(inflated));
	} catch {
		throw new Error('The compressed Draw.io page is not valid UTF-8 URL-encoded XML.');
	}

	assertDrawioSourceSize(decoded);

	return decoded;
}

function attributesOf(element: Element): readonly (readonly [string, string])[] {
	return [...element.attributes].map(attribute => [attribute.name, attribute.value] as const);
}

function cellWrapper(cell: Element): Element | null {
	const parent = cell.parentElement;

	if (!parent) {
		return null;
	}

	return parent.localName === 'UserObject' || parent.localName === 'object' ? parent : null;
}

function cellRawValue(cell: Element): string {
	const wrapper = cellWrapper(cell);
	return wrapper?.getAttribute('label') ?? cell.getAttribute('value') ?? '';
}

function plainLabel(value: string): string {
	return value
		.replaceAll(/<br\s*\/?>/gi, '\n')
		.replaceAll(/<[^>]*>/g, '')
		.replaceAll('&nbsp;', ' ')
		.replaceAll(/\s+/g, ' ')
		.trim()
		.slice(0, 2000);
}

function multilineLabel(value: string): string {
	return value
		.replaceAll(/<br\s*\/?>/gi, '\n')
		.replaceAll(/<\/(?:div|p|li|tr)>/gi, '\n')
		.replaceAll(/<[^>]*>/g, '')
		.replaceAll('&nbsp;', ' ')
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&')
		.replaceAll(/[ \t]+\n/g, '\n')
		.replaceAll(/\n{3,}/g, '\n\n')
		.trim()
		.slice(0, 2000);
}

function indexCells(model: XMLDocument): Map<string, DrawioCellInfo> {
	const cells = new Map<string, DrawioCellInfo>();

	for (const cell of model.querySelectorAll('mxCell')) {
		const wrapper = cellWrapper(cell);
		const owner = wrapper ?? cell;
		const label = plainLabel(cellRawValue(cell));
		const snippet = new XMLSerializer().serializeToString(owner).slice(0, 2000);
		const identifiers = [cell.getAttribute('id'), wrapper?.getAttribute('id')].filter((value): value is string =>
			Boolean(value)
		);

		for (const id of identifiers) {
			if (!cells.has(id)) {
				cells.set(id, { label, snippet });
			}
		}
	}

	for (const cell of model.querySelectorAll('mxCell')) {
		const style = cell.getAttribute('style') ?? '';

		if (/(?:^|;)\s*(?:image\s*=|shape\s*=\s*image(?:;|$))/i.test(style)) {
			throw new Error('Draw.io image cells are not supported.');
		}
	}

	if (model.querySelector('shapes image')) {
		throw new Error('Draw.io embedded stencil images are not supported.');
	}

	return cells;
}

function sourceModelRanges(source: string): [number, number][] {
	const ranges: [number, number][] = [];
	const expression = /<mxGraphModel\b[\s\S]*?<\/mxGraphModel\s*>/gi;

	for (const match of source.matchAll(expression)) {
		if (match.index !== undefined) {
			ranges.push([match.index, match.index + match[0].length]);
		}
	}

	return ranges;
}

function createPage(input: {
	index: number;
	id: string;
	name: string;
	attributes: readonly (readonly [string, string])[];
	modelSource: string;
	modelRange?: [number, number];
}): DrawioPage {
	const model = parseGraphModel(input.modelSource);

	return {
		index: input.index,
		id: input.id,
		name: input.name,
		attributes: input.attributes,
		...(input.modelRange ? { modelRange: input.modelRange } : {}),
		model,
		cells: indexCells(model),
		rangeCache: new Map(),
	};
}

function pagePayload(diagram: Element): { modelSource: string; embeddedModel: boolean } {
	const embedded = [...diagram.children].find(child => child.localName === 'mxGraphModel');

	if (embedded) {
		return {
			modelSource: new XMLSerializer().serializeToString(embedded),
			embeddedModel: true,
		};
	}

	const content = diagram.textContent?.trim();

	if (!content) {
		throw new Error('The Draw.io page contains no graph model.');
	}

	return {
		modelSource: content.startsWith('<') ? content : decodeCompressedDiagram(content),
		embeddedModel: false,
	};
}

function cacheDrawioDocument(source: string, document: DrawioDocument): void {
	if (drawioDocumentCache.has(source)) {
		drawioDocumentCache.delete(source);
	}

	drawioDocumentCache.set(source, document);

	while (drawioDocumentCache.size > DRAWIO_CACHE_LIMIT) {
		const oldest = drawioDocumentCache.keys().next().value;

		if (oldest === undefined) {
			break;
		}

		drawioDocumentCache.delete(oldest);
	}
}

function readDrawioDocument(source: string): DrawioDocument {
	const cached = drawioDocumentCache.get(source);

	if (cached) {
		drawioDocumentCache.delete(source);
		drawioDocumentCache.set(source, cached);
		return cached;
	}

	assertDrawioSourceSize(source);

	const parsed = parseXml(source);
	const root = parsed.documentElement;
	let result: DrawioDocument;

	if (root.localName === 'mxGraphModel') {
		const ranges = sourceModelRanges(source);

		result = {
			standaloneModel: true,
			rootAttributes: attributesOf(root),
			pages: [
				createPage({
					index: 0,
					id: 'page-1',
					name: 'Page 1',
					attributes: [],
					modelSource: new XMLSerializer().serializeToString(root),
					...(ranges.length === 1 ? { modelRange: ranges[0] } : {}),
				}),
			],
		};
	} else if (root.localName === 'mxfile') {
		const diagrams = [...root.children].filter(child => child.localName === 'diagram');

		if (diagrams.length === 0) {
			throw new Error('The Draw.io file contains no diagram pages.');
		}

		const payloads = diagrams.map(p => {
			return pagePayload(p);
		});
		const embeddedCount = payloads.filter(payload => payload.embeddedModel).length;
		const modelRanges = sourceModelRanges(source);
		const canMapEmbeddedRanges = modelRanges.length === embeddedCount;
		let rangeIndex = 0;

		result = {
			standaloneModel: false,
			rootAttributes: attributesOf(root),
			pages: diagrams.map((diagram, index) => {
				const payload = payloads[index];

				return createPage({
					index,
					id: diagram.getAttribute('id') || `page-${index + 1}`,
					name: diagram.getAttribute('name') || `Page ${index + 1}`,
					attributes: attributesOf(diagram),
					modelSource: payload.modelSource,
					...(payload.embeddedModel && canMapEmbeddedRanges ? { modelRange: modelRanges[rangeIndex++] } : {}),
				});
			}),
		};
	} else {
		throw new Error('Expected an mxGraphModel or mxfile Draw.io document.');
	}

	const contentCells = result.pages.reduce(
		(count, page) => count + [...page.cells.keys()].filter(id => id !== '0' && id !== '1').length,
		0
	);

	if (contentCells === 0) {
		throw new Error('The Draw.io document has no supported cells.');
	}

	cacheDrawioDocument(source, result);

	return result;
}

interface XmlTag {
	name: string;
	lowerName: string;
	start: number;
	end: number;
	closing: boolean;
	selfClosing: boolean;
	raw: string;
}

function isXmlNameCharacter(character: string): boolean {
	return /[A-Za-z0-9_.:-]/.test(character);
}

function nextXmlTag(source: string, from: number, limit: number): XmlTag | null {
	let cursor = from;

	while (cursor < limit) {
		const start = source.indexOf('<', cursor);

		if (start < 0 || start >= limit) {
			return null;
		}

		if (source.startsWith('<!--', start)) {
			const end = source.indexOf('-->', start + 4);
			cursor = end < 0 ? limit : end + 3;
			continue;
		}

		if (source.startsWith('<![CDATA[', start)) {
			const end = source.indexOf(']]>', start + 9);
			cursor = end < 0 ? limit : end + 3;
			continue;
		}

		if (source.startsWith('<?', start)) {
			const end = source.indexOf('?>', start + 2);
			cursor = end < 0 ? limit : end + 2;
			continue;
		}

		if (source.startsWith('<!', start)) {
			const end = source.indexOf('>', start + 2);
			cursor = end < 0 ? limit : end + 1;
			continue;
		}

		let offset = start + 1;
		let closing = false;

		if (source[offset] === '/') {
			closing = true;
			offset += 1;
		}

		if (!/[A-Za-z_]/.test(source[offset] ?? '')) {
			cursor = start + 1;
			continue;
		}

		const nameStart = offset;

		while (offset < limit && isXmlNameCharacter(source[offset])) {
			offset += 1;
		}

		const name = source.slice(nameStart, offset);
		let quote: string | undefined;

		while (offset < limit) {
			const character = source[offset];

			if (quote) {
				if (character === quote) {
					quote = undefined;
				}
			} else if (character === '"' || character === "'") {
				quote = character;
			} else if (character === '>') {
				const end = offset + 1;
				const raw = source.slice(start, end);

				return {
					name,
					lowerName: name.toLowerCase(),
					start,
					end,
					closing,
					selfClosing: !closing && /\/\s*>$/.test(raw),
					raw,
				};
			}

			offset += 1;
		}

		return null;
	}

	return null;
}

function decodeXmlAttribute(value: string): string {
	return value
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&');
}

function tagAttribute(tag: XmlTag, expectedName: string): string | undefined {
	if (tag.closing) {
		return undefined;
	}

	let cursor = 1;

	while (/\s/.test(tag.raw[cursor] ?? '')) {
		cursor += 1;
	}

	while (cursor < tag.raw.length && isXmlNameCharacter(tag.raw[cursor])) {
		cursor += 1;
	}

	while (cursor < tag.raw.length - 1) {
		while (/\s/.test(tag.raw[cursor] ?? '')) {
			cursor += 1;
		}

		if (tag.raw[cursor] === '/' || tag.raw[cursor] === '>') {
			return undefined;
		}

		const nameStart = cursor;

		while (cursor < tag.raw.length && isXmlNameCharacter(tag.raw[cursor])) {
			cursor += 1;
		}

		if (nameStart === cursor) {
			cursor += 1;
			continue;
		}

		const name = tag.raw.slice(nameStart, cursor);

		while (/\s/.test(tag.raw[cursor] ?? '')) {
			cursor += 1;
		}

		if (tag.raw[cursor] !== '=') {
			continue;
		}

		cursor += 1;

		while (/\s/.test(tag.raw[cursor] ?? '')) {
			cursor += 1;
		}

		// oxlint-disable-next-line no-useless-assignment
		let value = '';

		if (tag.raw[cursor] === '"' || tag.raw[cursor] === "'") {
			const quote = tag.raw[cursor];
			cursor += 1;
			const valueStart = cursor;

			while (cursor < tag.raw.length && tag.raw[cursor] !== quote) {
				cursor += 1;
			}

			value = tag.raw.slice(valueStart, cursor);
			cursor += 1;
		} else {
			const valueStart = cursor;

			while (cursor < tag.raw.length && !/\s|\/|>/.test(tag.raw[cursor])) {
				cursor += 1;
			}

			value = tag.raw.slice(valueStart, cursor);
		}

		if (name.toLowerCase() === expectedName.toLowerCase()) {
			return decodeXmlAttribute(value);
		}
	}

	return undefined;
}

function findMatchingTagEnd(source: string, open: XmlTag, limit: number): number {
	if (open.selfClosing) {
		return open.end;
	}

	let depth = 1;
	let cursor = open.end;

	while (cursor < limit) {
		const tag = nextXmlTag(source, cursor, limit);

		if (!tag) {
			return open.end;
		}

		cursor = tag.end;

		if (tag.lowerName !== open.lowerName) {
			continue;
		}

		if (tag.closing) {
			depth -= 1;

			if (depth === 0) {
				return tag.end;
			}
		} else if (!tag.selfClosing) {
			depth += 1;
		}
	}

	return open.end;
}

function lineAt(source: string, offset: number): number {
	let line = 1;

	for (let index = 0; index < offset; index += 1) {
		if (source.charCodeAt(index) === 10) {
			line += 1;
		}
	}

	return line;
}

function findXmlCellRange(source: string, id: string, scope?: [number, number]): DrawioCellRange | null {
	const start = scope?.[0] ?? 0;
	const end = scope?.[1] ?? source.length;
	const matches: { start: number; end: number }[] = [];
	let cursor = start;

	while (cursor < end) {
		const tag = nextXmlTag(source, cursor, end);

		if (!tag) {
			break;
		}

		cursor = tag.end;

		if (tag.closing || !['mxcell', 'userobject', 'object'].includes(tag.lowerName) || tagAttribute(tag, 'id') !== id) {
			continue;
		}

		matches.push({
			start: tag.start,
			end: findMatchingTagEnd(source, tag, end),
		});
	}

	const outerMatches = matches.filter(
		candidate =>
			!matches.some(
				other =>
					other !== candidate &&
					other.start <= candidate.start &&
					other.end >= candidate.end &&
					(other.start < candidate.start || other.end > candidate.end)
			)
	);

	if (outerMatches.length !== 1) {
		return null;
	}

	const match = outerMatches[0];
	const startLine = lineAt(source, match.start);
	const endLine = lineAt(source, Math.max(match.start, match.end - 1));

	return {
		lineRange: [startLine, Math.max(startLine, endLine)],
		charRange: [match.start, match.end],
		snippet: source.slice(match.start, match.end).trim().slice(0, 2000),
	};
}

function cellRangeFor(page: DrawioPage, source: string, id: string): DrawioCellRange | undefined {
	if (page.rangeCache.has(id)) {
		return page.rangeCache.get(id) ?? undefined;
	}

	const range = page.modelRange ? findXmlCellRange(source, id, page.modelRange) : null;

	page.rangeCache.set(id, range);

	return range ?? undefined;
}

function graphModel(graph: MaxGraphGraph): MaxGraphModel {
	const model = graph.getDataModel?.() ?? graph.getModel?.();

	if (!model) {
		throw new Error('MaxGraph did not expose a graph data model.');
	}

	return model;
}

function applyDefaultStyleValues(style: unknown, defaults: Record<string, string>): void {
	if (style instanceof Map) {
		for (const [key, value] of Object.entries(defaults)) {
			style.set(key, value);
		}

		return;
	}

	if (!style || typeof style !== 'object') {
		return;
	}

	const record = style as Record<string, unknown>;

	for (const [key, value] of Object.entries(defaults)) {
		record[key] = value;
	}
}

function configureGraph(graph: MaxGraphGraph, dark: boolean): void {
	graph.setEnabled?.(false);
	graph.setPanning?.(false);
	graph.setTooltips?.(false);
	graph.setCellsEditable?.(false);
	graph.setCellsMovable?.(false);
	graph.setCellsResizable?.(false);
	graph.setCellsBendable?.(false);

	const mutable = graph as unknown as Record<string, unknown>;

	mutable.dialect = 'svg';
	mutable.pageVisible = false;
	mutable.gridEnabled = false;
	mutable.background = 'none';
	mutable.border = 0;
	mutable.htmlLabels = false;
	mutable.isHtmlLabel = () => false;
	mutable.convertValueToString = (cell: unknown): string => {
		if (!cell || typeof cell !== 'object') {
			return '';
		}

		const value =
			(cell as { getValue?: () => unknown; value?: unknown }).getValue?.() ?? (cell as { value?: unknown }).value;

		if (typeof value === 'string') {
			return multilineLabel(value);
		}

		const element = asElement(value);
		if (element) {
			return multilineLabel(element.getAttribute('label') ?? '');
		}

		return '';
	};

	const stylesheet = graph.getStylesheet?.();
	const foreground = dark ? '#e5e7eb' : '#252a34';
	const fill = dark ? '#343943' : '#ffffff';

	applyDefaultStyleValues(stylesheet?.getDefaultVertexStyle?.(), {
		fontColor: foreground,
		strokeColor: foreground,
		fillColor: fill,
	});
	applyDefaultStyleValues(stylesheet?.getDefaultEdgeStyle?.(), {
		fontColor: foreground,
		strokeColor: foreground,
	});
}

function registerEmbeddedStencils(page: DrawioPage, maxGraph: MaxGraphModule): void {
	if (!maxGraph.Stencil || !maxGraph.StencilRegistry?.addStencil) {
		return;
	}

	for (const shape of page.model.querySelectorAll('shapes > shape[name]')) {
		const name = shape.getAttribute('name');

		if (!name) {
			continue;
		}

		try {
			maxGraph.StencilRegistry.addStencil(name, new maxGraph.Stencil(shape));
		} catch {
			// A malformed optional custom stencil must not stop built-in shape rendering.
		}
	}
}

function decodePageIntoGraph(page: DrawioPage, graph: MaxGraphGraph, maxGraph: MaxGraphModule): void {
	const model = graphModel(graph);

	registerEmbeddedStencils(page, maxGraph);

	model.beginUpdate?.();

	try {
		const codec = new maxGraph.Codec(page.model);
		(codec as unknown as { allowEval?: boolean }).allowEval = false;
		codec.decode(page.model.documentElement, model);
	} finally {
		model.endUpdate?.();
	}

	graph.refresh?.();
	(graph.getView?.() ?? graph.view)?.validate?.();
}

function finiteNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function positiveDimension(value: string | null): number | undefined {
	if (value === null) {
		return undefined;
	}

	const parsed = Number(value);

	return Number.isFinite(parsed) && parsed > 0 && parsed <= 100_000 ? parsed : undefined;
}

function pageBounds(page: DrawioPage, graph: MaxGraphGraph): RenderedPage['bounds'] {
	const view = graph.getView?.() ?? graph.view;
	const raw = graph.getGraphBounds?.() ?? view?.getGraphBounds?.() ?? view?.graphBounds;
	let left = finiteNumber(raw?.x, 0);
	let top = finiteNumber(raw?.y, 0);
	let right = left + Math.max(1, finiteNumber(raw?.width, 1));
	let bottom = top + Math.max(1, finiteNumber(raw?.height, 1));
	const root = page.model.documentElement;

	if (root.getAttribute('page') === '1') {
		const scale = positiveDimension(root.getAttribute('pageScale')) ?? 1;
		const width = positiveDimension(root.getAttribute('pageWidth'));
		const height = positiveDimension(root.getAttribute('pageHeight'));

		if (width) {
			left = Math.min(left, 0);
			right = Math.max(right, width * scale);
		}

		if (height) {
			top = Math.min(top, 0);
			bottom = Math.max(bottom, height * scale);
		}
	}

	return {
		x: left - VIEW_PADDING,
		y: top - VIEW_PADDING,
		width: Math.max(1, right - left + VIEW_PADDING * 2),
		height: Math.max(1, bottom - top + VIEW_PADDING * 2),
	};
}

function asElement(value: unknown): Element | undefined {
	return value && typeof value === 'object' && (value as { nodeType?: unknown }).nodeType === 1
		? (value as Element)
		: undefined;
}

function maxGraphCellID(cell: unknown): string | undefined {
	if (!cell || typeof cell !== 'object') {
		return undefined;
	}

	const typed = cell as {
		getId?: () => unknown;
		id?: unknown;
	};
	const value = typed.getId?.() ?? typed.id;

	return typeof value === 'string' && value ? value : typeof value === 'number' ? String(value) : undefined;
}

function walkMaxGraphCells(model: MaxGraphModel, visit: (cell: unknown) => void): void {
	const root = model.getRoot?.();

	if (!root) {
		return;
	}

	const seen = new Set<unknown>();

	const walk = (cell: unknown) => {
		if (seen.has(cell)) {
			return;
		}

		seen.add(cell);
		visit(cell);

		const count = Math.max(0, model.getChildCount?.(cell) ?? 0);

		for (let index = 0; index < count; index += 1) {
			walk(model.getChildAt?.(cell, index));
		}
	};

	walk(root);
}

function stampCellIDs(page: DrawioPage, graph: MaxGraphGraph): void {
	const model = graphModel(graph);
	const view = graph.getView?.() ?? graph.view;

	if (!view?.getState) {
		return;
	}

	walkMaxGraphCells(model, cell => {
		const id = maxGraphCellID(cell);

		if (!id || id === '0' || id === '1') {
			return;
		}

		const state = view.getState?.(cell) as
			| {
					shape?: { node?: unknown };
					text?: { node?: unknown };
					control?: { node?: unknown };
			  }
			| undefined;

		if (!state) {
			return;
		}

		const label = page.cells.get(id)?.label;

		const mark = (node: unknown, primary: boolean): boolean => {
			const element = asElement(node);

			if (!element) {
				return false;
			}

			element.setAttribute('data-cell-id', id);
			element.setAttribute('data-drawio-page', String(page.index));

			if (label) {
				element.setAttribute('data-cell-label', label);
			}

			if (primary) {
				element.setAttribute('data-cell-primary', 'true');
			}

			return true;
		};

		const markedShape = mark(state.shape?.node, true);
		const markedText = mark(state.text?.node, !markedShape);

		if (!markedShape && !markedText) {
			mark(state.control?.node, true);
		} else {
			mark(state.control?.node, false);
		}
	});
}

function sanitizeRenderedSvg(svg: SVGSVGElement): void {
	for (const node of svg.querySelectorAll('script, iframe, object, embed, foreignObject, image')) {
		node.remove();
	}

	for (const element of [svg, ...svg.querySelectorAll('*')]) {
		// oxlint-disable-next-line unicorn/no-useless-spread
		for (const attribute of [...element.attributes]) {
			if (/^on/i.test(attribute.name)) {
				element.removeAttribute(attribute.name);
				continue;
			}

			if (/^(?:xlink:)?href$/i.test(attribute.name) && /^\s*(?:javascript|vbscript):/i.test(attribute.value)) {
				element.removeAttribute(attribute.name);
				continue;
			}

			if (attribute.name === 'style' && /url\(\s*['"]?\s*javascript:/i.test(attribute.value)) {
				element.removeAttribute('style');
			}
		}
	}
}

function namespacedSvgIDs(svg: SVGSVGElement, prefix: string): void {
	const elements = [svg, ...svg.querySelectorAll('*')];
	const identifiers = new Map<string, string>();

	for (const element of elements) {
		const id = element.getAttribute('id');

		if (id) {
			identifiers.set(id, `${prefix}${id}`);
		}
	}

	if (identifiers.size === 0) {
		return;
	}

	const replaceReferences = (value: string): string =>
		value.replaceAll(/url\(\s*(['"]?)#([^)"'\s]+)\1\s*\)/g, (whole, quote: string, fragment: string) => {
			const replacement = identifiers.get(fragment);
			return replacement ? `url(${quote}#${replacement}${quote})` : whole;
		});

	for (const element of elements) {
		const originalID = element.getAttribute('id');

		if (originalID && identifiers.has(originalID)) {
			element.setAttribute('id', identifiers.get(originalID) as string);
		}

		// oxlint-disable-next-line unicorn/no-useless-spread
		for (const attribute of [...element.attributes]) {
			if (attribute.name === 'id') {
				continue;
			}

			let value = replaceReferences(attribute.value);

			if (/(?:^|:)href$/i.test(attribute.name) && value.startsWith('#')) {
				const replacement = identifiers.get(value.slice(1));

				if (replacement) {
					value = `#${replacement}`;
				}
			}

			if (value !== attribute.value) {
				element.setAttribute(attribute.name, value);
			}
		}
	}
}

function renderPage(page: DrawioPage, maxGraph: MaxGraphModule, dark: boolean): RenderedPage {
	if (typeof document === 'undefined' || !document.body) {
		throw new Error('Draw.io rendering requires a browser document.');
	}

	const host = document.createElement('div');
	host.setAttribute('aria-hidden', 'true');
	host.style.cssText =
		'position:fixed;left:-100000px;top:0;width:2048px;height:2048px;overflow:hidden;pointer-events:none;opacity:0;';

	document.body.append(host);

	let graph: MaxGraphGraph | undefined;

	try {
		graph = new maxGraph.Graph(host);
		configureGraph(graph, dark);
		decodePageIntoGraph(page, graph, maxGraph);
		stampCellIDs(page, graph);

		const sourceSvg =
			[...host.querySelectorAll<SVGSVGElement>('svg')].find(svg => svg.parentElement === host) ??
			host.querySelector<SVGSVGElement>('svg');

		if (!sourceSvg) {
			throw new Error('MaxGraph did not produce SVG output.');
		}

		const bounds = pageBounds(page, graph);
		const svg = sourceSvg.cloneNode(true) as SVGSVGElement;

		svg.removeAttribute('style');
		svg.setAttribute('xmlns', SVG_NAMESPACE);
		svg.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
		svg.setAttribute('width', String(bounds.width));
		svg.setAttribute('height', String(bounds.height));
		svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
		svg.setAttribute('overflow', 'visible');

		sanitizeRenderedSvg(svg);

		return {
			page,
			svg,
			bounds,
		};
	} finally {
		try {
			graph?.destroy?.();
		} catch {
			// Cleanup must not hide the primary rendering result or error.
		}

		host.remove();
	}
}

function combinePages(rendered: readonly RenderedPage[]): string {
	if (rendered.length === 1) {
		return new XMLSerializer().serializeToString(rendered[0].svg);
	}

	const width = Math.max(...rendered.map(page => page.bounds.width)) + PAGE_GAP * 2;
	let height = PAGE_GAP;

	const outer = document.createElementNS(SVG_NAMESPACE, 'svg');

	outer.setAttribute('xmlns', SVG_NAMESPACE);
	outer.setAttribute('data-drawio-pages', String(rendered.length));
	outer.setAttribute('preserveAspectRatio', 'xMidYMid meet');

	for (const entry of rendered) {
		const { bounds, page, svg } = entry;

		namespacedSvgIDs(svg, `drawio-page-${page.index}-`);

		svg.setAttribute('x', String(PAGE_GAP + (width - PAGE_GAP * 2 - bounds.width) / 2));
		svg.setAttribute('y', String(height));
		svg.setAttribute('width', String(bounds.width));
		svg.setAttribute('height', String(bounds.height));
		svg.setAttribute('data-drawio-page-name', page.name);

		outer.append(svg);

		height += bounds.height + PAGE_GAP;
	}

	outer.setAttribute('viewBox', `0 0 ${width} ${height}`);
	outer.setAttribute('width', String(width));
	outer.setAttribute('height', String(height));

	return new XMLSerializer().serializeToString(outer);
}

function attributeSelectorValue(value: string): string {
	return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\a ').replaceAll('\r', '\\d ');
}

function resolveDrawioAnchor(target: SVGElement): Element | null {
	const selected = target.closest<SVGElement>('[data-cell-id]');

	if (!selected) {
		return null;
	}

	const id = selected.getAttribute('data-cell-id');
	const page = selected.getAttribute('data-drawio-page');
	const svg = selected.ownerSVGElement;

	if (!id || !page || !svg) {
		return selected;
	}

	try {
		return (
			svg.querySelector<SVGElement>(
				`[data-cell-primary="true"][data-cell-id="${attributeSelectorValue(id)}"][data-drawio-page="${attributeSelectorValue(page)}"]`
			) ?? selected
		);
	} catch {
		return selected;
	}
}

function pageForElement(document: DrawioDocument, element: SVGElement): DrawioPage | undefined {
	const rawIndex = element.getAttribute('data-drawio-page');
	const index = rawIndex === null ? Number.NaN : Number(rawIndex);

	if (Number.isSafeInteger(index) && index >= 0) {
		return document.pages[index];
	}

	return document.pages.length === 1 ? document.pages[0] : undefined;
}

function sanitizeDrawioForLlm(source: string): string {
	if (!source.trim()) {
		return '';
	}

	const drawio = readDrawioDocument(source);

	if (drawio.standaloneModel) {
		return new XMLSerializer().serializeToString(drawio.pages[0].model.documentElement);
	}

	const output = document.implementation.createDocument('', 'mxfile', null);
	const root = output.documentElement;

	for (const [name, value] of drawio.rootAttributes) {
		if (name.toLowerCase() !== 'compressed') {
			root.setAttribute(name, value);
		}
	}

	for (const page of drawio.pages) {
		const diagram = output.createElement('diagram');

		for (const [name, value] of page.attributes) {
			diagram.setAttribute(name, value);
		}

		if (!diagram.hasAttribute('id')) {
			diagram.setAttribute('id', page.id);
		}

		if (!diagram.hasAttribute('name')) {
			diagram.setAttribute('name', page.name);
		}

		diagram.append(output.importNode(page.model.documentElement, true));
		root.append(diagram);
	}

	return new XMLSerializer().serializeToString(output);
}

export const drawioAdapter: DiagramAdapter = {
	format: 'drawio',

	async renderSvg(source, theme) {
		const drawio = readDrawioDocument(source);
		const maxGraph = await loadMaxGraph();
		const rendered = drawio.pages.map(page => renderPage(page, maxGraph, theme === 'dark'));

		return combinePages(rendered);
	},

	resolveAnchor(target) {
		return resolveDrawioAnchor(target);
	},

	resolveClick(target, source) {
		const element = target.closest<SVGElement>('[data-cell-id]');
		const id = element?.getAttribute('data-cell-id');

		if (!element || !id) {
			return null;
		}

		const drawio = readDrawioDocument(source);
		const page = pageForElement(drawio, element);

		if (!page) {
			return null;
		}

		const range = cellRangeFor(page, source, id);
		const info = page.cells.get(id);
		const label = info?.label || element.getAttribute('data-cell-label') || elementLabel(element) || id;

		return {
			id,
			label,
			...(range
				? {
						lineRange: range.lineRange,
						charRange: range.charRange,
					}
				: {}),
			snippet: range?.snippet ?? info?.snippet ?? label,
		} satisfies SelectionContext;
	},

	sanitizeForLlm: sanitizeDrawioForLlm,
};
