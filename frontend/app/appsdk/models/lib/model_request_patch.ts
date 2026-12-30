import type {
	ModelOutputDefaults,
	ModelOutputFormat,
	ModelOutputJSONSchema,
	ModelReasoningDefaults,
	ModelRequestCacheControl,
	ModelRequestDefaults,
	ModelRequestPatch,
} from '@/appsdk/models/spec/model';

import type { ModelDefaultsOverride, ModelOutputJSONSchemaOverride } from '@/appsdk/sessions/spec/base';

function reasoningFromSession(source: ModelDefaultsOverride): ModelReasoningDefaults | undefined {
	const value = source.reasoning;
	if (!value) {
		return undefined;
	}

	return {
		...(value.type === undefined ? {} : { type: value.type }),
		...(value.level === undefined || value.level === '' ? {} : { level: value.level }),
		...(value.tokens === undefined ? {} : { tokens: value.tokens }),
		...(value.summaryStyle === undefined ? {} : { summaryStyle: value.summaryStyle }),
		...(value.context === undefined ? {} : { context: value.context }),
		...(value.mode === undefined ? {} : { mode: value.mode }),
	};
}

function cacheControlFromSession(source: ModelDefaultsOverride): ModelRequestCacheControl | undefined {
	const value = source.cacheControl;
	if (!value) {
		return undefined;
	}

	return {
		...(value.kind === undefined ? {} : { kind: value.kind }),
		...(value.ttl === undefined ? {} : { ttl: value.ttl }),
		...(value.key === undefined ? {} : { key: value.key }),
	};
}

function outputJSONSchemaFromSession(
	value: ModelOutputJSONSchemaOverride | undefined
): ModelOutputJSONSchema | undefined {
	if (!value) {
		return undefined;
	}

	return {
		...(value.name === undefined ? {} : { name: value.name }),
		...(value.description === undefined ? {} : { description: value.description }),
		...(value.schema === undefined ? {} : { schema: structuredClone(value.schema) }),
		...(value.strict === undefined ? {} : { strict: value.strict }),
	};
}

function outputFromSession(source: ModelDefaultsOverride): ModelOutputDefaults | undefined {
	const value = source.output;
	if (!value) {
		return undefined;
	}

	let format: ModelOutputFormat | undefined;
	if (value.format) {
		const jsonSchema = outputJSONSchemaFromSession(value.format.jsonSchema);

		format = {
			...(value.format.kind === undefined ? {} : { kind: value.format.kind }),
			...(jsonSchema === undefined ? {} : { jsonSchema }),
		};
	}

	return {
		...(value.verbosity === undefined ? {} : { verbosity: value.verbosity }),
		...(format === undefined ? {} : { format }),
	};
}

export function modelRequestPatchFromSessionOverrides(
	source: ModelDefaultsOverride | undefined
): ModelRequestPatch | undefined {
	if (!source) {
		return undefined;
	}

	const defaults: ModelRequestDefaults = {
		...(source.stream === undefined ? {} : { stream: source.stream }),
		...(source.maxPromptTokens === undefined ? {} : { maxPromptTokens: source.maxPromptTokens }),
		...(source.maxOutputTokens === undefined ? {} : { maxOutputTokens: source.maxOutputTokens }),
		...(source.temperature === undefined ? {} : { temperature: source.temperature }),
		...(source.systemPrompt === undefined ? {} : { systemPrompt: source.systemPrompt }),
		...(source.timeoutMS === undefined ? {} : { timeoutMS: source.timeoutMS }),
		...(source.reasoning === undefined ? {} : { reasoning: reasoningFromSession(source) }),
		...(source.cacheControl === undefined ? {} : { cacheControl: cacheControlFromSession(source) }),
		...(source.output === undefined ? {} : { output: outputFromSession(source) }),
		...(source.stopSequences === undefined ? {} : { stopSequences: [...source.stopSequences] }),
		...(source.adapterParameters === undefined ? {} : { adapterParameters: structuredClone(source.adapterParameters) }),
	};
	const clear = [...new Set(source.clear)];

	if (Object.keys(defaults).length === 0 && clear.length === 0) {
		return undefined;
	}

	return {
		...(Object.keys(defaults).length > 0 ? { defaults } : {}),
		...(clear.length > 0 ? { clear } : {}),
	};
}
