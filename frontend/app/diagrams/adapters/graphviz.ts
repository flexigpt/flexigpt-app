import type { DiagramAdapter, SelectionContext } from '@/diagrams/spec';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

async function loadViz() {
	const module = await import('@viz-js/viz');
	return module.instance();
}

interface DotRange {
	lineRange: [number, number];
	charRange: [number, number];
	snippet: string;
	implicit?: boolean;
}

interface DotIndex {
	nodes: Map<string, DotRange[]>;
	edges: Map<string, DotRange[]>;
	clusters: Map<string, DotRange[]>;
}

const DOT_INDEX_CACHE_LIMIT = 16;
const dotIndexCache = new Map<string, DotIndex>();
const ALLOWED_ENGINES = new Set(['dot', 'neato', 'fdp', 'sfdp', 'circo', 'twopi', 'osage', 'patchwork']);
const RESERVED_KEYWORDS = new Set(['graph', 'digraph', 'strict', 'subgraph', 'node', 'edge']);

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

type DotTokenKind = 'id' | 'op' | 'punct';

interface DotToken {
	kind: DotTokenKind;
	value: string;
	line: number;
	endLine: number;
	start: number;
	end: number;
}

function tokenizeDot(source: string): DotToken[] {
	const tokens: DotToken[] = [];
	let index = 0;
	let line = 1;
	const len = source.length;

	while (index < len) {
		const ch = source[index];

		if (ch === '\n') {
			line += 1;
			index += 1;
			continue;
		}

		if (/\s/.test(ch)) {
			index += 1;
			continue;
		}

		// Line comments (// or #)
		if ((ch === '/' && source[index + 1] === '/') || ch === '#') {
			while (index < len && source[index] !== '\n') {
				index += 1;
			}
			continue;
		}

		// Block comments /* ... */
		if (ch === '/' && source[index + 1] === '*') {
			index += 2;
			while (index < len && !(source[index] === '*' && source[index + 1] === '/')) {
				if (source[index] === '\n') {
					line += 1;
				}
				index += 1;
			}
			index += 2;
			continue;
		}

		// Quoted string
		if (ch === '"') {
			const startLine = line;
			const tokenStart = index;
			index += 1;
			let value = '';
			while (index < len && source[index] !== '"') {
				if (source[index] === '\\' && index + 1 < len) {
					if (source[index + 1] === '\n') {
						line += 1;
					} else {
						value += source[index + 1];
					}
					index += 2;
					continue;
				}
				if (source[index] === '\n') {
					line += 1;
				}
				value += source[index];
				index += 1;
			}
			index += 1;
			tokens.push({ kind: 'id', value, line: startLine, endLine: line, start: tokenStart, end: index });
			continue;
		}

		// HTML-like label <...>
		if (ch === '<') {
			const startLine = line;
			const tokenStart = index;
			let depth = 1;
			index += 1;
			const start = index;
			while (index < len && depth > 0) {
				if (source[index] === '\n') {
					line += 1;
				} else if (source[index] === '<') {
					depth += 1;
				} else if (source[index] === '>') {
					depth -= 1;
				}
				index += 1;
			}
			tokens.push({
				kind: 'id',
				value: source.slice(start, Math.max(start, index - 1)),
				line: startLine,
				endLine: line,
				start: tokenStart,
				end: index,
			});
			continue;
		}

		// Edge operators -> or --
		if ((ch === '-' && source[index + 1] === '>') || (ch === '-' && source[index + 1] === '-')) {
			tokens.push({
				kind: 'op',
				value: source.slice(index, index + 2),
				line,
				endLine: line,
				start: index,
				end: index + 2,
			});
			index += 2;
			continue;
		}

		if ('{}[];,=:'.includes(ch)) {
			tokens.push({ kind: 'punct', value: ch, line, endLine: line, start: index, end: index + 1 });

			index += 1;
			continue;
		}

		const start = index;
		while (
			index < len &&
			!/[\s{}[\];,=:"/<#]/.test(source[index]) &&
			!(source[index] === '-' && (source[index + 1] === '>' || source[index + 1] === '-'))
		) {
			index += 1;
		}

		if (index > start) {
			tokens.push({ kind: 'id', value: source.slice(start, index), line, endLine: line, start, end: index });
		} else {
			index += 1;
		}
	}

	return tokens;
}

function pushRange(map: Map<string, DotRange[]>, key: string, range: DotRange): void {
	const list = map.get(key);
	if (list) {
		list.push(range);
	} else {
		map.set(key, [range]);
	}
}

function indexDotSource(source: string): DotIndex {
	const cached = dotIndexCache.get(source);
	if (cached) {
		return cached;
	}

	const lines = source.split(/\r?\n/);
	const tokens = tokenizeDot(source);
	const index: DotIndex = {
		nodes: new Map(),
		edges: new Map(),
		clusters: new Map(),
	};

	const makeRange = (startLine: number, endLine: number, startOffset: number, endOffset: number): DotRange => {
		const first = Math.max(1, Math.min(lines.length, startLine));
		const last = Math.max(first, Math.min(lines.length, endLine));
		return {
			lineRange: [first, last],
			charRange: [startOffset, Math.max(startOffset, endOffset)],
			snippet: source.slice(startOffset, Math.max(startOffset, endOffset)).trim().slice(0, 2000),
		};
	};

	const skipBracketList = (pos: number): number => {
		let depth = 0;
		let p = pos;
		while (p < tokens.length) {
			if (tokens[p].kind === 'punct' && tokens[p].value === '[') {
				depth += 1;
			} else if (tokens[p].kind === 'punct' && tokens[p].value === ']') {
				depth -= 1;
				if (depth <= 0) {
					return p + 1;
				}
			}
			p += 1;
		}
		return p;
	};

	const readNodeId = (pos: number): { id: string; next: number; endLine: number; endOffset: number } | null => {
		if (pos >= tokens.length || tokens[pos].kind !== 'id') {
			return null;
		}
		const id = tokens[pos].value;
		let endLine = tokens[pos].endLine;
		let endOffset = tokens[pos].end;

		let next = pos + 1;
		// Consume optional :port(:compass)
		while (next + 1 < tokens.length && tokens[next].kind === 'punct' && tokens[next].value === ':') {
			endLine = tokens[next + 1].endLine;
			endOffset = tokens[next + 1].end;

			next += 2;
		}
		return { id, next, endLine, endOffset };
	};

	const findMatchingBraceEnd = (openBraceIndex: number): { endLine: number; endOffset: number } => {
		let depth = 0;
		for (let p = openBraceIndex; p < tokens.length; p += 1) {
			if (tokens[p].kind === 'punct' && tokens[p].value === '{') {
				depth += 1;
			} else if (tokens[p].kind === 'punct' && tokens[p].value === '}') {
				depth -= 1;
				if (depth === 0) {
					return { endLine: tokens[p].endLine, endOffset: tokens[p].end };
				}
			}
		}
		const tail = tokens.at(-1) ?? tokens[openBraceIndex];
		return { endLine: tail.endLine, endOffset: tail.end };
	};

	// Advance past graph header: [strict] (graph|digraph) [name] {
	let i = 0;
	while (i < tokens.length && !(tokens[i].kind === 'punct' && tokens[i].value === '{')) {
		i += 1;
	}
	i += 1;

	while (i < tokens.length) {
		const tok = tokens[i];

		if (tok.kind === 'punct' && (tok.value === ';' || tok.value === ',' || tok.value === '}' || tok.value === '{')) {
			i += 1;
			continue;
		}

		// subgraph [name] { ... }
		if (tok.kind === 'id' && tok.value.toLowerCase() === 'subgraph') {
			const startLine = tok.line;
			const name = tokens[i + 1]?.kind === 'id' ? tokens[i + 1].value : undefined;
			const braceIdx = name ? i + 2 : i + 1;
			if (tokens[braceIdx]?.kind === 'punct' && tokens[braceIdx].value === '{') {
				if (name) {
					const end = findMatchingBraceEnd(braceIdx);
					pushRange(index.clusters, name, makeRange(startLine, end.endLine, tok.start, end.endOffset));
				}
				i = braceIdx + 1;
				continue;
			}
		}

		// Default attribute statements: graph|node|edge [...]
		if (tok.kind === 'id' && RESERVED_KEYWORDS.has(tok.value.toLowerCase())) {
			i += 1;
			while (i < tokens.length && tokens[i].kind === 'punct' && tokens[i].value === '[') {
				i = skipBracketList(i);
			}
			continue;
		}

		// Key = value graph attribute
		if (tok.kind === 'id' && tokens[i + 1]?.kind === 'punct' && tokens[i + 1].value === '=') {
			i += 3;
			continue;
		}

		const first = readNodeId(i);
		if (!first) {
			i += 1;
			continue;
		}

		const startLine = tok.line;
		const startOffset = tok.start;
		let endLine = first.endLine;
		let endOffset = first.endOffset;

		let cursor = first.next;

		// Edge chain: a -> b -> c [attrs]
		if (tokens[cursor]?.kind === 'op') {
			const chain: { from: string; op: string; to: string }[] = [];
			let prev = first.id;

			while (tokens[cursor]?.kind === 'op') {
				const op = tokens[cursor].value;
				cursor += 1;
				const nextNode = readNodeId(cursor);
				if (!nextNode) {
					break;
				}
				chain.push({ from: prev, op, to: nextNode.id });
				prev = nextNode.id;
				endLine = nextNode.endLine;

				endOffset = nextNode.endOffset;
				cursor = nextNode.next;
			}

			while (tokens[cursor]?.kind === 'punct' && tokens[cursor].value === '[') {
				const nextPos = skipBracketList(cursor);
				endLine = tokens[nextPos - 1]?.endLine ?? endLine;
				endOffset = tokens[nextPos - 1]?.end ?? endOffset;
				cursor = nextPos;
			}

			const range = makeRange(startLine, endLine, startOffset, endOffset);
			for (const edge of chain) {
				pushRange(index.edges, `${edge.from}${edge.op}${edge.to}`, range);
				const implicitRange: DotRange = { ...range, implicit: true };
				if (!index.nodes.has(edge.from)) {
					pushRange(index.nodes, edge.from, implicitRange);
				}
				if (!index.nodes.has(edge.to)) {
					pushRange(index.nodes, edge.to, implicitRange);
				}
			}
			i = cursor;
			continue;
		}

		// Node statement: a [attrs]
		while (tokens[cursor]?.kind === 'punct' && tokens[cursor].value === '[') {
			const nextPos = skipBracketList(cursor);
			endLine = tokens[nextPos - 1]?.endLine ?? endLine;
			endOffset = tokens[nextPos - 1]?.end ?? endOffset;
			cursor = nextPos;
		}

		pushRange(index.nodes, first.id, makeRange(startLine, endLine, startOffset, endOffset));
		i = cursor;
	}

	if (dotIndexCache.size >= DOT_INDEX_CACHE_LIMIT) {
		const oldest = dotIndexCache.keys().next().value;
		if (oldest !== undefined) {
			dotIndexCache.delete(oldest);
		}
	}

	dotIndexCache.set(source, index);
	return index;
}

function pickDotRange(candidates: DotRange[] | undefined, label: string): DotRange | undefined {
	if (!candidates || candidates.length === 0) {
		return undefined;
	}

	const explicit = candidates.filter(entry => !entry.implicit);
	const pool = explicit.length > 0 ? explicit : candidates;

	if (pool.length === 1) {
		return pool[0];
	}

	if (label) {
		const narrowed = pool.filter(entry => entry.snippet.includes(label));
		if (narrowed.length === 1) {
			return narrowed[0];
		}
	}

	return undefined;
}

function detectDotEngine(source: string): string {
	const withoutComments = source
		.replaceAll(/\/\*[\s\S]*?\*\//g, '')
		.replaceAll(/\/\/[^\n]*/g, '')
		.replaceAll(/^\s*#[^\n]*/gm, '');
	const match = /(?:^|[;\n{])\s*layout\s*=\s*"?([a-z]+)"?/i.exec(withoutComments);
	const candidate = match?.[1].toLowerCase();
	return candidate && ALLOWED_ENGINES.has(candidate) ? candidate : 'dot';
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
			engine: detectDotEngine(source),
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

	resolveAnchor(target) {
		return target.closest('g.node, g.edge, g.cluster');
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
		const dotIndex = indexDotSource(source);

		// oxlint-disable-next-line oxc/branches-sharing-code
		if (group.classList.contains('cluster')) {
			const range = pickDotRange(dotIndex.clusters.get(id), label);
			if (range) {
				return {
					id,
					label,
					lineRange: range.lineRange,
					charRange: range.charRange,
					snippet: range.snippet,
				} satisfies SelectionContext;
			}
		} else if (group.classList.contains('edge')) {
			// Strip optional :port(:compass) from Graphviz edge titles like "a:p1->b:p2".
			const edgeMatch = /^(.+?)(->|--)(.+)$/.exec(id);
			const from = edgeMatch?.[1].split(':')[0];
			const op = edgeMatch?.[2];
			const to = edgeMatch?.[3].split(':')[0];
			const normalizedKey = edgeMatch ? `${from}${op}${to}` : id;
			const reversedKey = op === '--' && from && to ? `${to}--${from}` : undefined;
			const range = pickDotRange(
				dotIndex.edges.get(normalizedKey) ??
					(reversedKey ? dotIndex.edges.get(reversedKey) : undefined) ??
					dotIndex.edges.get(id),
				label
			);
			if (range) {
				return {
					id,
					label,
					lineRange: range.lineRange,
					charRange: range.charRange,
					snippet: range.snippet,
				} satisfies SelectionContext;
			}
		} else {
			const range = pickDotRange(dotIndex.nodes.get(id), label);
			if (range) {
				return {
					id,
					label,
					lineRange: range.lineRange,
					charRange: range.charRange,
					snippet: range.snippet,
				} satisfies SelectionContext;
			}
		}

		return selectionForSource(source, id, label, identifierPatterns(id, label));
	},

	sanitizeForLlm(source) {
		return source;
	},
};
