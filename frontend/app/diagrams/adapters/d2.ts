import { isRecord } from '@/appsdk/app/lib/obj_utils';

import type { DiagramAdapter, SelectionContext } from '@/diagrams/spec';
import { elementLabel, identifierPatterns, selectionForSource } from '@/diagrams/lib/selection';

async function loadD2() {
	const { D2 } = await import('@d2lang/d2');
	return new D2();
}

type D2Engine = Awaited<ReturnType<typeof loadD2>>;
type D2Compiled = Awaited<ReturnType<D2Engine['compile']>>;

interface D2SourceRange {
	lineRange: [number, number];
	charRange?: [number, number];
	snippet: string;
}

const COMPILE_CACHE_LIMIT = 8;
const INDEX_CACHE_LIMIT = 16;

const compiledCache = new Map<string, D2Compiled>();
const sourceIndexCache = new Map<string, Map<string, D2SourceRange>>();

let engine: ReturnType<typeof loadD2> | undefined;
let queue: Promise<void> = Promise.resolve();

const NON_ID_CLASS_PATTERN =
	/^(?:shape|connection|text|appendix|d2-|fill-|stroke-|sketch-|animated-connection|legend|markdown)/;
const CONNECTION_OPERATOR_PATTERN = /<->|<--|-->|<-|->|--/;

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

function linesSnippet(lines: readonly string[], lineRange: [number, number]): string {
	const start = Math.max(1, Math.min(lines.length, lineRange[0]));
	const end = Math.max(start, Math.min(lines.length, lineRange[1]));

	return lines
		.slice(start - 1, end)
		.join('\n')
		.trim()
		.slice(0, 2000);
}

function computeLineStarts(source: string): number[] {
	const starts = [0];

	for (let index = 0; index < source.length; index += 1) {
		if (source.charCodeAt(index) === 10) {
			starts.push(index + 1);
		}
	}

	return starts;
}

function decodeShapeID(value: string): string | undefined {
	if (!value || NON_ID_CLASS_PATTERN.test(value)) {
		return undefined;
	}

	const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
	const mod = normalized.length % 4;

	if (mod === 1) {
		return undefined;
	}

	const padded = mod === 0 ? normalized : `${normalized}${'='.repeat(4 - mod)}`;

	try {
		const bytes = Uint8Array.from(atob(padded), character => character.charCodeAt(0));

		const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);

		return /^[^\u0000-\u001F]{1,256}$/.test(decoded) ? decoded : undefined;
	} catch {
		return undefined;
	}
}

function stripQuotes(key: string): string {
	const trimmed = key.trim();

	if (
		trimmed.length >= 2 &&
		((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
	) {
		return trimmed.slice(1, -1);
	}

	return trimmed;
}

function stripD2Comment(line: string): string {
	let quote: string | null = null;

	for (let i = 0; i < line.length; i += 1) {
		const ch = line[i];

		if (quote) {
			if (ch === '\\' && quote === '"') {
				i += 1;
			} else if (ch === quote) {
				quote = null;
			}
			continue;
		}

		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}

		if (ch === '#') {
			return line.slice(0, i);
		}
	}

	return line;
}

function splitOutsideQuotesWithOffsets(
	input: string,
	separator: string
): { text: string; start: number; end: number }[] {
	const parts: { text: string; start: number; end: number }[] = [];
	let quote: string | null = null;
	let start = 0;

	for (let i = 0; i < input.length; i += 1) {
		const ch = input[i];

		if (quote) {
			if (ch === '\\' && quote === '"') {
				i += 1;
			} else if (ch === quote) {
				quote = null;
			}
			continue;
		}

		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}

		if (ch === separator) {
			parts.push({ text: input.slice(start, i), start, end: i });
			start = i + 1;
		}
	}

	parts.push({ text: input.slice(start), start, end: input.length });
	return parts;
}

function splitOutsideQuotes(input: string, separator: string): string[] {
	return splitOutsideQuotesWithOffsets(input, separator).map(part => part.text);
}

function normalizePath(path: string, scope: readonly string[]): string {
	const segments = splitOutsideQuotes(path, '.')
		.map(p => {
			return stripQuotes(p);
		})
		.filter(Boolean);

	return [...scope, ...segments].join('.');
}

