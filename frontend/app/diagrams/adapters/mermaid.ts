import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import { prepareMermaid, renderMermaidQueued } from '@/appsdk/app/components/svg/mermaid_renderer';

import type { DiagramAdapter, SelectionContext } from '@/diagrams/spec';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

interface AstRange {
	lineRange: [number, number];
	charRange?: [number, number];
	snippet: string;
}

const AST_CACHE_LIMIT = 16;
const astRangeCache = new Map<string, Map<string, AstRange>>();

const MERMAID_FALLBACK_SELECTOR =
	'g.node, g.cluster, g.edge, g.edgeLabel, g.entity, g.actor, path.flowchart-link, g.classGroup, text.messageText';

const MERMAID_ANCHOR_SELECTOR = [
	'[data-ast]:not(svg):not(rect.background)',
	'g.legend',
	'path.pieCircle',
	'text.slice',
	MERMAID_FALLBACK_SELECTOR,
].join(', ');

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function offsetToLine(source: string, offset: number): number {
	const clamped = Math.max(0, Math.min(source.length, offset));
	let line = 1;

	for (let i = 0; i < clamped; i += 1) {
		if (source.charCodeAt(i) === 10) {
			line += 1;
		}
	}

	return line;
}

function linesSnippet(source: string, lineRange: [number, number]): string {
	const lines = source.split(/\r?\n/);
	const start = Math.max(1, Math.min(lines.length, lineRange[0]));
	const end = Math.max(start, Math.min(lines.length, lineRange[1]));

	return lines
		.slice(start - 1, end)
		.join('\n')
		.trim();
}

function rangeFromOffsets(source: string, start: number, end: number): AstRange {
	const first = offsetToLine(source, start);
	const last = Math.max(first, offsetToLine(source, Math.max(start, end - 1)));
	const lineRange: [number, number] = [first, last];
	const snippet = source.slice(start, end).trim() || linesSnippet(source, lineRange);

	return { lineRange, charRange: [start, end], snippet };
}

function extractOffsetPair(value: unknown): [number, number] | null {
	if (Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number') {
		return [value[0], value[1]];
	}

	if (isRecord(value) && typeof value.start === 'number' && typeof value.end === 'number') {
		return [value.start, value.end];
	}

	return null;
}

function extractAstRange(node: Record<string, unknown>, source: string): AstRange | null {
	const offsets = extractOffsetPair(node.range) ?? extractOffsetPair(node.span) ?? extractOffsetPair(node);

	if (offsets) {
		return rangeFromOffsets(source, offsets[0], offsets[1]);
	}

	if (isRecord(node.loc) && isRecord(node.loc.start) && isRecord(node.loc.end)) {
		const startLine = node.loc.start.line;
		const endLine = node.loc.end.line;

		if (typeof startLine === 'number' && typeof endLine === 'number') {
			const lineRange: [number, number] = [Math.max(1, startLine), Math.max(startLine, endLine)];

			return { lineRange, snippet: linesSnippet(source, lineRange) };
		}
	}

	return null;
}

function indexAst(
	root: unknown,
	source: string,
	out: Map<string, AstRange>,
	depth = 0,
	seen = new Set<unknown>()
): void {
	if (!root || typeof root !== 'object' || seen.has(root)) {
		return;
	}

	seen.add(root);

	if (Array.isArray(root)) {
		for (const item of root) {
			indexAst(item, source, out, depth + 1, seen);
		}
		return;
	}

	if (!isRecord(root)) {
		return;
	}

	// Skip depth 0 so clicking background never resolves to the whole-diagram AST root.
	if (depth > 0) {
		const range = extractAstRange(root, source);

		if (range) {
			if (typeof root.astId === 'string' && root.astId && !out.has(root.astId)) {
				out.set(root.astId, range);
			}
			if (typeof root.id === 'string' && root.id && !out.has(root.id)) {
				out.set(root.id, range);
			}
		}
	}

	for (const value of Object.values(root)) {
		if (value && typeof value === 'object') {
			indexAst(value, source, out, depth + 1, seen);
		}
	}
}

async function cacheAstRanges(source: string): Promise<void> {
	if (astRangeCache.has(source)) {
		return;
	}

	try {
		const prepared: unknown = await prepareMermaid(source);
		const map = new Map<string, AstRange>();

		if (isRecord(prepared) && isRecord(prepared.parse) && prepared.parse.ast) {
			indexAst(prepared.parse.ast, source, map);
		}

		if (astRangeCache.size >= AST_CACHE_LIMIT) {
			const oldest = astRangeCache.keys().next().value;
			if (oldest !== undefined) {
				astRangeCache.delete(oldest);
			}
		}

		astRangeCache.set(source, map);
	} catch {
		// Non-fatal: DOM fallbacks still resolve clicks if AST indexing fails.
	}
}

