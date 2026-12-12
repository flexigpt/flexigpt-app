import type { ArtifactRef } from '@/spec/artifact';
import type { IncludePreviousMessages } from '@/spec/model';
import type { UIModelOption } from '@/spec/session/ui_model';
import { ReasoningType } from '@/spec/inference';
import { ModelDefaultField } from '@/spec/model';

import { modelRefEqual } from '@/apis/model_management';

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
		const direct = allOptions.find(option => modelRefEqual(option.model, modelRef));
		if (direct) {
			return direct;
		}
	}

	return undefined;
}
