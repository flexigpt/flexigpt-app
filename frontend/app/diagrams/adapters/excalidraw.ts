import { isRecord } from '@/appsdk/app/lib/obj_utils';

import type { DiagramAdapter, SelectionContext } from '@/diagrams/spec';
import { elementLabel, selectionForJSONID } from '@/diagrams/lib/selection';

const OMITTED_FIELDS = new Set([
	'seed',
	'version',
	'versionNonce',
	'updated',
	'lastCommittedPoint',
	'customData',
	'index',
	'link',
]);

const EXPORT_PADDING = 16;
interface ExcalidrawDocument {
	type: 'excalidraw';
	version: number;
	elements: Record<string, unknown>[];
}

function readDocument(source: string): ExcalidrawDocument {
	const parsed: unknown = JSON.parse(source);

	if (!isRecord(parsed) || parsed.type !== 'excalidraw' || !Array.isArray(parsed.elements)) {
		throw new Error('An Excalidraw document requires type and elements.');
	}

	const elements = parsed.elements.filter(isRecord);

	if (elements.length !== parsed.elements.length || elements.length > 5000) {
		throw new Error('The Excalidraw element list is invalid or too large.');
	}

	const visible = elements.filter(element => element.isDeleted !== true);

	const ids = new Set<string>();

	for (const item of visible) {
		if (typeof item.id !== 'string' || !item.id || ids.has(item.id)) {
			throw new Error('Excalidraw elements require unique string IDs.');
		}

		ids.add(item.id);

		if (
			typeof item.type !== 'string' ||
			!['x', 'y', 'width', 'height'].every(name => typeof item[name] === 'number' && Number.isFinite(item[name]))
		) {
			throw new Error(`Excalidraw element "${item.id}" has invalid geometry.`);
		}

		if (['image', 'embeddable', 'iframe'].includes(item.type)) {
			throw new Error('External and embedded media elements are not supported by the offline diagram exporter.');
		}
	}

	if (visible.length === 0) {
		throw new Error('The Excalidraw document has no visible elements.');
	}

	return {
		type: 'excalidraw',
		version: 2,
		elements: visible,
	};
}

function semanticElement(element: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(element).filter(([key]) => !OMITTED_FIELDS.has(key)));
}

function expectedSvgElementIDs(elements: readonly Record<string, unknown>[]): string[] | null {
	const boundTextByContainer = new Map<string, string>();

	for (const element of elements) {
		if (element.type === 'frame' || element.type === 'magicframe') {
			return null;
		}

		if (element.type === 'text' && typeof element.containerId === 'string' && typeof element.id === 'string') {
			boundTextByContainer.set(element.containerId, element.id);
		}
	}

	const ids: string[] = [];

	for (const element of elements) {
		if (typeof element.id !== 'string' || element.isDeleted === true) {
			continue;
		}

		if (element.type === 'text' && typeof element.containerId === 'string') {
			continue;
		}

		ids.push(element.id);

		const boundTextID = boundTextByContainer.get(element.id);
		if (boundTextID) {
			ids.push(boundTextID);
		}
	}

	return ids;
}

function stampSvgElementIDs(svg: SVGSVGElement, elements: readonly Record<string, unknown>[]): void {
	const expected = expectedSvgElementIDs(elements);
	if (!expected) {
		return;
	}

	const groups = [...svg.children].filter((child): child is SVGGElement => child.tagName.toLowerCase() === 'g');

	if (groups.length !== expected.length) {
		return;
	}

	for (const [index, group] of groups.entries()) {
		group.dataset.elementId = expected[index];
	}
}

function elementBounds(element: Record<string, unknown>): { minX: number; minY: number; maxX: number; maxY: number } {
	const x = typeof element.x === 'number' ? element.x : 0;
	const y = typeof element.y === 'number' ? element.y : 0;
	const width = typeof element.width === 'number' ? element.width : 0;
	const height = typeof element.height === 'number' ? element.height : 0;

	if (Array.isArray(element.points) && element.points.length > 0) {
		let minX = Number.POSITIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;

		for (const point of element.points) {
			if (Array.isArray(point) && typeof point[0] === 'number' && typeof point[1] === 'number') {
				minX = Math.min(minX, x + point[0]);
				minY = Math.min(minY, y + point[1]);
				maxX = Math.max(maxX, x + point[0]);
				maxY = Math.max(maxY, y + point[1]);
			}
		}

		if (Number.isFinite(minX)) {
			return { minX, minY, maxX, maxY };
		}
	}

	return {
		minX: Math.min(x, x + width),
		minY: Math.min(y, y + height),
		maxX: Math.max(x, x + width),
		maxY: Math.max(y, y + height),
	};
}