function lookupAstElement(
	element: SVGElement,
	map: Map<string, AstRange>
): { element: SVGElement; astId: string; range: AstRange } | null {
	if (element.tagName.toLowerCase() === 'svg' || element.matches('rect.background')) {
		return null;
	}

	// oxlint-disable-next-line unicorn/prefer-dom-node-dataset
	const astId = element.getAttribute('data-ast');

	if (!astId) {
		return null;
	}

	const range = map.get(astId) ?? map.get(astId.replace(/@\d+$/, ''));

	return range ? { element, astId, range } : null;
}

function findAstMatch(
	target: SVGElement,
	source: string
): { element: SVGElement; astId: string; range: AstRange } | null {
	const map = astRangeCache.get(source);

	if (!map || map.size === 0) {
		return null;
	}

	let current: SVGElement | null = target.closest<SVGElement>('[data-ast]');

	while (current) {
		const match = lookupAstElement(current, map);
		if (match) {
			return match;
		}

		current = current.parentElement?.closest<SVGElement>('[data-ast]') ?? null;
	}
	// Bridge detached sibling elements (e.g. Gantt/Sankey/Timeline labels) that carry data-id only.
	const dataElement = target.closest<SVGElement>('[data-id]:not(svg):not(rect.background)');
	const dataId = dataElement?.dataset.id;
	const svg = target.ownerSVGElement;

	if (dataId && svg) {
		const sibling = svg.querySelector<SVGElement>(`[data-ast][data-id="${CSS.escape(dataId)}"]`);
		if (sibling) {
			return lookupAstElement(sibling, map);
		}
	}

	return null;
}

function normalizeColor(element: Element | null): string {
	if (!element) {
		return '';
	}

	const inline = (element as SVGElement).style?.fill?.trim();
	const attr = element.getAttribute('fill')?.trim();
	const computed = element.ownerDocument?.defaultView?.getComputedStyle(element).fill?.trim();

	return (inline || attr || computed || '').toLowerCase().replaceAll(/\s+/g, '');
}

function escapeRegExp(value: string): string {
	return value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanPieLegendLabel(text: string): string {
	// Mermaid's `pie showData` appends " [value]" to legend entries.
	return text.replace(/\s*\[[^\]]+\]\s*$/, '').trim();
}

function resolvePieTarget(target: SVGElement): { label: string; legend: SVGElement | null } | null {
	const svg = target.ownerSVGElement;

	if (!svg) {
		return null;
	}

	const legend = target.closest<SVGElement>('g.legend');

	if (legend) {
		const label = cleanPieLegendLabel(legend.querySelector('text')?.textContent?.trim() ?? '');
		return label ? { label, legend } : null;
	}

	const slices = [...svg.querySelectorAll<SVGElement>('path.pieCircle')];
	const percents = [...svg.querySelectorAll<SVGElement>('text.slice')];

	let sliceEl = target.closest<SVGElement>('path.pieCircle');

	if (!sliceEl) {
		const percentEl = target.closest<SVGElement>('text.slice');
		if (!percentEl) {
			return null;
		}
		sliceEl = slices[percents.indexOf(percentEl)] ?? null;
	}

	if (!sliceEl) {
		return null;
	}

	const legends = [...svg.querySelectorAll<SVGElement>('g.legend')];
	const sliceColor = normalizeColor(sliceEl);
	const colorMatches = sliceColor
		? legends.filter(entry => normalizeColor(entry.querySelector('rect')) === sliceColor)
		: [];
	const matchedLegend =
		colorMatches.length === 1 ? colorMatches[0] : (legends[slices.indexOf(sliceEl)] ?? colorMatches[0]);
	const label = cleanPieLegendLabel(matchedLegend?.querySelector('text')?.textContent?.trim() ?? '');

	return label ? { label, legend: matchedLegend ?? null } : null;
}

function findPieLineRange(source: string, label: string): [number, number] | undefined {
	const lines = source.split(/\r?\n/);
	const exact = new RegExp(`^\\s*["']${escapeRegExp(label)}["']\\s*:`);

	for (let i = 0; i < lines.length; i += 1) {
		if (!/^\s*%%/.test(lines[i]) && exact.test(lines[i])) {
			return [i + 1, i + 1];
		}
	}

	const lower = label.toLowerCase();

	for (let i = 0; i < lines.length; i += 1) {
		if (!/^\s*%%/.test(lines[i]) && lines[i].includes(':') && lines[i].toLowerCase().includes(lower)) {
			return [i + 1, i + 1];
		}
	}

	return undefined;
}

