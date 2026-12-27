import type {
	MarkdownConfig,
	MarkdownDiffSource,
	MarkdownInventoryPublisher,
} from '@/appsdk/app/components/markdown_v2/core/contracts';
import type { MarkdownTreeNode } from '@/appsdk/app/components/markdown_v2/core/fence_utils';
import { readMarkdownFence } from '@/appsdk/app/components/markdown_v2/core/fence_utils';

const INVENTORY_DATA = Symbol('markdown-inventory');

export const INVENTORY_ELEMENT = 'markdown-v2-inventory';

export interface MarkdownInventoryRules {
	matches: (value: string, language: string) => boolean;

	isReservedLanguage: (language: string) => boolean;
}

export interface InventoryCommitData {
	publish: MarkdownInventoryPublisher;
	sources: MarkdownDiffSource[];
}

/**
 * Inventory discovery is intentionally independent of path extraction,
 * patch parsing, and backend review.
 */
export function collectMarkdownInventory(tree: MarkdownTreeNode, rules: MarkdownInventoryRules): MarkdownDiffSource[] {
	const sources: MarkdownDiffSource[] = [];
	const pending: MarkdownTreeNode[] = [tree];

	while (pending.length > 0) {
		const node = pending.pop();

		if (!node) {
			continue;
		}

		if (node.type === 'element' && node.tagName === 'pre') {
			const fence = readMarkdownFence(node);

			if (fence && !rules.isReservedLanguage(fence.language) && rules.matches(fence.value, fence.language)) {
				const id = `message-diff-${sources.length + 1}`;

				node.data = {
					...node.data,
					messageDiffID: id,
				};

				sources.push({
					id,
					language: fence.language,
					diffText: fence.value,
				});
			}

			continue;
		}

		const children = node.children;

		if (!children) {
			continue;
		}

		for (let index = children.length - 1; index >= 0; index -= 1) {
			pending.push(children[index]);
		}
	}

	return sources;
}

export function getInventoryCommitData(data?: object): InventoryCommitData | undefined {
	if (!data) {
		return undefined;
	}

	// Only the internal inventory plugin can attach this symbol.
	return Reflect.get(data, INVENTORY_DATA) as InventoryCommitData | undefined;
}

export function createMarkdownInventoryPlugin(
	config: MarkdownConfig,
	publish: MarkdownInventoryPublisher,
	inventoryOnly: boolean
): () => (tree: MarkdownTreeNode) => void {
	return () => tree => {
		const diff = config.diff;

		if (!diff) {
			return;
		}

		diff.onInventoryPass?.();

		const sources = collectMarkdownInventory(tree, {
			matches: diff.matches,

			isReservedLanguage: language => config.fences[language] !== undefined,
		});

		const data: InventoryCommitData = {
			publish,
			sources,
		};

		const marker: MarkdownTreeNode = {
			type: 'element',
			tagName: INVENTORY_ELEMENT,
			properties: {},
			children: [],

			data: {
				[INVENTORY_DATA]: data,
			},
		};

		/*
		 * A hidden inventory mounts only the commit marker.
		 * No rich presentation components are instantiated.
		 */
		tree.children = inventoryOnly ? [marker] : [...(tree.children ?? []), marker];
	};
}
