import type { Extension } from '@codemirror/state';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { StreamLanguage } from '@codemirror/language';

import type { DiagramFormat, DiagramSource } from '@/diagrams/spec';
import { DIAGRAM_FORMATS, MAX_DIAGRAM_SOURCE_BYTES } from '@/diagrams/spec';

interface FormatDefinition {
	label: string;
	extension: string;
	extensions: readonly string[];
}

export const FORMAT_DEFINITIONS: Record<DiagramFormat, FormatDefinition> = {
	mermaid: {
		label: 'Mermaid',
		extension: 'mmd',
		extensions: ['mmd', 'mermaid'],
	},
	d2: {
		label: 'D2',
		extension: 'd2',
		extensions: ['d2'],
	},
	plantuml: {
		label: 'PlantUML',
		extension: 'puml',
		extensions: ['puml', 'plantuml', 'pu', 'iuml'],
	},
	graphviz: {
		label: 'Graphviz',
		extension: 'dot',
		extensions: ['dot', 'gv'],
	},
	excalidraw: {
		label: 'Excalidraw',
		extension: 'excalidraw',
		extensions: ['excalidraw'],
	},
	drawio: {
		label: 'Draw.io',
		extension: 'drawio',
		extensions: ['drawio', 'xml'],
	},
};

export const DIAGRAM_FILE_ACCEPT = DIAGRAM_FORMATS.flatMap(format =>
	FORMAT_DEFINITIONS[format].extensions.map(extension => `.${extension}`)
).join(',');

export function assertDiagramSize(source: string): void {
	if (new TextEncoder().encode(source).byteLength > MAX_DIAGRAM_SOURCE_BYTES) {
		throw new Error('The diagram exceeds the 2 MiB source limit.');
	}
}

export function diagramFileStem(title: string): string {
	const stem = title
		.trim()
		.replaceAll(/[\u0000-\u001F<>:"/\\|?*]/g, '-')
		.replaceAll(/[. ]+$/g, '')
		.slice(0, 96);

	if (!stem || /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) {
		return 'diagram';
	}

	return stem;
}

function detectDiagramFormat(fileName: string, source: string): DiagramFormat {
	const extension = fileName.split('.').at(-1)?.toLowerCase() ?? '';

	const detected = DIAGRAM_FORMATS.find(format => FORMAT_DEFINITIONS[format].extensions.includes(extension));

	if (detected && extension !== 'xml') {
		return detected;
	}

	const text = source.trimStart();

	if (/^(?:<\?xml[^>]*>\s*)?<(?:mxfile|mxGraphModel)\b/i.test(text)) {
		return 'drawio';
	}

	if (/^@startuml\b/i.test(text)) {
		return 'plantuml';
	}

	if (/^(?:strict\s+)?(?:di)?graph\b/i.test(text)) {
		return 'graphviz';
	}

	if (/^(?:flowchart|sequenceDiagram|classDiagram|erDiagram|stateDiagram|journey|gantt|pie|mindmap)\b/i.test(text)) {
		return 'mermaid';
	}

	if (text.startsWith('{')) {
		try {
			const value: unknown = JSON.parse(text);

			if (value && typeof value === 'object' && 'type' in value && value.type === 'excalidraw') {
				return 'excalidraw';
			}
		} catch {
			// An unrecognized file must not replace the current source.
		}
	}

	throw new Error('The selected file is not a recognized diagram source.');
}

export async function importDiagramFile(file: File): Promise<DiagramSource> {
	if (file.size > MAX_DIAGRAM_SOURCE_BYTES) {
		throw new Error('The selected diagram exceeds the 2 MiB source limit.');
	}

	const bytes = await file.arrayBuffer();

	const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replaceAll(/\r\n?/g, '\n');

	assertDiagramSize(source);

	if (!source.trim()) {
		throw new Error('The selected diagram is empty.');
	}

	return {
		format: detectDiagramFormat(file.name, source),
		source,
	};
}

const DIAGRAM_TOKENS: readonly [RegExp, string][] = [
	[/^"(?:\\.|[^"\\])*"/, 'string'],
	[/^(?:@startuml|@enduml)\b/i, 'keyword'],
	[
		/^(?:graph|digraph|strict|subgraph|flowchart|sequenceDiagram|classDiagram|erDiagram|stateDiagram|participant|actor|class|node|edge|direction|style|end|loop|alt|else|opt|note|title|activate|deactivate)\b/i,
		'keyword',
	],
	[/^(?:<-->|-->>|-->|->>|->|--|=>|<->|==>|:::)/, 'operator'],
	[/^\d+(?:\.\d+)?/, 'number'],
	// Keep arrow prefixes available for the operator matcher.
	[/^[a-zA-Z_](?:[\w.]|-(?![->]))*/, 'variableName'],
];

function syntaxForDiagram(format: DiagramFormat): Extension {
	return StreamLanguage.define<null>({
		startState: () => null,

		token(stream) {
			if (stream.eatSpace()) {
				return null;
			}

			if (
				(format === 'mermaid' && stream.match('%%')) ||
				(format === 'd2' && stream.match('#')) ||
				(format === 'plantuml' && stream.match("'")) ||
				(format === 'graphviz' && stream.match('//'))
			) {
				stream.skipToEnd();
				return 'comment';
			}

			for (const [pattern, token] of DIAGRAM_TOKENS) {
				const match = stream.match(pattern);

				if (match) {
					return token;
				}
			}

			stream.next();
			return null;
		},
	});
}

const editorLanguages: Record<DiagramFormat, Extension> = {
	mermaid: syntaxForDiagram('mermaid'),
	d2: syntaxForDiagram('d2'),
	plantuml: syntaxForDiagram('plantuml'),
	graphviz: syntaxForDiagram('graphviz'),
	excalidraw: json(),
	drawio: xml(),
};

export function diagramEditorLanguage(format: DiagramFormat): Extension {
	return editorLanguages[format];
}
