import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { ModelDefaultField } from '@/appsdk/models/spec/model';

import type { ModelDefaultsOverride, SessionConfiguration, SessionHistorySelection } from '@/appsdk/sessions/spec/base';
import type { SessionArtifactSelection } from '@/appsdk/sessions/spec/base_core';

/**
 * Project only a durable model identity and its optional admission pins.
 */
export function composerModelSelection(model: UIModelOption): SessionArtifactSelection | undefined {
	if (!model.model) {
		return undefined;
	}

	return {
		rootID: model.model.rootID,
		artifactID: model.model.artifactID,
		...(model.modelArtifactRevision === undefined ? {} : { expectedRevision: model.modelArtifactRevision }),
		...(model.modelDefinitionDigest?.trim() ? { expectedDigest: model.modelDefinitionDigest } : {}),
	};
}

export function historySelectionFromModel(model: UIModelOption): SessionHistorySelection | undefined {
	const value = model.includePreviousMessages;

	if (value === undefined) {
		return undefined;
	}

	return value === 'all' ? { all: true } : { includePreviousUserTurns: value };
}

/**
 * Preserve explicitly authored request preferences.
 *
 * Effective provider defaults are display values. They must not be
 * converted into user-authored Session overrides.
 */
export function modelOverridesFromComposer(model: UIModelOption, includeModelDefault?: boolean): ModelDefaultsOverride {
	const defaults = model.requestPatch?.defaults;
	const clear = new Set(model.requestPatch?.clear);

	if (includeModelDefault === false) {
		clear.add(ModelDefaultField.SystemPrompt);
	} else if (includeModelDefault === true) {
		clear.delete(ModelDefaultField.SystemPrompt);
	}

	return {
		...(defaults?.stream === undefined ? {} : { stream: defaults.stream }),
		...(defaults?.maxPromptTokens === undefined ? {} : { maxPromptTokens: defaults.maxPromptTokens }),
		...(defaults?.maxOutputTokens === undefined ? {} : { maxOutputTokens: defaults.maxOutputTokens }),
		...(defaults?.temperature === undefined ? {} : { temperature: defaults.temperature }),
		...(defaults?.systemPrompt === undefined ? {} : { systemPrompt: defaults.systemPrompt }),
		...(defaults?.timeoutMS === undefined ? {} : { timeoutMS: defaults.timeoutMS }),
		...(defaults?.reasoning ? { reasoning: structuredClone(defaults.reasoning) } : {}),
		...(defaults?.cacheControl ? { cacheControl: structuredClone(defaults.cacheControl) } : {}),
		...(defaults?.output ? { output: structuredClone(defaults.output) } : {}),
		...(defaults?.stopSequences ? { stopSequences: [...defaults.stopSequences] } : {}),
		...(defaults?.adapterParameters ? { adapterParameters: structuredClone(defaults.adapterParameters) } : {}),
		...(clear.size > 0 ? { clear: [...clear] } : {}),
	};
}

export function composerModelConfiguration(model: UIModelOption, includeModelDefault?: boolean): SessionConfiguration {
	const selection = composerModelSelection(model);
	const modelOverrides = modelOverridesFromComposer(model, includeModelDefault);
	const history = historySelectionFromModel(model);

	return {
		...(selection ? { model: selection } : {}),
		...(history ? { history } : {}),
		...(Object.keys(modelOverrides).length > 0 ? { modelOverrides } : {}),
	};
}
