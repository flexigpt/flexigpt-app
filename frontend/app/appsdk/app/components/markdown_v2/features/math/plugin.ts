// oxlint-disable-next-line import/no-unassigned-import
import 'katex/dist/katex.min.css';

import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';

import type { MarkdownPlugin } from '@/appsdk/app/components/markdown_v2/core/contracts';
import {
	remarkInlineCodeMath,
	sanitizeLaTeXOutsideFences,
} from '@/appsdk/app/components/markdown_v2/features/math/latex_utils';

export interface MarkdownMathOptions {
	inlineCodeMath?: boolean;
	normalizeDelimiters?: boolean;
}

/**
 * Keep structural math parsing available during streaming.
 *
 * Delimiter normalization does not run on incomplete streaming content.
 * KaTeX and inline-code math detection run only on settled rich content.
 */
export function createMathPlugin({
	inlineCodeMath = true,
	normalizeDelimiters = true,
}: MarkdownMathOptions = {}): MarkdownPlugin {
	return {
		name: 'math',

		pipeline: phase => ({
			preprocess: normalizeDelimiters && phase !== 'streaming' ? sanitizeLaTeXOutsideFences : undefined,

			remarkPlugins: phase === 'settled' && inlineCodeMath ? [remarkMath, remarkInlineCodeMath] : [remarkMath],

			trustedRehypePlugins:
				phase === 'settled'
					? [
							[
								rehypeKatex,
								{
									throwOnError: false,
									trust: false,
								},
							],
						]
					: [],
		}),
	};
}

export const mathPlugin = createMathPlugin();