function findElementByGeometry(
	target: SVGElement,
	elements: readonly Record<string, unknown>[]
): Record<string, unknown> | null {
	const svg = target.ownerSVGElement;
	const graphics = (target.closest('g') ?? target) as Partial<SVGGraphicsElement>;

	if (!svg || typeof graphics.getBBox !== 'function' || typeof graphics.getScreenCTM !== 'function') {
		return null;
	}

	const svgCTM = svg.getScreenCTM();
	const elCTM = graphics.getScreenCTM();

	if (!svgCTM || !elCTM) {
		return null;
	}

	const box = graphics.getBBox();
	const matrix = svgCTM.inverse().multiply(elCTM);
	const center = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(matrix);

	let sceneMinX = Number.POSITIVE_INFINITY;
	let sceneMinY = Number.POSITIVE_INFINITY;
	const boxes = elements.map(element => {
		const bounds = elementBounds(element);
		sceneMinX = Math.min(sceneMinX, bounds.minX);
		sceneMinY = Math.min(sceneMinY, bounds.minY);
		return { element, bounds };
	});

	if (!Number.isFinite(sceneMinX)) {
		return null;
	}

	const sx = center.x + sceneMinX - EXPORT_PADDING;
	const sy = center.y + sceneMinY - EXPORT_PADDING;
	const pad = 6;

	let best: { element: Record<string, unknown>; area: number } | null = null;

	for (let i = boxes.length - 1; i >= 0; i -= 1) {
		const { element, bounds } = boxes[i];
		if (sx >= bounds.minX - pad && sx <= bounds.maxX + pad && sy >= bounds.minY - pad && sy <= bounds.maxY + pad) {
			const area = Math.max(1, (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY));
			if (!best || area < best.area) {
				best = { element, area };
			}
		}
	}

	return best?.element ?? null;
}

function findElementJsonRange(
	source: string,
	id: string
): { lineRange: [number, number]; charRange: [number, number] } | undefined {
	const idNeedle = JSON.stringify(id);
	const idPattern = new RegExp(`^"id"\\s*:\\s*${idNeedle.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s,}])`);

	let inString = false;
	let escaped = false;
	let line = 1;
	let braceDepth = 0;
	let currentObjectStartLine: number | undefined;
	let currentObjectStartOffset: number | undefined;
	let matchedCurrentObject = false;
	const matches: { lineRange: [number, number]; charRange: [number, number] }[] = [];

	for (let i = 0; i < source.length; i += 1) {
		const ch = source[i];

		if (ch === '\n') {
			line += 1;
		}

		if (inString) {
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}

		if (ch === '"') {
			// Top-level elements inside `{ "elements": [ { ... } ] }` sit at braceDepth === 2.
			if (braceDepth === 2 && !matchedCurrentObject && source.startsWith('"id"', i)) {
				// oxlint-disable-next-line unicorn/no-lonely-if
				if (idPattern.test(source.slice(i, i + idNeedle.length + 24))) {
					matchedCurrentObject = true;
				}
			}
			inString = true;
			continue;
		}

		if (ch === '{') {
			braceDepth += 1;
			if (braceDepth === 2) {
				currentObjectStartLine = line;
				currentObjectStartOffset = i;
				matchedCurrentObject = false;
			}
		} else if (ch === '}') {
			if (
				braceDepth === 2 &&
				matchedCurrentObject &&
				currentObjectStartLine !== undefined &&
				currentObjectStartOffset !== undefined
			) {
				matches.push({
					lineRange: [currentObjectStartLine, line],
					charRange: [currentObjectStartOffset, i + 1],
				});
				currentObjectStartLine = undefined;
				currentObjectStartOffset = undefined;
				matchedCurrentObject = false;
			}
			braceDepth = Math.max(0, braceDepth - 1);
		}
	}

	return matches.length === 1 ? matches[0] : undefined;
}

