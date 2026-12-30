import type { SvgAsset, SvgTheme } from '@/appsdk/app/components/svg/svg_asset';
import { prepareSvgAsset } from '@/appsdk/app/components/svg/svg_asset';

import type { DiagramAdapter, DiagramFormat, DiagramSource } from '@/diagrams/spec';
import { d2Adapter } from '@/diagrams/adapters/d2';
import { drawioAdapter } from '@/diagrams/adapters/drawio';
import { excalidrawAdapter } from '@/diagrams/adapters/excalidraw';
import { graphvizAdapter } from '@/diagrams/adapters/graphviz';
import { mermaidAdapter } from '@/diagrams/adapters/mermaid';
import { plantumlAdapter } from '@/diagrams/adapters/plantuml';
import { assertDiagramSize } from '@/diagrams/lib/formats';

const adapters: Readonly<Record<DiagramFormat, DiagramAdapter>> = Object.freeze({
	mermaid: mermaidAdapter,
	d2: d2Adapter,
	graphviz: graphvizAdapter,
	plantuml: plantumlAdapter,
	excalidraw: excalidrawAdapter,
	drawio: drawioAdapter,
});

export function diagramAdapter(format: DiagramFormat): DiagramAdapter {
	return adapters[format];
}

const MAX_CACHE_ENTRIES = 24;
const MAX_CACHE_CHARACTERS = 12_000_000;

const cache = new Map<string, SvgAsset>();
const pending = new Map<string, Promise<SvgAsset>>();

let cachedCharacters = 0;

function storeAsset(key: string, value: SvgAsset): void {
	const cost = key.length + value.markup.length;

	if (cost > MAX_CACHE_CHARACTERS) {
		return;
	}

	const previous = cache.get(key);

	if (previous) {
		cachedCharacters -= key.length + previous.markup.length;
		cache.delete(key);
	}

	cache.set(key, value);
	cachedCharacters += cost;

	while (cache.size > MAX_CACHE_ENTRIES || cachedCharacters > MAX_CACHE_CHARACTERS) {
		const oldest = cache.entries().next();

		if (oldest.done) {
			break;
		}

		const [oldKey, asset] = oldest.value;

		cachedCharacters -= oldKey.length + asset.markup.length;
		cache.delete(oldKey);
	}
}

export async function renderDiagram(document: DiagramSource, theme: SvgTheme): Promise<SvgAsset> {
	assertDiagramSize(document.source);

	if (!document.source.trim()) {
		throw new Error('The diagram source is empty.');
	}

	const key = `${document.format}\u0000${theme}\u0000${document.source}`;

	const cached = cache.get(key);

	if (cached) {
		cache.delete(key);
		cache.set(key, cached);
		return cached;
	}

	const existing = pending.get(key);

	if (existing) {
		return existing;
	}

	const request = Promise.resolve()
		.then(() => diagramAdapter(document.format).renderSvg(document.source, theme))
		.then(markup => prepareSvgAsset(markup, theme))
		.then(asset => {
			storeAsset(key, asset);
			return asset;
		})
		.finally(() => {
			if (pending.get(key) === request) {
				pending.delete(key);
			}
		});

	pending.set(key, request);

	return request;
}

export function clearDiagramRenderCache(): void {
	cache.clear();
	cachedCharacters = 0;
}
