import type { Pluggable, PluggableList } from 'unified';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';

import type {
	MarkdownPhase,
	MarkdownPipeline,
	MarkdownPlugin,
} from '@/appsdk/app/components/markdown_v2/core/contracts';

/**
 * The sanitizer is a fixed engine stage.
 *
 * Application syntax plugins can add ordinary transforms without
 * having to reconstruct the sanitization configuration.
 */
const strictSchema: typeof defaultSchema = {
	...defaultSchema,

	attributes: {
		...defaultSchema.attributes,

		code: [['className', /^language-./, /^math-./]],

		input: (defaultSchema.attributes?.input ?? []).filter(attribute => attribute !== 'value'),
	},
};

function compilePipeline(
	phase: MarkdownPhase,
	plugins: readonly MarkdownPlugin[],
	rawHtml: Pluggable | null
): MarkdownPipeline {
	const preprocess: Array<(source: string) => string> = [];
	const remarkPlugins: PluggableList = [];
	const beforeSanitize: PluggableList = [];
	const afterSanitize: PluggableList = [];

	for (const plugin of plugins) {
		const transforms = plugin.pipeline?.(phase);

		if (!transforms) {
			continue;
		}

		if (transforms.preprocess) {
			preprocess.push(transforms.preprocess);
		}

		if (transforms.remarkPlugins) {
			remarkPlugins.push(...transforms.remarkPlugins);
		}

		if (transforms.rehypePlugins) {
			beforeSanitize.push(...transforms.rehypePlugins);
		}

		if (transforms.trustedRehypePlugins) {
			afterSanitize.push(...transforms.trustedRehypePlugins);
		}
	}

	const rehypePlugins: PluggableList = [];

	if (rawHtml !== null) {
		rehypePlugins.push(rawHtml);
	}

	rehypePlugins.push(...beforeSanitize, [rehypeSanitize, strictSchema], ...afterSanitize);

	return Object.freeze({
		preprocess: Object.freeze(preprocess),
		remarkPlugins,
		rehypePlugins,
		skipHtml: rawHtml === null,
	});
}

export function compileMarkdownPipelines(
	plugins: readonly MarkdownPlugin[],
	rawHtml: Pluggable | null
): Readonly<Record<MarkdownPhase, MarkdownPipeline>> {
	return Object.freeze({
		streaming: compilePipeline('streaming', plugins, rawHtml),

		settled: compilePipeline('settled', plugins, rawHtml),

		inventory: compilePipeline('inventory', plugins, rawHtml),
	});
}

export function preprocessMarkdown(source: string, pipeline: MarkdownPipeline): string {
	let result = source;

	for (const transform of pipeline.preprocess) {
		result = transform(result);

		if (typeof result !== 'string') {
			throw new TypeError('A Markdown preprocessor returned a non-string value.');
		}
	}

	return result;
}
