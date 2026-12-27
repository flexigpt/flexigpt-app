import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import { CustomMDLanguage } from '@/appsdk/app/components/markdown_v2/features/thinking/custom_md_utils';
import {
	MarkdownThinkingFence,
	MarkdownThinkingSummaryFence,
} from '@/appsdk/app/components/markdown_v2/features/thinking/thinking_fence';

export const thinkingPlugin: MarkdownPlugin = {
	name: 'thinking',

	fences: {
		[CustomMDLanguage.Thinking]: MarkdownThinkingFence,

		[CustomMDLanguage.ThinkingSummary]: MarkdownThinkingSummaryFence,
	},
};
