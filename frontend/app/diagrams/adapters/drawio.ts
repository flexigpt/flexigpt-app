import { Inflate } from 'fflate';

import type { DiagramAdapter, SelectionContext } from '@/diagrams/spec';
import { elementLabel, selectionForXMLID } from '@/diagrams/lib/selection';
import { MAX_DIAGRAM_SOURCE_BYTES } from '@/diagrams/spec';

interface Point {
	x: number;
	y: number;
}

interface Shape {
	id: string;
	parentID: string;
	label: string;
	x: number;
	y: number;
	width: number;
	height: number;
	depth: number;
	style: Map<string, string>;
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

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

function decodeCompressedDiagram(source: string): string {
	const binary = atob(source.replaceAll(/\s/g, ''));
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

	const decoded = decodeURIComponent(new TextDecoder('utf-8', { fatal: true }).decode(inflated));

	if (new TextEncoder().encode(decoded).length > MAX_DIAGRAM_SOURCE_BYTES) {
		throw new Error('The decoded Draw.io document is too large.');
	}

	return decoded;
}

function readModel(source: string): Element {
	const parsed = parseXml(source);

	if (parsed.documentElement.localName === 'mxGraphModel') {
		return parsed.documentElement;
	}

	if (parsed.documentElement.localName !== 'mxfile') {
		throw new Error('Expected an mxfile or mxGraphModel document.');
	}

	const pages = parsed.querySelectorAll('diagram');

	if (pages.length !== 1) {
		throw new Error('This renderer requires a single Draw.io diagram page.');
	}

	const nested = pages[0].querySelector('mxGraphModel');

	if (nested) {
		return nested;
	}

	const text = pages[0].textContent?.trim();

	if (!text) {
		throw new Error('The Draw.io page contains no graph model.');
	}

	const decoded = text.startsWith('<') ? text : decodeCompressedDiagram(text);

	const model = parseXml(decoded).documentElement;

	if (model.localName !== 'mxGraphModel') {
		throw new Error('The Draw.io page contains an invalid graph model.');
	}

	return model;
}

function numericAttribute(element: Element, name: string, fallback = 0): number {
	const raw = element.getAttribute(name);

	if (raw === null) {
		return fallback;
	}

	const value = Number(raw);

	if (!Number.isFinite(value) || Math.abs(value) > 100_000) {
		throw new Error(`Invalid Draw.io geometry attribute: ${name}.`);
	}

	return value;
}

function cellStyle(value: string): Map<string, string> {
	const styles = new Map<string, string>();

	for (const entry of value.split(';')) {
		if (!entry) {
			continue;
		}

		const equal = entry.indexOf('=');

		if (equal < 0) {
			styles.set(entry, '1');
		} else {
			styles.set(entry.slice(0, equal), entry.slice(equal + 1));
		}
	}

	return styles;
}

function plainLabel(value: string): string {
	return value
		.replaceAll(/<br\s*\/?>/gi, '\n')
		.replaceAll(/<[^>]*>/g, '')
		.replaceAll('&nbsp;', ' ')
		.trim()
		.slice(0, 2000);
}

function color(value: string | undefined, fallback: string): string {
	return value && /^(?:#[a-f0-9]{3,8}|none|transparent)$/i.test(value) ? value : fallback;
}

function center(shape: Shape): Point {
	return {
		x: shape.x + shape.width / 2,
		y: shape.y + shape.height / 2,
	};
}

function boundary(shape: Shape, toward: Point): Point {
	const origin = center(shape);
	const dx = toward.x - origin.x;
	const dy = toward.y - origin.y;

	if (!dx && !dy) {
		return origin;
	}

	const scale = Math.min(
		shape.width / 2 / (Math.abs(dx) || Number.EPSILON),
		shape.height / 2 / (Math.abs(dy) || Number.EPSILON)
	);

	return {
		x: origin.x + dx * scale,
		y: origin.y + dy * scale,
	};
}

function cellWrapper(cell: Element): Element | null {
	const parent = cell.parentElement;
	if (!parent) {
		return null;
	}

	const name = parent.localName;
	return name === 'UserObject' || name === 'object' ? parent : null;
}

function cellIdentity(cell: Element): string | null {
	return cell.getAttribute('id') ?? cellWrapper(cell)?.getAttribute('id') ?? null;
}

function cellRawValue(cell: Element): string {
	const wrapper = cellWrapper(cell);
	return wrapper?.getAttribute('label') ?? cell.getAttribute('value') ?? '';
}

function findXmlCellRange(source: string, id: string): { lineRange: [number, number]; snippet: string } | null {
	const escaped = id.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const openPattern = new RegExp(`<(mxCell|UserObject|object)\\b[^>]*\\bid\\s*=\\s*["']${escaped}["'][^>]*>`, 'g');
	const matches = [...source.matchAll(openPattern)];

	if (matches.length !== 1) {
		return null;
	}

	const match = matches[0];
	const startIndex = match.index;
	const tagName = match[1];
	const openTag = match[0];
	let endIndex = startIndex + openTag.length;

	if (!openTag.endsWith('/>')) {
		const closeTag = `</${tagName}>`;
		const closeIndex = source.indexOf(closeTag, endIndex);
		if (closeIndex >= 0) {
			endIndex = closeIndex + closeTag.length;
		}
	}

	const lineAt = (offset: number): number => {
		let line = 1;
		for (let i = 0; i < offset; i += 1) {
			if (source.charCodeAt(i) === 10) {
				line += 1;
			}
		}
		return line;
	};

	const startLine = lineAt(startIndex);
	const endLine = lineAt(Math.max(startIndex, endIndex - 1));

	return {
		lineRange: [startLine, Math.max(startLine, endLine)],
		snippet: source.slice(startIndex, endIndex).trim().slice(0, 2000),
	};
}

function serializedCellSnippet(source: string, id: string): string | undefined {
	try {
		const model = readModel(source);
		for (const cell of model.querySelectorAll('mxCell')) {
			if (cellIdentity(cell) === id) {
				const node = cellWrapper(cell) ?? cell;
				return new XMLSerializer().serializeToString(node).slice(0, 2000);
			}
		}
	} catch {
		// Best-effort fallback for compressed mxfile sources.
	}

	return undefined;
}

function resolveAbsolutePositions(shapes: Map<string, Shape>): void {
	const resolved = new Set<string>();

	const resolve = (shape: Shape, visiting: Set<string>): { dx: number; dy: number; depth: number } => {
		if (resolved.has(shape.id)) {
			return { dx: shape.x, dy: shape.y, depth: shape.depth };
		}

		if (visiting.has(shape.id)) {
			return { dx: shape.x, dy: shape.y, depth: 0 };
		}

		const parent = shapes.get(shape.parentID);
		if (parent) {
			visiting.add(shape.id);
			const parentPos = resolve(parent, visiting);
			shape.x += parentPos.dx;
			shape.y += parentPos.dy;
			shape.depth = parentPos.depth + 1;
		}

		resolved.add(shape.id);
		return { dx: shape.x, dy: shape.y, depth: shape.depth };
	};

	for (const shape of shapes.values()) {
		resolve(shape, new Set());
	}
}

function renderModel(model: Element, dark: boolean): string {
	const cells = [...model.querySelectorAll('mxCell')];

	if (cells.length === 0 || cells.length > 5000) {
		throw new Error('The Draw.io cell list is empty or too large.');
	}

	const shapes = new Map<string, Shape>();
	const edges: Element[] = [];

	for (const cell of cells) {
		const id = cellIdentity(cell);

		if (!id) {
			throw new Error('Every Draw.io cell requires an ID.');
		}

		if (cell.getAttribute('edge') === '1') {
			edges.push(cell);
			continue;
		}

		if (cell.getAttribute('vertex') !== '1') {
			continue;
		}
		// Skip edge-attached label cells (connectable="0") so they don't throw on relative geometry.
		if (cell.getAttribute('connectable') === '0') {
			continue;
		}
		const geometry = cell.querySelector('mxGeometry');

		if (!geometry) {
			throw new Error(`Draw.io cell "${id}" has no geometry.`);
		}

		const style = cellStyle(cell.getAttribute('style') ?? '');

		if (style.has('image') || style.get('shape') === 'image') {
			throw new Error('Draw.io image cells are not supported.');
		}

		const width = numericAttribute(geometry, 'width', 120);
		const height = numericAttribute(geometry, 'height', 50);

		if (width <= 0 || height <= 0 || shapes.has(id)) {
			throw new Error(`Invalid Draw.io vertex "${id}".`);
		}

		shapes.set(id, {
			id,
			parentID: cell.getAttribute('parent') ?? '',
			label: plainLabel(cellRawValue(cell)),
			x: numericAttribute(geometry, 'x'),
			y: numericAttribute(geometry, 'y'),
			width,
			height,
			depth: 0,
			style,
		});
	}

	if (shapes.size === 0) {
		throw new Error('The Draw.io document has no supported vertices.');
	}

	resolveAbsolutePositions(shapes);

	const elements = [...shapes.values()].toSorted((left, right) => left.depth - right.depth);

	const minX = Math.min(...elements.map(item => item.x)) - 32;
	const minY = Math.min(...elements.map(item => item.y)) - 32;
	const maxX = Math.max(...elements.map(item => item.x + item.width)) + 32;
	const maxY = Math.max(...elements.map(item => item.y + item.height)) + 32;

	const foreground = dark ? '#e5e7eb' : '#252a34';
	const fill = dark ? '#343943' : '#f2f5fa';

	const svg = document.createElementNS(SVG_NAMESPACE, 'svg');

	svg.setAttribute('viewBox', `${minX} ${minY} ${maxX - minX} ${maxY - minY}`);

	const defs = document.createElementNS(SVG_NAMESPACE, 'defs');
	const marker = document.createElementNS(SVG_NAMESPACE, 'marker');

	marker.setAttribute('id', 'arrow');
	marker.setAttribute('viewBox', '0 0 10 10');
	marker.setAttribute('refX', '9');
	marker.setAttribute('refY', '5');
	marker.setAttribute('markerWidth', '6');
	marker.setAttribute('markerHeight', '6');
	marker.setAttribute('orient', 'auto-start-reverse');

	const arrow = document.createElementNS(SVG_NAMESPACE, 'path');

	arrow.setAttribute('d', 'M 0 0 L 10 5 L 0 10 Z');
	arrow.setAttribute('fill', foreground);

	marker.append(arrow);
	defs.append(marker);
	svg.append(defs);

	function addLabel(parent: Element, label: string, x: number, y: number) {
		if (!label) {
			return;
		}

		const lines = label.split('\n');

		for (const [index, line] of lines.entries()) {
			const text = document.createElementNS(SVG_NAMESPACE, 'text');

			text.setAttribute('x', String(x));
			text.setAttribute('y', String(y + (index - (lines.length - 1) / 2) * 16));
			text.setAttribute('text-anchor', 'middle');
			text.setAttribute('dominant-baseline', 'middle');
			text.setAttribute('font-family', 'Arial, sans-serif');
			text.setAttribute('font-size', '13');
			text.setAttribute('fill', foreground);
			text.textContent = line;

			parent.append(text);
		}
	}

	for (const edge of edges) {
		const from = shapes.get(edge.getAttribute('source') ?? '');
		const to = shapes.get(edge.getAttribute('target') ?? '');

		if (!from || !to) {
			throw new Error('Draw.io edges must reference supported source and target vertices.');
		}

		const waypoints = [...edge.querySelectorAll('mxGeometry > Array[as="points"] > mxPoint')].map(point => ({
			x: numericAttribute(point, 'x'),
			y: numericAttribute(point, 'y'),
		}));

		const start = boundary(from, waypoints[0] ?? center(to));
		const end = boundary(to, waypoints.at(-1) ?? center(from));
		const points = [start, ...waypoints, end];
		const group = document.createElementNS(SVG_NAMESPACE, 'g');
		const path = document.createElementNS(SVG_NAMESPACE, 'path');

		group.dataset.cellId = cellIdentity(edge) ?? '';

		const style = cellStyle(edge.getAttribute('style') ?? '');

		path.setAttribute('d', points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' '));
		path.setAttribute('stroke', color(style.get('strokeColor'), foreground));
		path.setAttribute('stroke-width', '1.5');
		path.setAttribute('fill', 'none');

		if (style.get('endArrow') !== 'none') {
			path.setAttribute('marker-end', 'url(#arrow)');
		}

		if (style.get('dashed') === '1') {
			path.setAttribute('stroke-dasharray', '5 4');
		}

		group.append(path);

		const midIndex = Math.floor(points.length / 2);
		const labelX = (points[midIndex - 1].x + points[midIndex].x) / 2;
		const labelY = (points[midIndex - 1].y + points[midIndex].y) / 2 - 10;

		addLabel(group, plainLabel(cellRawValue(edge)), labelX, labelY);

		svg.append(group);
	}

	for (const shape of elements) {
		const group = document.createElementNS(SVG_NAMESPACE, 'g');

		group.dataset.cellId = shape.id;

		const middle = center(shape);
		const type = shape.style.get('shape');

		let geometry: SVGElement;

		if (shape.style.has('ellipse') || type === 'ellipse') {
			geometry = document.createElementNS(SVG_NAMESPACE, 'ellipse');

			geometry.setAttribute('cx', String(middle.x));
			geometry.setAttribute('cy', String(middle.y));
			geometry.setAttribute('rx', String(shape.width / 2));
			geometry.setAttribute('ry', String(shape.height / 2));
		} else if (shape.style.has('rhombus') || type === 'rhombus') {
			geometry = document.createElementNS(SVG_NAMESPACE, 'polygon');

			geometry.setAttribute(
				'points',
				[
					`${middle.x},${shape.y}`,
					`${shape.x + shape.width},${middle.y}`,
					`${middle.x},${shape.y + shape.height}`,
					`${shape.x},${middle.y}`,
				].join(' ')
			);
		} else {
			geometry = document.createElementNS(SVG_NAMESPACE, 'rect');

			geometry.setAttribute('x', String(shape.x));
			geometry.setAttribute('y', String(shape.y));
			geometry.setAttribute('width', String(shape.width));
			geometry.setAttribute('height', String(shape.height));

			if (shape.style.get('rounded') === '1') {
				geometry.setAttribute('rx', '10');
			}
		}

		geometry.setAttribute('fill', color(shape.style.get('fillColor'), shape.style.has('text') ? 'none' : fill));

		geometry.setAttribute(
			'stroke',
			color(shape.style.get('strokeColor'), shape.style.has('text') ? 'none' : foreground)
		);

		geometry.setAttribute('stroke-width', '1.5');

		group.append(geometry);

		addLabel(group, shape.label, middle.x, middle.y);

		svg.append(group);
	}

	return new XMLSerializer().serializeToString(svg);
}

export const drawioAdapter: DiagramAdapter = {
	format: 'drawio',

	async renderSvg(source, theme) {
		return renderModel(readModel(source), theme === 'dark');
	},

	resolveAnchor(target) {
		return target.closest('[data-cell-id]');
	},

	resolveClick(target, source) {
		const element = target.closest<SVGElement>('[data-cell-id]');
		const id = element?.dataset.cellId;

		if (!element || !id) {
			return null;
		}

		const label = elementLabel(element) || id;
		const xmlMatch = findXmlCellRange(source, id);

		if (xmlMatch) {
			return {
				id,
				label,
				lineRange: xmlMatch.lineRange,
				snippet: xmlMatch.snippet,
			} satisfies SelectionContext;
		}
		const fallback = selectionForXMLID(source, id, label);
		return {
			...fallback,
			snippet: fallback.lineRange ? fallback.snippet : (serializedCellSnippet(source, id) ?? fallback.snippet),
		};
	},

	sanitizeForLlm(source) {
		if (!source.trim()) {
			return '';
		}

		const model = readModel(source);

		return new XMLSerializer().serializeToString(model);
	},
};
