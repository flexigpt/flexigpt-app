import type { DiagramRenderFailure, SelectionContext } from '@/diagrams/spec';

function escapeRegExp(value: string): string {
	return value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function positiveInt(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function selectionForSource(
	source: string,
	id: string,
	label: string,
	patterns: readonly RegExp[]
): SelectionContext {
	const lines = source.split('\n');

	const lineStarts: number[] = [];
	let offset = 0;

	for (const line of lines) {
		lineStarts.push(offset);
		offset += line.length + 1;
	}

	for (const expression of patterns) {
		const matches: { index: number; start: number; end: number }[] = [];

		for (const [index, line] of lines.entries()) {
			expression.lastIndex = 0;
			const hit = expression.exec(line);

			if (hit) {
				const raw = hit[0];
				const leading = raw.length - raw.trimStart().length;
				const trimmedLen = raw.trim().length;
				const start = lineStarts[index] + hit.index + leading;

				matches.push({ index, start, end: start + Math.max(1, trimmedLen) });
			}

			if (matches.length > 1) {
				break;
			}
		}

		if (matches.length === 1) {
			const { index, start, end } = matches[0];

			return {
				id,
				label: label || id,
				lineRange: [index + 1, index + 1],
				charRange: [start, end],
				snippet: lines[index].trim().slice(0, 2000),
			};
		}
	}

	// Ambiguous labels must not cause an incorrect source jump.
	return {
		id,
		label: label || id,
		snippet: label || id,
	};
}

export function identifierPatterns(id: string, label?: string): RegExp[] {
	const escaped = escapeRegExp(id);

	return [
		new RegExp(`(?:^|\\s)${escaped}\\s*(?:\\[|\\(|\\{|:|=)`),
		new RegExp(`^\\s*${escaped}(?:\\s|$)`),
		...(label && label !== id ? [new RegExp(escapeRegExp(label))] : []),
	];
}

export function elementLabel(element: Element): string {
	const values = [...element.querySelectorAll('text')].map(item => item.textContent?.trim() ?? '').filter(Boolean);

	return values.join(' ').replaceAll(/\s+/g, ' ').trim().slice(0, 200);
}

export function selectionForJSONID(source: string, id: string, label: string): SelectionContext {
	const escaped = escapeRegExp(JSON.stringify(id));

	return selectionForSource(source, id, label, [new RegExp(`"id"\\s*:\\s*${escaped}`)]);
}

export function diagramRenderFailure(cause: unknown): DiagramRenderFailure {
	const message =
		cause instanceof Error
			? cause.message
			: typeof cause === 'string'
				? cause
				: cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string'
					? cause.message
					: 'The diagram could not be rendered.';
	const structured = cause && typeof cause === 'object' ? (cause as Record<string, unknown>) : undefined;
	const hashLoc =
		structured && typeof structured.hash === 'object' && structured.hash && 'loc' in structured.hash
			? (structured.hash as { loc?: Record<string, unknown> }).loc
			: undefined;
	const match =
		/\bline\s*[:=]?\s*(\d+)(?:\s*[,;:]\s*(?:column\s*)?(\d+))?/i.exec(message) ??
		/(?:^|\s|\S+\.d2:)(\d+):(\d+)(?::|\s)/m.exec(message);

	const line =
		positiveInt(structured?.line) ?? positiveInt(hashLoc?.first_line) ?? (match ? Number(match[1]) : undefined);
	const column = positiveInt(structured?.column) ?? (match?.[2] ? Number(match[2]) : undefined);
	return {
		message,
		...(line && Number.isSafeInteger(line) ? { line } : {}),
		...(column && Number.isSafeInteger(column) ? { column } : {}),
	};
}
