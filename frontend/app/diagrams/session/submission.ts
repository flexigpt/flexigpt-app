import type { AttachmentDraftItem, AttachmentHandle } from '@/appsdk/contexts/spec/attachment';
import { AttachmentContentBlockMode } from '@/appsdk/contexts/spec/attachment';
import { isAttachmentMissing } from '@/appsdk/contexts/lib/attachment_draft_utils';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { OutputFormatKind } from '@/appsdk/models/spec/inference';
import { ModelDefaultField } from '@/appsdk/models/spec/model';

import type { SessionConfiguration, UserInput } from '@/appsdk/sessions/spec/base';
import { SessionCollectionOverrideMode } from '@/appsdk/sessions/spec/base_core';
import { composerModelConfiguration } from '@/appsdk/sessions/lib/composer_model_configuration';
import { sessionUserInputFromAttachments } from '@/appsdk/sessions/lib/session_attachment_input';

import type { DiagramFormat, DiagramSource, DiagramVersion, SelectionContext } from '@/diagrams/spec';
import { diagramAdapter } from '@/diagrams/adapters/registry';
import { buildDiagramPrompt, diagramInstructions } from '@/diagrams/lib/protocol';

export interface DiagramSubmissionOptions {
	model: UIModelOption;
	document: DiagramSource;
	targetFormat: DiagramFormat;
	request: string;
	latestVersion?: DiagramVersion;
	selection?: SelectionContext;
	sendFull: boolean;
	attachments: AttachmentDraftItem[];
	handles: AttachmentHandle[];
	parserError?: string;
}

export interface DiagramSubmission {
	configuration: SessionConfiguration;
	message: UserInput;
}

export function invalidDiagramAttachments(attachments: readonly AttachmentDraftItem[]): boolean {
	return attachments.some(
		attachment =>
			attachment.isError ||
			isAttachmentMissing(attachment) ||
			attachment.mode === AttachmentContentBlockMode.notReadable
	);
}

export function buildDiagramSubmission(options: DiagramSubmissionOptions): DiagramSubmission {
	if (!options.model.model) {
		throw new Error('Select an available model before sending.');
	}

	if (invalidDiagramAttachments(options.attachments)) {
		throw new Error('Remove unavailable attachments before sending.');
	}

	const base = composerModelConfiguration(options.model, false);
	const instructionKey = 'inline:diagrammer-instructions';

	const adapter = diagramAdapter(options.document.format);

	const text = buildDiagramPrompt({
		document: options.document,
		targetFormat: options.targetFormat,
		request: options.request,
		history: options.model.includePreviousMessages,
		latestVersion: options.latestVersion,
		sendFull: options.sendFull,
		selection: options.selection,
		parserError: options.parserError,
		sanitizeSource: source => adapter.sanitizeForLlm(source),
	});

	const { systemPrompt: _modelPrompt, output: _output, ...modelOverrides } = base.modelOverrides ?? {};

	const clear = new Set(modelOverrides.clear);

	clear.add(ModelDefaultField.SystemPrompt);
	clear.delete(ModelDefaultField.Output);

	const replace = { mode: SessionCollectionOverrideMode.Replace };

	const configuration: SessionConfiguration = {
		...base,

		modelOverrides: {
			...modelOverrides,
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
					label: 'Diagram instructions',
					text: diagramInstructions(options.targetFormat),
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

	return {
		configuration,
		message: sessionUserInputFromAttachments({
			text,
			sourceAttachments: options.attachments,
			existingAttachmentHandles: options.handles,
		}),
	};
}
