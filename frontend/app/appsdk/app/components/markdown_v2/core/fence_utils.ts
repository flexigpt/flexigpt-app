export interface MarkdownTreeNode {
	type: string;
	tagName?: string;
	value?: unknown;
	properties?: object;
	data?: object;
	children?: MarkdownTreeNode[];
}

export interface MarkdownFenceSource {
	language: string;
	value: string;
}

export function getMarkdownCodeLanguage(className: string): string {
	return /(?:language-|lang-)([^\s]+)/.exec(className)?.[1] ?? 'text';
}

function getNodeClassName(node: MarkdownTreeNode): string {
	if (!node.properties) {
		return '';
	}

	const value: unknown = Reflect.get(node.properties, 'className');

	if (typeof value === 'string') {
		return value;
	}

	if (Array.isArray(value)) {
		return value.filter((item): item is string => typeof item === 'string').join(' ');
	}

	return '';
}

/**
 * Collect text in document order without recursive stack growth.
 */
export function getMarkdownNodeText(node: MarkdownTreeNode): string {
	const parts: string[] = [];
	const pending = [node];

	while (pending.length > 0) {
		const current = pending.pop();

		if (!current) {
			continue;
		}

		if (current.type === 'text') {
			if (typeof current.value === 'string') {
				parts.push(current.value);
			}

			continue;
		}

		const children = current.children;

		if (!children) {
			continue;
		}

		for (let index = children.length - 1; index >= 0; index -= 1) {
			pending.push(children[index]);
		}
	}

	return parts.join('');
}

/**
 * Remove only the terminal newline supplied by Markdown.
 *
 * Patch whitespace and internal line endings are not rewritten.
 */
export function removeMarkdownCodeTerminalNewline(value: string): string {
	return value.replace(/\n$/, '');
}

export function readMarkdownFence(node: MarkdownTreeNode | undefined): MarkdownFenceSource | undefined {
	if (node?.type !== 'element' || node.tagName !== 'pre') {
		return undefined;
	}

	const child = node.children?.find(candidate => candidate.type === 'element');

	if (!child) {
		return undefined;
	}

	return {
		language: getMarkdownCodeLanguage(getNodeClassName(child)),

		value: removeMarkdownCodeTerminalNewline(getMarkdownNodeText(child)),
	};
}

export function getMarkdownMessageDiffID(node: MarkdownTreeNode | undefined): string | undefined {
	if (!node?.data) {
		return undefined;
	}

	const value: unknown = Reflect.get(node.data, 'messageDiffID');

	return typeof value === 'string' ? value : undefined;
}
