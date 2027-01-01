import type { AttachmentDraftItem } from '@/appsdk/contexts/spec/attachment';
import { AttachmentContentBlockMode } from '@/appsdk/contexts/spec/attachment';
import { isAttachmentMissing } from '@/appsdk/contexts/lib/attachment_draft_utils';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { OutputFormatKind } from '@/appsdk/models/spec/inference';
import { ModelDefaultField } from '@/appsdk/models/spec/model';

import type { SessionConfiguration } from '@/appsdk/sessions/spec/base';
import { SessionCollectionOverrideMode } from '@/appsdk/sessions/spec/base_core';
import { composerModelConfiguration } from '@/appsdk/sessions/lib/composer_model_configuration';

export function hasInvalidComposerAttachments(attachments: readonly AttachmentDraftItem[]): boolean {
	return attachments.some(
		attachment =>
			attachment.isError ||
			isAttachmentMissing(attachment) ||
			attachment.mode === AttachmentContentBlockMode.notReadable
	);
}

interface IsolatedMessageConfigurationOptions {
	model: UIModelOption;
	instructionKey: string;
	instructionLabel: string;
	instructions: string;
}

export function isolatedTextMessageConfiguration({
	model,
	instructionKey,
	instructionLabel,
	instructions,
}: IsolatedMessageConfigurationOptions): SessionConfiguration {
	if (!model.model) {
		throw new Error('Select an available model before sending.');
	}

	const base = composerModelConfiguration(model, false);

	const { systemPrompt: _systemPrompt, output: _output, ...overrides } = base.modelOverrides ?? {};

	const clear = new Set(overrides.clear);
	clear.add(ModelDefaultField.SystemPrompt);
	clear.delete(ModelDefaultField.Output);

	const replace = { mode: SessionCollectionOverrideMode.Replace };

	return {
		...base,

		modelOverrides: {
			...overrides,
			clear: [...clear],
			output: {
				format: {
					kind: OutputFormatKind.Text,
				},
			},
		},

		instructions: [
			{
				key: instructionKey,
				mode: SessionCollectionOverrideMode.Replace,
				value: {
					key: instructionKey,
					label: instructionLabel,
					text: instructions,
				},
			},
		],

		tools: [],
		skills: [],
		activeSkills: [],
		mcp: [],

		collectionPolicies: {
			systemInstructions: replace,
			instructionArtifacts: replace,
			toolSelections: replace,
			skills: replace,
			activeSkills: replace,
			mcp: replace,
		},
	};
}
