import type {
	IMarkdownUtilities,
	MarkdownAnalysis,
	MarkdownCodeBlock,
	MarkdownLink,
} from '@/appsdk/utils/markdown/markdown_utils_interface';
import type { TextRange } from '@/appsdk/utils/text/text_range';

interface LineRecord {
	readonly text: string;
	readonly start: number;
	readonly end: number;
}

function splitLines(source: string): LineRecord[] {
	const lines: LineRecord[] = [];
	let offset = 0;
	for (const text of source.split('\n')) {
		lines.push({
			text,
			start: offset,
			end: offset + text.length,
		});
		offset += text.length + 1;
	}
	return lines;
}

function rangeContains(range: TextRange, offset: number): boolean {
	return offset >= range.start && offset < range.end;
}

function isInsideCodeBlock(blocks: readonly MarkdownCodeBlock[], offset: number): boolean {
	return blocks.some(block => rangeContains(block.fullRange, offset));
}

function toPlainText(source: string): string {
	const lines = source.split('\n');
	const output: string[] = [];
	let inFence = false;

	for (const line of lines) {
		if (/^ {0,3}(`{3,}|~{3,})/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (inFence) {
			output.push(line);
			continue;
		}

		let text = line;
		text = text.replaceAll(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
		text = text.replaceAll(/\[([^\]]+)\]\([^)]*\)/g, '$1');
		text = text.replaceAll(/`([^`]*)`/g, '$1');
		text = text.replaceAll(/^ {0,3}#{1,6}\s+/g, '');
		text = text.replaceAll(/^ {0,3}>\s?/g, '');
		text = text.replaceAll(/^ {0,3}[-*+]\s+/g, '');
		text = text.replaceAll(/^ {0,3}\d+\.\s+/g, '');
		text = text.replaceAll(/\*\*([^*]+)\*\*/g, '$1');
		text = text.replaceAll(/__([^_]+)__/g, '$1');
		text = text.replaceAll(/\*([^*]+)\*/g, '$1');
		text = text.replaceAll(/_([^_]+)_/g, '$1');
		output.push(text);
	}

	return output.join('\n');
}

export const markdownUtilities: IMarkdownUtilities = {
	analyze(request): MarkdownAnalysis {
		const source =
			request.maxCharacters !== undefined && request.source.length > request.maxCharacters
				? request.source.slice(0, request.maxCharacters)
				: request.source;
		const messages: string[] = [];
		if (request.maxCharacters !== undefined && request.source.length > request.maxCharacters) {
			messages.push(`Markdown analysis was limited to ${request.maxCharacters} characters.`);
		}

		const codeBlocks: MarkdownCodeBlock[] = [];
		const lines = splitLines(source);
		let inFence = false;
		let fenceStart = 0;
		let fenceChar = '';
		let fenceLength = 0;
		let contentStart = 0;
		let language: string | undefined;

		for (const line of lines) {
			if (!inFence) {
				const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line.text);
				if (!open) {
					continue;
				}
				inFence = true;
				fenceStart = line.start;
				fenceChar = open[1][0];
				fenceLength = open[1].length;
				contentStart = line.end + 1;
				const info = open[2].trim();
				language = info.length > 0 ? info.split(/\s+/)[0] : undefined;
				continue;
			}

			const closePattern = new RegExp(`^ {0,3}${fenceChar}{${fenceLength},}\\s*$`);
			if (!closePattern.test(line.text)) {
				continue;
			}

			codeBlocks.push({
				id: `code:${fenceStart}`,
				language,
				text: source.slice(contentStart, line.start),
				fullRange: { start: fenceStart, end: line.end },
				contentRange: { start: contentStart, end: line.start },
				complete: true,
			});
			inFence = false;
			language = undefined;
		}

		if (inFence) {
			codeBlocks.push({
				id: `code:${fenceStart}`,
				language,
				text: source.slice(contentStart),
				fullRange: { start: fenceStart, end: source.length },
				contentRange: { start: contentStart, end: source.length },
				complete: false,
			});
			if (request.sourceComplete) {
				messages.push('A Markdown code block is not closed.');
			}
		}

		const links: MarkdownLink[] = [];
		const linkPattern = /!?\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
		for (const match of source.matchAll(linkPattern)) {
			const offset = match.index ?? 0;
			if (isInsideCodeBlock(codeBlocks, offset)) {
				continue;
			}
			links.push({
				text: match[1],
				url: match[2],
				range: {
					start: offset,
					end: offset + match[0].length,
				},
			});
		}

		return {
			codeBlocks,
			links,
			messages,
		};
	},

	toPlainText,
};
