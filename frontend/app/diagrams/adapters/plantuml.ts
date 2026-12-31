import type { DiagramAdapter } from '@/diagrams/spec';
import { mermaidAdapter } from '@/diagrams/adapters/mermaid';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

interface TranspiledPlantUml {
	mermaid: string;
	/** 1-based PlantUML line number for each 0-based line in `mermaid` (0 = synthetic header). */
	lineMap: number[];
}

const TRANSPILE_CACHE_LIMIT = 16;
const transpileCache = new Map<string, TranspiledPlantUml>();

function plantUmlSequenceToMermaid(source: string): TranspiledPlantUml {
	const lines = source.split(/\r?\n/);

	let started = false;
	let finished = false;
	let content = false;

	const output = ['sequenceDiagram'];
	const lineMap = [0];

	const emit = (text: string, sourceLine: number) => {
		output.push(text);
		lineMap.push(sourceLine);
	};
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
			emit(`${named[1].toLowerCase()} ${named[3]} as ${named[2]}`, index + 1);
			content = true;
			continue;
		}

		if (/^(?:participant|actor)\s+[A-Za-z_]\w*$/i.test(line)) {
			emit(line, index + 1);
			content = true;
			continue;
		}

		const arrow = /^([A-Za-z_]\w*)\s*(-->>|->>|-->|->)\s*([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(line);

		if (arrow) {
			const [, from, kind, to, text] = arrow;

			emit(`${from}${kind.startsWith('--') ? '-->>' : '->>'}${to}: ${text}`, index + 1);
			content = true;
			continue;
		}

		if (/^(?:activate|deactivate)\s+[A-Za-z_]\w*$/i.test(line)) {
			emit(line, index + 1);
			continue;
		}

		if (/^(?:alt|else|opt|loop)\b/i.test(line) || /^end$/i.test(line)) {
			emit(line, index + 1);
			continue;
		}

		if (/^title\s+.+$/i.test(line)) {
			emit(`title: ${line.slice(6)}`, index + 1);
			continue;
		}

		throw new Error(`Line ${index + 1}: this offline PlantUML renderer supports sequence diagrams only.`);
	}

	if (!started || !finished || !content) {
		throw new Error('A complete PlantUML sequence diagram is required.');
	}

	return {
		mermaid: output.join('\n'),
		lineMap,
	};
}

function getTranspiled(source: string): TranspiledPlantUml {
	const cached = transpileCache.get(source);
	if (cached) {
		return cached;
	}

	const result = plantUmlSequenceToMermaid(source);

	if (transpileCache.size >= TRANSPILE_CACHE_LIMIT) {
		const oldest = transpileCache.keys().next().value;
		if (oldest !== undefined) {
			transpileCache.delete(oldest);
		}
	}

	transpileCache.set(source, result);
	return result;
}

export const plantumlAdapter: DiagramAdapter = {
	format: 'plantuml',

	async renderSvg(source, theme) {
		const { mermaid } = getTranspiled(source);
		return mermaidAdapter.renderSvg(mermaid, theme);
	},

	resolveAnchor(target, selection) {
		return mermaidAdapter.resolveAnchor?.(target, selection) ?? null;
	},

	resolveClick(target, source) {
		try {
			const { mermaid, lineMap } = getTranspiled(source);
			const hit = mermaidAdapter.resolveClick(target, mermaid);

			if (hit?.lineRange) {
				const mapped = lineMap
					.slice(Math.max(0, hit.lineRange[0] - 1), hit.lineRange[1])
					.filter(lineNumber => lineNumber > 0);

				if (mapped.length > 0) {
					const start = Math.min(...mapped);
					const end = Math.max(...mapped);
					const sourceLines = source.split(/\r?\n/);
					const snippet = sourceLines
						.slice(start - 1, end)
						.join('\n')
						.trim()
						.slice(0, 2000);

					return {
						id: hit.id,
						label: hit.label,
						lineRange: [start, end],
						snippet: snippet || hit.snippet,
					};
				}
			}
		} catch {
			// Fall back to direct DOM/text matching if transpilation fails.
		}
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
