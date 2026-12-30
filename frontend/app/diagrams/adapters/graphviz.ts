import type { DiagramAdapter } from '@/diagrams/spec';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

async function loadViz() {
	const module = await import('@viz-js/viz');
	return module.instance();
}

let vizPromise: ReturnType<typeof loadViz> | undefined;

function getViz(): ReturnType<typeof loadViz> {
	if (!vizPromise) {
		const request = loadViz();
		vizPromise = request;

		void request.catch(() => {
			if (vizPromise === request) {
				vizPromise = undefined;
			}
		});
	}

	return vizPromise;
}

export const graphvizAdapter: DiagramAdapter = {
	format: 'graphviz',

	async renderSvg(source, theme) {
		if (/\b(?:image|shapefile|href|url)\s*=/i.test(source) || /<IMG\b/i.test(source)) {
			throw new Error('External resources are not supported in Graphviz diagrams.');
		}

		const viz = await getViz();
		const foreground = theme === 'dark' ? '#e5e7eb' : '#1f2937';

		const result = viz.render(source, {
			format: 'svg',
			engine: 'dot',
			graphAttributes: {
				bgcolor: 'transparent',
				fontcolor: foreground,
				color: foreground,
			},
			nodeAttributes: {
				fontcolor: foreground,
				color: foreground,
			},
			edgeAttributes: {
				fontcolor: foreground,
				color: foreground,
			},
		});

		if (result.status !== 'success') {
			throw new Error(result.errors.map(error => error.message).join('\n') || 'Graphviz could not render the diagram.');
		}

		return result.output;
	},

	resolveClick(target, source) {
		const group = target.closest('g.node, g.edge, g.cluster');

		if (!group) {
			return null;
		}

		const id = group.querySelector('title')?.textContent?.trim();

		if (!id) {
			return null;
		}

		const label = elementLabel(group) || id;
		const endpoints = id.split(/(?:->|--)/);

		if (endpoints.length === 2) {
			const [from, to] = endpoints;

			const candidates = source
				.split('\n')
				.flatMap((line, index) => (line.includes(from) && line.includes(to) && /(?:->|--)/.test(line) ? [index] : []));

			if (candidates.length === 1) {
				const index = candidates[0];

				return {
					id,
					label,
					lineRange: [index + 1, index + 1],
					snippet: source.split('\n')[index].trim(),
				};
			}
		}

		return selectionForSource(source, id, label, identifierPatterns(id, label));
	},

	sanitizeForLlm(source) {
		return source;
	},
};
