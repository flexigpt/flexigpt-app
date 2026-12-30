import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import { renderMermaidQueued } from '@/appsdk/app/components/svg/mermaid_renderer';

import type { DiagramAdapter } from '@/diagrams/spec';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

function mermaidIdentity(value: string): string {
	const flowchart = /^flowchart-(.+)-\d+$/.exec(value);

	if (flowchart) {
		return flowchart[1];
	}

	return value;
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
			htmlLabels: false,
			flowchart: {
				useMaxWidth: false,
			},
			themeVariables: {
				background: 'transparent',
			},
		});

		return rendered.svg;
	},

	resolveClick(target, source) {
		const element = target.closest<SVGElement>(
			'g.node, g.cluster, g.edgeLabel, g.entity, g.actor, path.flowchart-link, g.classGroup'
		);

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
