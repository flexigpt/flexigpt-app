// oxlint-disable react/only-export-components

import type { CodeProps, MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { CustomMDLanguage } from '@/appsdk/app/components/markdown_v2/features/thinking/custom_md_utils';
import { ThinkingFence } from '@/appsdk/app/components/markdown_v2/features/thinking/thinking_fence';

export function MarkdownThinkingFence({ value, isBusy }: CodeProps) {
	return <ThinkingFence detailsSummary={<span>Thinking</span>} text={value} defaultOpen={isBusy} streaming={isBusy} />;
}

export function MarkdownThinkingSummaryFence({ value, isBusy }: CodeProps) {
	return (
		<ThinkingFence
			detailsSummary={<span>Thinking Summary</span>}
			text={value}
			defaultOpen={isBusy}
			streaming={isBusy}
		/>
	);
}

export const thinkingPlugin: MarkdownPlugin = {
	name: 'thinking',

	fences: {
		[CustomMDLanguage.Thinking]: MarkdownThinkingFence,

		[CustomMDLanguage.ThinkingSummary]: MarkdownThinkingSummaryFence,
	},
};
