import type { DiagramAdapter } from '@/diagrams/spec';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

async function loadD2() {
	const { D2 } = await import('@d2lang/d2');
	return new D2();
}

let engine: ReturnType<typeof loadD2> | undefined;
let queue: Promise<void> = Promise.resolve();

function getD2() {
	if (!engine) {
		const request = loadD2();
		engine = request;

		void request.catch(() => {
			if (engine === request) {
				engine = undefined;
			}
		});
	}

	return engine;
}

function decodeShapeID(value: string): string | undefined {
	try {
		const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
		const bytes = Uint8Array.from(atob(normalized), character => character.charCodeAt(0));

		const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);

		return /^[^\u0000-\u001F]{1,256}$/.test(decoded) ? decoded : undefined;
	} catch {
		return undefined;
	}
}

export const d2Adapter: DiagramAdapter = {
	format: 'd2',

	renderSvg(source, theme) {
		if (/(?:^|\n)\s*(?:\.\.\.)?@/m.test(source) || /(?:^|\n)\s*(?:icon|link)\s*:/im.test(source)) {
			return Promise.reject(new Error('D2 imports and external resources are not supported.'));
		}

		const request = queue.then(async () => {
			const d2 = await getD2();

			const compiled = await d2.compile(source);

			const rendered = await d2.render(compiled.diagram, {
				...compiled.renderOptions,
				themeID: theme === 'dark' ? 200 : 0,
			});

			if (typeof rendered !== 'string' || !rendered.trim()) {
				throw new Error('D2 did not return SVG content.');
			}

			return rendered;
		});

		queue = request.then(() => undefined).catch(() => undefined);

		return request;
	},

	resolveClick(target, source) {
		let group = target.closest('g');

		while (group && group.localName === 'g') {
			const label = elementLabel(group);

			const encoded = group
				.getAttribute('class')
				?.split(/\s+/)
				.map(d => {
					return decodeShapeID(d);
				})
				.find(value => value && source.includes(value));

			if (encoded || label) {
				const id = encoded ?? label;

				return selectionForSource(source, id, label, identifierPatterns(id, label));
			}

			group = group.parentElement?.closest('g') ?? null;
		}

		return null;
	},

	sanitizeForLlm(source) {
		return source;
	},
};
