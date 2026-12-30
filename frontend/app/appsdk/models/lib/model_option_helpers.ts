import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import { sameArtifactRef } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { IncludePreviousMessages } from '@/appsdk/models/spec/model';
import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { ReasoningType } from '@/appsdk/models/spec/inference';
import { ModelDefaultField } from '@/appsdk/models/spec/model';

function explicitTemperatureCapability(value: unknown): boolean | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}

	const capabilities = value as Record<string, unknown>;

	for (const key of ['supportsTemperature', 'temperature']) {
		if (typeof capabilities[key] === 'boolean') {
			return capabilities[key];
		}
	}

	for (const key of ['supportedParameters', 'parameters', 'supportedDefaults']) {
		const values = capabilities[key];
		if (Array.isArray(values) && values.every(v => typeof v === 'string')) {
			return values.some(v => v.toLocaleLowerCase() === 'temperature');
		}
	}

	return undefined;
}

export function modelSupportsTemperatureControl(model: UIModelOption): boolean {
	return explicitTemperatureCapability(model.capabilities) ?? true;
}

export function isHybridReasoningModel(model: UIModelOption): boolean {
	if (model.requestPatch?.clear?.includes(ModelDefaultField.Reasoning)) {
		return false;
	}
	return (model.requestPatch?.defaults?.reasoning?.type ?? model.reasoning?.type) === ReasoningType.HybridWithTokens;
}

export function buildModelOptionsWithPreviousMessages(
	selectedModel: UIModelOption,
	includePreviousMessages: IncludePreviousMessages
): UIModelOption {
	const base: UIModelOption = {
		...selectedModel,
		includePreviousMessages,
	};

	return base;
}

export function findRestorableModelOption(
	allOptions: UIModelOption[],
	modelRef?: ArtifactRef
): UIModelOption | undefined {
	if (modelRef) {
		const direct = allOptions.find(option => sameArtifactRef(option.model, modelRef));
		if (direct) {
			return direct;
		}
	}

	return undefined;
}
