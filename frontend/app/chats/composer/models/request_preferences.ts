import type { ReasoningLevel } from '@/spec/inference';
import type { ModelRequestDefaults, ModelRequestPatch } from '@/spec/model';
import { ReasoningType } from '@/spec/inference';
import { ModelDefaultField } from '@/spec/model';

import { omitManyKeys } from '@/lib/obj_utils';

const CLEAR_FIELD_DEFAULT_KEY: Record<ModelDefaultField, keyof ModelRequestDefaults> = {
	[ModelDefaultField.AdapterParameters]: 'adapterParameters',
	[ModelDefaultField.CacheControl]: 'cacheControl',
	[ModelDefaultField.MaxOutputTokens]: 'maxOutputTokens',
	[ModelDefaultField.MaxPromptTokens]: 'maxPromptTokens',
	[ModelDefaultField.Output]: 'output',
	[ModelDefaultField.Reasoning]: 'reasoning',
	[ModelDefaultField.StopSequences]: 'stopSequences',
	[ModelDefaultField.Stream]: 'stream',
	[ModelDefaultField.SystemPrompt]: 'systemPrompt',
	[ModelDefaultField.Temperature]: 'temperature',
	[ModelDefaultField.TimeoutMS]: 'timeoutMS',
};

function clonePatch(patch?: ModelRequestPatch): ModelRequestPatch {
	return patch ? structuredClone(patch) : {};
}

function compactDefaults(defaults: ModelRequestDefaults) {
	if (defaults.reasoning && Object.keys(defaults.reasoning).length === 0) {
		delete defaults.reasoning;
	}
	if (defaults.output && Object.keys(defaults.output).length === 0) {
		delete defaults.output;
	}
}

function finishPatch(patch: ModelRequestPatch): ModelRequestPatch | undefined {
	if (patch.defaults) {
		compactDefaults(patch.defaults);
		if (Object.keys(patch.defaults).length === 0) {
			delete patch.defaults;
		}
	}

	if (patch.clear?.length === 0) {
		delete patch.clear;
	}

	return patch.defaults || patch.clear?.length ? patch : undefined;
}

export function editRequestDefaults(
	patch: ModelRequestPatch | undefined,
	edit: (defaults: ModelRequestDefaults) => void
): ModelRequestPatch | undefined {
	const next = clonePatch(patch);
	const defaults = structuredClone(next.defaults ?? {});

	edit(defaults);

	next.defaults = defaults;
	return finishPatch(next);
}

export function removeRequestClear(
	patch: ModelRequestPatch | undefined,
	field: ModelDefaultField
): ModelRequestPatch | undefined {
	const next = clonePatch(patch);
	next.clear = next.clear?.filter(value => value !== field);
	return finishPatch(next);
}

export function inheritRequestDefault(
	patch: ModelRequestPatch | undefined,
	field: ModelDefaultField
): ModelRequestPatch | undefined {
	const next = clonePatch(patch);
	const key = CLEAR_FIELD_DEFAULT_KEY[field];

	if (next.defaults) {
		next.defaults = omitManyKeys(next.defaults, [key]);
	}
	next.clear = next.clear?.filter(value => value !== field);

	return finishPatch(next);
}

export function clearRequestDefault(
	patch: ModelRequestPatch | undefined,
	field: ModelDefaultField
): ModelRequestPatch | undefined {
	const next = clonePatch(patch);
	const key = CLEAR_FIELD_DEFAULT_KEY[field];

	if (next.defaults) {
		next.defaults = omitManyKeys(next.defaults, [key]);
	}
	if (!next.clear?.includes(field)) {
		next.clear = [...(next.clear ?? []), field];
	}

	return finishPatch(next);
}

export function setTemperaturePreference(
	patch: ModelRequestPatch | undefined,
	temperature?: number
): ModelRequestPatch | undefined {
	if (temperature === undefined) {
		return inheritRequestDefault(patch, ModelDefaultField.Temperature);
	}

	const next = editRequestDefaults(patch, defaults => {
		defaults.temperature = temperature;
	});
	return removeRequestClear(next, ModelDefaultField.Temperature);
}

export function setReasoningLevelPreference(
	patch: ModelRequestPatch | undefined,
	level?: ReasoningLevel
): ModelRequestPatch | undefined {
	const next = editRequestDefaults(patch, defaults => {
		const reasoning = { ...defaults.reasoning };

		if (level === undefined) {
			delete reasoning.type;
			delete reasoning.level;
		} else {
			reasoning.type = ReasoningType.SingleWithLevels;
			reasoning.level = level;
		}

		if (Object.keys(reasoning).length === 0) {
			delete defaults.reasoning;
		} else {
			defaults.reasoning = reasoning;
		}
	});

	return removeRequestClear(next, ModelDefaultField.Reasoning);
}

export function setHybridReasoningPreference(
	patch: ModelRequestPatch | undefined,
	enabled?: boolean
): ModelRequestPatch | undefined {
	if (enabled === undefined) {
		return inheritRequestDefault(patch, ModelDefaultField.Reasoning);
	}

	if (!enabled) {
		return clearRequestDefault(patch, ModelDefaultField.Reasoning);
	}

	const next = editRequestDefaults(patch, defaults => {
		defaults.reasoning = {
			...defaults.reasoning,
			type: ReasoningType.HybridWithTokens,
		};
	});

	return removeRequestClear(next, ModelDefaultField.Reasoning);
}

export function setHybridTokensPreference(
	patch: ModelRequestPatch | undefined,
	tokens?: number
): ModelRequestPatch | undefined {
	const next = editRequestDefaults(patch, defaults => {
		const reasoning = { ...defaults.reasoning };

		if (tokens === undefined) {
			delete reasoning.tokens;
		} else {
			reasoning.tokens = tokens;
		}

		if (Object.keys(reasoning).length === 0) {
			delete defaults.reasoning;
		} else {
			defaults.reasoning = reasoning;
		}
	});

	return removeRequestClear(next, ModelDefaultField.Reasoning);
}
