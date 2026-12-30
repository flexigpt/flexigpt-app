import { isRecord } from '@/appsdk/app/lib/obj_utils';

import type { DiagramAdapter } from '@/diagrams/spec';
import { selectionForJSONID } from '@/diagrams/lib/selection';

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
			exportPadding: 16,
			skipInliningFonts: true,
		};

		const svg = await exportToSvg(options);

		return new XMLSerializer().serializeToString(svg);
	},

	resolveClick(target, source) {
		const element = target.closest<SVGElement>('[data-id], [data-element-id]');

		const id = element?.dataset.id ?? element?.dataset.elementId;

		const document = readDocument(source);

		if (id) {
			const entry = document.elements.find(item => item.id === id);

			if (!entry) {
				return null;
			}

			const label = typeof entry.text === 'string' ? entry.text : String(entry.type);

			return {
				...selectionForJSONID(source, id, label),
				snippet: JSON.stringify(semanticElement(entry)).slice(0, 2000),
			};
		}

		const label = target.closest('text')?.textContent?.trim();

		if (!label) {
			return null;
		}

		const matches = document.elements.filter(item => item.text === label);

		if (matches.length !== 1 || typeof matches[0].id !== 'string') {
			return null;
		}

		return {
			...selectionForJSONID(source, matches[0].id, label),
			snippet: JSON.stringify(semanticElement(matches[0])).slice(0, 2000),
		};
	},

	sanitizeForLlm: sanitizeExcalidrawForLlm,
};
