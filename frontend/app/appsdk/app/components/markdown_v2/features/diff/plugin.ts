import type { MarkdownDiffAdapter, MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { DiffApplyControl } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_control';
import { looksLikeInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import { MarkdownMessageDiffBridge } from '@/appsdk/app/components/markdown_v2/features/diff/diff_scope';
import { markdownDiffDiagnostics } from '@/appsdk/app/components/markdown_v2/features/diff/markdown_diff_diagnostics';

export const defaultMarkdownDiffAdapter: MarkdownDiffAdapter = {
	onInventoryPass: recordMarkdownInventoryPass,

	matches: looksLikeInteractiveDiff,

	Control: DiffApplyControl,

	InventoryBridge: MarkdownMessageDiffBridge,
};

export const interactiveDiffPlugin: MarkdownPlugin = {
	name: 'interactive-diff',

	diff: defaultMarkdownDiffAdapter,
};

/**
 * The diagnostics hook is separate from candidate collection.
 * This function records only the Markdown inventory pass.
 */
export function recordMarkdownInventoryPass(): void {
	markdownDiffDiagnostics.count('markdownInventoryPasses');
}