function mermaidIdentity(value: string): string {
	const flowchart = /^flowchart-(.+)-\d+$/.exec(value);

	if (flowchart) {
		return flowchart[1];
	}

	return value;
}

function edgeLabelFromID(id: string): string | null {
	const endpoints = /^L[_-](.+?)[_-](.+?)[_-]\d+$/.exec(id);

	return endpoints ? `${endpoints[1]} to ${endpoints[2]}` : null;
}

export const mermaidAdapter: DiagramAdapter = {
	format: 'mermaid',

	async renderSvg(source, theme) {
		if (/%%\s*\{[\s\S]*?\}\s*%%/.test(source) || /^\s*---\s*$/m.test(source)) {
			throw new Error('Embedded Mermaid configuration is not supported in Diagrammer.');
		}

		if (/^\s*click\s+/im.test(source) || /\b(?:img|image)\s*:\s*["']?(?:https?:|data:|\/\/)/i.test(source)) {
			throw new Error('External Mermaid resources and click actions are not supported.');
		}

		const rendered = await renderMermaidQueued(`diagram-${getUUIDv7()}`, source, {
			startOnLoad: false,
			securityLevel: 'strict',
			suppressErrorRendering: true,
			theme: theme === 'dark' ? 'dark' : 'default',
			flowchart: {
				useMaxWidth: false,
			},
			themeVariables: {
				background: 'transparent',
			},
		});

		await cacheAstRanges(source);

		return rendered.svg;
	},

	resolveAnchor(target) {
		return target.closest(MERMAID_ANCHOR_SELECTOR);
	},

	resolveClick(target, source) {
		const astMatch = findAstMatch(target, source);

		// Pie charts: slices and % labels carry data-id only; data-ast lives on g.legend in v13.
		if (target.closest('g.legend, path.pieCircle, text.slice')) {
			const pie = resolvePieTarget(target);

			if (pie) {
				const pieAstMatch = astMatch ?? (pie.legend ? findAstMatch(pie.legend, source) : null);

				if (pieAstMatch) {
					return {
						id: pieAstMatch.astId,
						label: pie.label,
						lineRange: pieAstMatch.range.lineRange,
						...(pieAstMatch.range.charRange ? { charRange: pieAstMatch.range.charRange } : {}),
						snippet: pieAstMatch.range.snippet,
					};
				}

				const lineRange = findPieLineRange(source, pie.label);

				if (lineRange) {
					return {
						id: pie.label,
						label: pie.label,
						lineRange,
						snippet: linesSnippet(source, lineRange),
					};
				}

				return selectionForSource(source, pie.label, pie.label, identifierPatterns(pie.label, pie.label));
			}
		}

		if (astMatch) {
			const rawID =
				astMatch.element.dataset.id ??
				astMatch.element.getAttribute('id') ??
				astMatch.element.querySelector('title')?.textContent ??
				'';
			const id = mermaidIdentity(rawID) || astMatch.astId;
			const label =
				elementLabel(astMatch.element) || edgeLabelFromID(id) || mermaidIdentity(rawID) || astMatch.range.snippet;

			return {
				id: id || label,
				label,
				lineRange: astMatch.range.lineRange,
				...(astMatch.range.charRange ? { charRange: astMatch.range.charRange } : {}),
				snippet: astMatch.range.snippet,
			} satisfies SelectionContext;
		}

		const element = target.closest<SVGElement>(MERMAID_FALLBACK_SELECTOR);

		if (!element) {
			return null;
		}

		const rawID = element.dataset.id ?? element.getAttribute('id') ?? element.querySelector('title')?.textContent ?? '';

		const label = elementLabel(element);
		const id = mermaidIdentity(rawID) || label;

		if (!id) {
			return null;
		}

		if (element.matches('path.flowchart-link')) {
			const endpoints = /^L[_-](.+?)[_-](.+?)[_-]\d+$/.exec(id);

			if (endpoints) {
				const [, from, to] = endpoints;

				const matches = source
					.split('\n')
					.flatMap((line, index) =>
						line.includes(from) && line.includes(to) && /(?:-->|---|==>|-.->)/.test(line) ? [index] : []
					);

				if (matches.length === 1) {
					const index = matches[0];

					return {
						id,
						label: `${from} to ${to}`,
						lineRange: [index + 1, index + 1],
						snippet: source.split('\n')[index].trim(),
					};
				}
			}
		}

		return selectionForSource(source, id, label, identifierPatterns(id, label));
	},

	sanitizeForLlm(source) {
		return source;
	},
};