function indexGraphAstReferences(
	compiled: D2Compiled,
	lines: readonly string[],
	lineStarts: readonly number[],
	out: Map<string, D2SourceRange>
): void {
	const graph = (compiled as unknown as Record<string, unknown>).graph;
	if (!isRecord(graph)) {
		return;
	}

	const registerItems = (items: unknown) => {
		if (!Array.isArray(items)) {
			return;
		}

		for (const item of items) {
			if (!isRecord(item) || typeof item.id !== 'string' || !Array.isArray(item.references)) {
				continue;
			}

			const firstRef = item.references.find(isRecord);
			const range = firstRef && isRecord(firstRef.range) ? firstRef.range : undefined;
			const startLine =
				range && isRecord(range.start) && typeof range.start.line === 'number' ? range.start.line + 1 : undefined;
			const endLine =
				range && isRecord(range.end) && typeof range.end.line === 'number' ? range.end.line + 1 : startLine;
			const startCol =
				range && isRecord(range.start) && typeof range.start.column === 'number' ? range.start.column : undefined;
			const endCol =
				range && isRecord(range.end) && typeof range.end.column === 'number' ? range.end.column : undefined;

			if (startLine && endLine && !out.has(item.id)) {
				const lineRange: [number, number] = [startLine, Math.max(startLine, endLine)];
				let charRange: [number, number] | undefined;

				if (
					startCol !== undefined &&
					endCol !== undefined &&
					lineStarts[startLine - 1] !== undefined &&
					lineStarts[endLine - 1] !== undefined
				) {
					const startOffset = lineStarts[startLine - 1] + startCol;
					const endOffset = lineStarts[endLine - 1] + endCol;

					if (endOffset > startOffset) {
						charRange = [startOffset, endOffset];
					}
				}

				out.set(item.id, {
					lineRange,
					...(charRange ? { charRange } : {}),
					snippet: linesSnippet(lines, lineRange),
				});
			}
		}
	};

	registerItems(graph.objects);
	registerItems(graph.edges);
}

function storeFallbackRange(out: Map<string, D2SourceRange>, key: string, range: D2SourceRange): void {
	const existing = out.get(key);

	if (!existing || (!existing.charRange && existing.lineRange[0] === range.lineRange[0])) {
		out.set(key, range);
	}
}

function indexD2Source(source: string, compiled?: D2Compiled): Map<string, D2SourceRange> {
	const existing = sourceIndexCache.get(source);
	if (existing && !compiled) {
		return existing;
	}

	const lines = source.split(/\r?\n/);
	const lineStarts = computeLineStarts(source);
	const out = new Map<string, D2SourceRange>();

	if (compiled) {
		indexGraphAstReferences(compiled, lines, lineStarts, out);
	}

	const scope: string[] = [];
	const openBlocks: { key: string; startLine: number; startOffset: number }[] = [];
	const edgeCounts = new Map<string, number>();
	let blockStringFence: string | null = null;

	for (let i = 0; i < lines.length; i += 1) {
		const lineNumber = i + 1;
		const rawLine = lines[i];

		if (blockStringFence) {
			const trimmedLine = rawLine.trim();

			if (trimmedLine === blockStringFence || (blockStringFence.length > 1 && trimmedLine.endsWith(blockStringFence))) {
				blockStringFence = null;
			}
			continue;
		}

		const fenceOpen = /:\s*(\|{1,})[a-zA-Z0-9_-]*\s*$/.exec(stripD2Comment(rawLine));
		if (fenceOpen) {
			blockStringFence = fenceOpen[1];
		}

		const cleaned = stripD2Comment(rawLine).trim();
		if (!cleaned) {
			continue;
		}

		if (cleaned === '}' || cleaned.startsWith('}')) {
			scope.pop();
			const closed = openBlocks.pop();
			if (closed && closed.key) {
				const lineRange: [number, number] = [closed.startLine, lineNumber];
				const closeOffset = lineStarts[i] + rawLine.indexOf('}') + 1;

				out.set(closed.key, {
					lineRange,
					charRange: [closed.startOffset, Math.max(closed.startOffset, closeOffset)],
					snippet: linesSnippet(lines, lineRange),
				});
			}
			continue;
		}

		const uncommented = stripD2Comment(rawLine);
		const trimmedRight = uncommented.trimEnd();
		const opensBlock = trimmedRight.endsWith('{');
		const body = opensBlock ? trimmedRight.slice(0, -1) : trimmedRight;
		const statements = splitOutsideQuotesWithOffsets(body, ';').filter(part => part.text.trim().length > 0);
		let lastBlockKey = '';
		let lastBlockStartOffset = lineStarts[i];

		for (const part of statements) {
			const statement = part.text.trim();
			const leadingWhitespace = part.text.length - part.text.trimStart().length;
			const statementStart = lineStarts[i] + part.start + leadingWhitespace;
			const statementEnd = statementStart + statement.length;
			const statementRange: D2SourceRange = {
				lineRange: [lineNumber, lineNumber],
				charRange: [statementStart, statementEnd],
				snippet: statement.slice(0, 2000),
			};
			const colonIdx = splitOutsideQuotes(statement, ':')[0].length;
			const braceIdx = splitOutsideQuotes(statement, '{')[0].length;
			const splitIdx = Math.min(colonIdx, braceIdx);
			const lhs = (splitIdx < statement.length ? statement.slice(0, splitIdx) : statement).trim();

			if (CONNECTION_OPERATOR_PATTERN.test(lhs)) {
				const tokens = lhs.split(/(\s*(?:<->|<--|-->|<-|->|--)\s*)/);
				for (let t = 0; t + 2 < tokens.length; t += 2) {
					const left = normalizePath(tokens[t], []);
					const op = tokens[t + 1].trim();
					const right = normalizePath(tokens[t + 2], []);

					if (!left || !right) {
						continue;
					}

					const prefix = scope.length > 0 ? `${scope.join('.')}.` : '';
					const baseKey = `${prefix}(${left} ${op} ${right})`;
					const count = edgeCounts.get(baseKey) ?? 0;
					edgeCounts.set(baseKey, count + 1);

					const edgeKey = `${baseKey}[${count}]`;
					lastBlockKey = edgeKey;
					lastBlockStartOffset = statementStart;

					storeFallbackRange(out, edgeKey, statementRange);

					for (const endpoint of [left, right]) {
						const fullEndpoint = `${prefix}${endpoint}`;

						storeFallbackRange(out, fullEndpoint, statementRange);
					}
				}
				continue;
			}

			const key = normalizePath(lhs, scope);
			lastBlockKey = key;
			lastBlockStartOffset = statementStart;

			if (key) {
				storeFallbackRange(out, key, statementRange);
			}
		}

		if (opensBlock) {
			const segment = lastBlockKey ? lastBlockKey.slice(scope.length > 0 ? scope.join('.').length + 1 : 0) : '';
			scope.push(segment);
			openBlocks.push({ key: lastBlockKey, startLine: lineNumber, startOffset: lastBlockStartOffset });
		}
	}

	if (sourceIndexCache.size >= INDEX_CACHE_LIMIT) {
		const oldest = sourceIndexCache.keys().next().value;
		if (oldest !== undefined) {
			sourceIndexCache.delete(oldest);
		}
	}

	sourceIndexCache.set(source, out);
	return out;
}

