import type { MarkdownDiffSource } from '@/appsdk/app/components/markdown_v2/core/contracts';
import type { MarkdownTreeNode } from '@/appsdk/app/components/markdown_v2/core/fence_utils';
import { collectMarkdownInventory } from '@/appsdk/app/components/markdown_v2/core/inventory';
import { looksLikeInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import { markdownDiffDiagnostics } from '@/appsdk/app/components/markdown_v2/features/diff/markdown_diff_diagnostics';
import { CustomMDLanguage } from '@/appsdk/app/components/markdown_v2/features/thinking/custom_md_utils';

export type MessageDiffBlockSource = MarkdownDiffSource;

/**
 * Public standalone inventory plugin.
 *
 * The renderer's integrated inventory uses the same AST collector
 * together with the selected application's fence registry.
 */
export function createMessageDiffInventoryPlugin(
	publish: (sources: MessageDiffBlockSource[]) => void
): () => (tree: MarkdownTreeNode) => void {
	return () => tree => {
		markdownDiffDiagnostics.count('markdownInventoryPasses');

		publish(
			collectMarkdownInventory(tree, {
				matches: looksLikeInteractiveDiff,

				isReservedLanguage: language =>
					language === (CustomMDLanguage.Thinking as string) ||
					language === (CustomMDLanguage.ThinkingSummary as string),
			})
		);
	};
}
