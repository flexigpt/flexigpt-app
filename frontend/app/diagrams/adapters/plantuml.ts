import type { DiagramAdapter } from '@/diagrams/spec';
import { mermaidAdapter } from '@/diagrams/adapters/mermaid';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

function plantUmlSequenceToMermaid(source: string): string {
	const lines = source.split('\n');

	let started = false;
	let finished = false;
	let content = false;

	const output = ['sequenceDiagram'];

	for (const [index, raw] of lines.entries()) {
		const line = raw.trim();

		if (!line || line.startsWith("'")) {
			continue;
		}

		if (/^@startuml(?:\s+.*)?$/i.test(line)) {
			if (started) {
				throw new Error(`Line ${index + 1}: duplicate @startuml.`);
			}

			started = true;
			continue;
		}

		if (/^@enduml$/i.test(line)) {
			if (!started || finished) {
				throw new Error(`Line ${index + 1}: unexpected @enduml.`);
			}

			finished = true;
			continue;
		}

		if (!started || finished) {
			throw new Error(`Line ${index + 1}: content must be inside @startuml and @enduml.`);
		}

		if (line.startsWith('!')) {
			throw new Error(`Line ${index + 1}: PlantUML preprocessing is not supported.`);
		}

		const named = /^(participant|actor)\s+"([^"]+)"\s+as\s+([A-Za-z_]\w*)$/i.exec(line);

		if (named) {
			output.push(`${named[1].toLowerCase()} ${named[3]} as ${named[2]}`);
			content = true;
			continue;
		}

		if (/^(?:participant|actor)\s+[A-Za-z_]\w*$/i.test(line)) {
			output.push(line);
			content = true;
			continue;
		}

		const arrow = /^([A-Za-z_]\w*)\s*(-->>|->>|-->|->)\s*([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(line);

		if (arrow) {
			const [, from, kind, to, text] = arrow;

			output.push(`${from}${kind.startsWith('--') ? '-->>' : '->>'}${to}: ${text}`);
			content = true;
			continue;
		}

		if (/^(?:activate|deactivate)\s+[A-Za-z_]\w*$/i.test(line)) {
			output.push(line);
			continue;
		}

		if (/^(?:alt|else|opt|loop)\b/i.test(line) || /^end$/i.test(line)) {
			output.push(line);
			continue;
		}

		if (/^title\s+.+$/i.test(line)) {
			output.push(`title: ${line.slice(6)}`);
			continue;
		}

		throw new Error(`Line ${index + 1}: this offline PlantUML renderer supports sequence diagrams only.`);
	}

	if (!started || !finished || !content) {
		throw new Error('A complete PlantUML sequence diagram is required.');
	}

	return output.join('\n');
}

export const plantumlAdapter: DiagramAdapter = {
	format: 'plantuml',

	async renderSvg(source, theme) {
		return mermaidAdapter.renderSvg(plantUmlSequenceToMermaid(source), theme);
	},

	resolveClick(target, source) {
		const element = target.closest('g.actor, g.entity, text, g.node');

		if (!element) {
			return null;
		}

		const label = elementLabel(element) || element.textContent?.trim() || '';

		if (!label) {
			return null;
		}

		return selectionForSource(source, label, label, identifierPatterns(label, label));
	},

	sanitizeForLlm(source) {
		return source;
	},
};
