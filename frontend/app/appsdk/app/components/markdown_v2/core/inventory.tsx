// oxlint-disable react/only-export-components
import type { ExtraProps } from 'react-markdown';
import { useLayoutEffect } from 'react';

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

interface InventoryCommitData {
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

/**
 * Track the committed publisher rather than a parser-owned mutable ref.
 *
 * Replacement presentations can mount during the same commit, such as
 * the transition between a visible document and its hidden inventory.
 */
const publisherOwners = new WeakMap<MarkdownInventoryPublisher, object>();

function InventoryCommit({ publish, sources }: InventoryCommitData) {
	useLayoutEffect(() => {
		const owner = {};

		publisherOwners.set(publish, owner);

		publish(sources);

		return () => {
			queueMicrotask(() => {
				if (publisherOwners.get(publish) !== owner) {
					return;
				}

				publisherOwners.delete(publish);
				publish([]);
			});
		};
	}, [publish, sources]);

	return null;
}

/**
 * This element is generated only after sanitization.
 *
 * The symbol cannot be supplied through Markdown HTML attributes.
 */
export function MarkdownInventoryMarker({ node }: ExtraProps) {
	const data = node?.data;

	if (!data) {
		return null;
	}

	const value = Reflect.get(data, INVENTORY_DATA) as InventoryCommitData | undefined;

	if (!value) {
		return null;
	}

	return <InventoryCommit publish={value.publish} sources={value.sources} />;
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

			isReservedLanguage: language => config.fenceFor(language) !== undefined,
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