function displayLabelForElement(entry: Record<string, unknown>, elements: readonly Record<string, unknown>[]): string {
	if (typeof entry.text === 'string' && entry.text.trim()) {
		return entry.text.trim().slice(0, 200);
	}

	const boundText = elements.find(
		item => item.type === 'text' && item.containerId === entry.id && typeof item.text === 'string' && item.text.trim()
	);

	if (boundText && typeof boundText.text === 'string') {
		return boundText.text.trim().slice(0, 200);
	}

	// oxlint-disable-next-line typescript/no-base-to-string
	return String(entry.type ?? entry.id ?? 'element');
}

function selectionForExcalidrawElement(
	source: string,
	entry: Record<string, unknown>,
	elements: readonly Record<string, unknown>[]
): SelectionContext | null {
	if (typeof entry.id !== 'string') {
		return null;
	}

	const label = displayLabelForElement(entry, elements);
	const jsonRange = findElementJsonRange(source, entry.id);
	const fallback = jsonRange ? undefined : selectionForJSONID(source, entry.id, label);
	const lineRange = jsonRange?.lineRange ?? fallback?.lineRange;
	const charRange = jsonRange?.charRange ?? fallback?.charRange;

	return {
		id: entry.id,
		label,
		...(lineRange ? { lineRange } : {}),
		...(charRange ? { charRange } : {}),
		snippet: JSON.stringify(semanticElement(entry)).slice(0, 2000),
	};
}

function sanitizeExcalidrawForLlm(source: string): string {
	if (!source.trim()) {
		return '';
	}

	const document = readDocument(source);

	return JSON.stringify(
		{
			type: document.type,
			elements: document.elements.map(semanticElement),
		},
		null,
		2
	);
}

export const excalidrawAdapter: DiagramAdapter = {
	format: 'excalidraw',

	async renderSvg(source, theme) {
		const document = readDocument(source);

		const { exportToSvg, restore } = await import('@excalidraw/excalidraw');

		const data = {
			type: document.type,
			version: document.version,
			elements: document.elements.map(element => ({
				...element,
				link: null,
			})),
			appState: {},
			files: {},
		};

		const restored = restore(data as unknown as Parameters<typeof restore>[0], null, null);

		if (restored.elements.length === 0) {
			throw new Error('Excalidraw could not restore any valid elements.');
		}

		const options = {
			elements: restored.elements,
			appState: {
				...restored.appState,
				exportBackground: false,
				exportWithDarkMode: theme === 'dark',
				exportEmbedScene: false,
			},
			files: null,
			exportPadding: EXPORT_PADDING,
			skipInliningFonts: true,
		};

		const svg = await exportToSvg(options);
		stampSvgElementIDs(svg, restored.elements as unknown as readonly Record<string, unknown>[]);

		return new XMLSerializer().serializeToString(svg);
	},

	resolveAnchor(target) {
		return target.closest('[data-element-id], [data-id]') ?? target.closest('g');
	},

	resolveClick(target, source) {
		const element = target.closest<SVGElement>('[data-id], [data-element-id]');

		const id = element?.dataset.id ?? element?.dataset.elementId;

		const document = readDocument(source);

		if (id) {
			const entry = document.elements.find(item => item.id === id);

			return entry ? selectionForExcalidrawElement(source, entry, document.elements) : null;
		}

		const textGroup = target.closest('g');
		const label = target.closest('text')?.textContent?.trim() || (textGroup ? elementLabel(textGroup) : '');
		if (label) {
			const matches = document.elements.filter(item => typeof item.text === 'string' && item.text.trim() === label);
			if (matches.length === 1) {
				return selectionForExcalidrawElement(source, matches[0], document.elements);
			}
		}

		const hit = findElementByGeometry(target, document.elements);
		return hit ? selectionForExcalidrawElement(source, hit, document.elements) : null;
	},

	sanitizeForLlm: sanitizeExcalidrawForLlm,
};
