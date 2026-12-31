import { ReasoningLevel, ReasoningType } from '@/appsdk/models/spec/inference';
import { getReasoningLevelDisplayName } from '@/appsdk/models/spec/inference_labels';
import { ModelDefaultField } from '@/appsdk/models/spec/model';

import type { SessionModelPreferencesController } from '@/appsdk/sessions/hooks/use_session_model_preferences';

type ModelSetupContext = Pick<
	SessionModelPreferencesController,
	'modelCatalogError' | 'modelCatalogUnavailableReason' | 'modelOptionsLoaded'
>;

type ComposerModelStatusContext = Pick<
	SessionModelPreferencesController,
	| 'allOptions'
	| 'isHybridReasoningEnabled'
	| 'modelCatalogError'
	| 'modelCatalogUnavailableReason'
	| 'modelOptionsLoaded'
	| 'selectedModel'
>;

export interface ComposerModelStatusPresentation {
	modelName: string;
	reasoningLabel?: string;
}

export function getModelSetupPresentation(context: ModelSetupContext): {
	label: string;
	description: string;
} {
	if (!context.modelOptionsLoaded) {
		return {
			label: 'Loading models…',
			description: 'Loading available model configuration.',
		};
	}

	switch (context.modelCatalogUnavailableReason) {
		case 'no-runnable-provider':
			return {
				label: 'No providers configured',
				description: 'Configure an enabled provider API key in Models before sending a request.',
			};

		case 'no-runnable-model':
			return {
				label: 'No enabled model configured',
				description: 'Enable or add a model in Models before sending a request.',
			};

		default:
			return {
				label: 'Models unavailable',
				description: context.modelCatalogError
					? 'Open Models to review provider and model configuration.'
					: 'Configure a provider and model before sending a request.',
			};
	}
}

export function getComposerModelStatusPresentation(
	context: ComposerModelStatusContext
): ComposerModelStatusPresentation {
	if (!context.modelOptionsLoaded || context.allOptions.length === 0) {
		return {
			modelName: getModelSetupPresentation(context).label,
		};
	}

	const model = context.selectedModel;
	const reasoning = model.requestPatch?.defaults?.reasoning;
	const reasoningType = model.reasoning?.type ?? reasoning?.type;

	if (reasoningType === ReasoningType.HybridWithTokens) {
		const preference = model.requestPatch?.clear?.includes(ModelDefaultField.Reasoning)
			? false
			: reasoning?.type === ReasoningType.HybridWithTokens
				? true
				: undefined;
		const label =
			preference === undefined
				? 'Default'
				: !context.isHybridReasoningEnabled
					? 'Off'
					: reasoning?.tokens === undefined
						? 'On'
						: `${reasoning.tokens.toLocaleString()} tokens`;

		return {
			modelName: model.modelDisplayName,
			reasoningLabel: `Reasoning: ${label}`,
		};
	}

	if (reasoningType === ReasoningType.SingleWithLevels) {
		const level = reasoning?.level !== '' ? reasoning?.level : ReasoningLevel.Medium;

		return {
			modelName: model.modelDisplayName,
			reasoningLabel: `Reasoning: ${getReasoningLevelDisplayName(level)}`,
		};
	}

	return {
		modelName: model.modelDisplayName,
	};
}