function findD2Group(target: SVGElement): { group: SVGGElement; id: string } | null {
	let group = target.closest('g');

	while (group && group.localName === 'g') {
		const classList = group.getAttribute('class')?.split(/\s+/) ?? [];
		const decoded = classList
			.map(c => {
				return decodeShapeID(c);
			})
			.find((value): value is string => Boolean(value));

		if (decoded) {
			return { group, id: decoded };
		}

		group = group.parentElement?.closest('g') ?? null;
	}

	return null;
}

function lookupD2Range(index: Map<string, D2SourceRange>, id: string): D2SourceRange | undefined {
	const direct = index.get(id);
	if (direct) {
		return direct;
	}

	// Fallback: strip connection index suffix or match unqualified leaf if unique.
	const withoutIdx = id.replace(/\[\d+\]$/, '[0]');
	if (withoutIdx !== id) {
		const indexed = index.get(withoutIdx);
		if (indexed) {
			return indexed;
		}
	}

	return undefined;
}

export const d2Adapter: DiagramAdapter = {
	format: 'd2',

	renderSvg(source, theme) {
		if (/(?:^|\n)\s*(?:\.\.\.)?@/m.test(source) || /(?:^|\n)\s*(?:icon|link)\s*:/im.test(source)) {
			return Promise.reject(new Error('D2 imports and external resources are not supported.'));
		}

		const request = queue.then(async () => {
			const d2 = await getD2();
			let compiled = compiledCache.get(source);

			if (!compiled) {
				compiled = await d2.compile(source);

				if (compiledCache.size >= COMPILE_CACHE_LIMIT) {
					const oldest = compiledCache.keys().next().value;
					if (oldest !== undefined) {
						compiledCache.delete(oldest);
					}
				}

				compiledCache.set(source, compiled);
			}

			indexD2Source(source, compiled);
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
	resolveAnchor(target) {
		return findD2Group(target)?.group ?? target.closest('g');
	},
	resolveClick(target, source) {
		const matched = findD2Group(target);

		if (matched) {
			const label = elementLabel(matched.group) || matched.id;
			const range = lookupD2Range(indexD2Source(source), matched.id);

			if (range) {
				return {
					id: matched.id,
					label,
					lineRange: range.lineRange,
					...(range.charRange ? { charRange: range.charRange } : {}),
					snippet: range.snippet,
				} satisfies SelectionContext;
			}

			const leaf = matched.id.split('.').at(-1) ?? matched.id;
			return selectionForSource(source, matched.id, label, identifierPatterns(leaf, label));
		}
		let group = target.closest('g');

		while (group && group.localName === 'g') {
			const label = elementLabel(group);

			if (label) {
				return selectionForSource(source, label, label, identifierPatterns(label, label));
			}

			group = group.parentElement?.closest('g') ?? null;
		}

		return null;
	},

	sanitizeForLlm(source) {
		return source;
	},
};
