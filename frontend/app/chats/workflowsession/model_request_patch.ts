import type {
	ModelOutputDefaults,
	ModelOutputFormat,
	ModelOutputJSONSchema,
	ModelReasoningDefaults,
	ModelRequestCacheControl,
	ModelRequestDefaults,
	ModelRequestPatch,
} from '@/spec/model';
import type { ModelDefaultsOverride, ModelOutputJSONSchemaOverride } from '@/spec/session_base';
import {
	CacheControlKind,
	CacheControlTTL,
	isOutputFormatKind,
	isOutputVerbosity,
	isReasoningLevel,
	isReasoningSummaryStyle,
	isReasoningType,
} from '@/spec/inference';

import { isJSONObject } from '@/lib/jsonschema_utils';

function invalidPreference(field: string): never {
	throw new Error(`The saved ${field} preference is invalid. Reset that preference before submitting.`);
}

function reasoningFromSession(source: ModelDefaultsOverride): ModelReasoningDefaults | undefined {
	const value = source.reasoning;
	if (!value) {
		return undefined;
	}

	if (value.type !== undefined && !isReasoningType(value.type)) {
		return invalidPreference('reasoning type');
	}
	if (value.level !== undefined && value.level !== '' && !isReasoningLevel(value.level)) {
		return invalidPreference('reasoning level');
	}
	if (value.summaryStyle !== undefined && !isReasoningSummaryStyle(value.summaryStyle)) {
		return invalidPreference('reasoning summary');
	}

	return {
		...(value.type === undefined ? {} : { type: value.type }),
		...(value.level === undefined ? {} : { level: value.level }),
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

	const kind = Object.values(CacheControlKind).find(candidate => candidate === value.kind);
	const ttl = Object.values(CacheControlTTL).find(candidate => candidate === value.ttl);

	if (value.kind !== undefined && kind === undefined) {
		return invalidPreference('cache kind');
	}
	if (value.ttl !== undefined && ttl === undefined) {
		return invalidPreference('cache duration');
	}

	return {
		...(kind === undefined ? {} : { kind }),
		...(ttl === undefined ? {} : { ttl }),
		...(value.key === undefined ? {} : { key: value.key }),
	};
}

function outputJSONSchemaFromSession(
	value: ModelOutputJSONSchemaOverride | undefined
): ModelOutputJSONSchema | undefined {
	if (!value) {
		return undefined;
	}
	if (value.schema !== undefined && typeof value.schema !== 'boolean' && !isJSONObject(value.schema)) {
		return invalidPreference('output schema');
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
	if (value.verbosity !== undefined && !isOutputVerbosity(value.verbosity)) {
		return invalidPreference('output verbosity');
	}

	let format: ModelOutputFormat | undefined;
	if (value.format) {
		if (value.format.kind !== undefined && !isOutputFormatKind(value.format.kind)) {
			return invalidPreference('output format');
		}

		format = {
			...(value.format.kind === undefined ? {} : { kind: value.format.kind }),
			...(value.format.jsonSchema === undefined
				? {}
				: { jsonSchema: outputJSONSchemaFromSession(value.format.jsonSchema) }),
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
