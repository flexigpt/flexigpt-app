import type { ExtraProps } from 'react-markdown';
import { useLayoutEffect } from 'react';

import type { MarkdownInventoryPublisher } from '@/appsdk/app/components/markdown_v2/core/contracts';
import type { InventoryCommitData } from '@/appsdk/app/components/markdown_v2/core/inventory';
import { getInventoryCommitData } from '@/appsdk/app/components/markdown_v2/core/inventory';

/**
 * A rendered document and its plain-mode inventory can replace one
 * another during the same React commit.
 *
 * The previous owner's cleanup must not clear the replacement owner's
 * inventory.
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
 * This element is inserted after sanitization.
 *
 * A Markdown HTML fragment cannot manufacture the symbol containing
 * the inventory publisher.
 */
export function MarkdownInventoryMarker({ node }: ExtraProps) {
	const data = getInventoryCommitData(node?.data);

	if (!data) {
		return null;
	}

	return <InventoryCommit publish={data.publish} sources={data.sources} />;
}
