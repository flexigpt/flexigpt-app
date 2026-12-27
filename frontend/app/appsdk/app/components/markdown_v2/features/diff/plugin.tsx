// oxlint-disable react/only-export-components
import { useMemo } from 'react';

import type {
	MarkdownDiffAdapter,
	MarkdownInventoryBridgeProps,
	MarkdownInventoryPublisher,
	MarkdownPlugin,
} from '@/appsdk/app/components/markdown_v2/core/contracts';
import { DiffApplyControl } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_control';
import { looksLikeInteractiveDiff } from '@/appsdk/app/components/markdown_v2/features/diff/diff_apply_model';
import { useMessageDiffScope } from '@/appsdk/app/components/markdown_v2/features/diff/diff_scope';
import { markdownDiffDiagnostics } from '@/appsdk/app/components/markdown_v2/features/diff/markdown_diff_diagnostics';

/**
 * Message ownership exists only in this integration.
 *
 * A missing scope leaves ordinary standalone diff controls available.
 */
export function MarkdownMessageDiffBridge({ children }: MarkdownInventoryBridgeProps) {
	const scope = useMessageDiffScope();

	const publish = useMemo<MarkdownInventoryPublisher | undefined>(() => {
		if (!scope) {
			return undefined;
		}

		return scope.setSources;
	}, [scope]);

	return children(publish);
}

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
