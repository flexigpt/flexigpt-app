import type { AttachmentDraftItem, AttachmentHandle } from '@/appsdk/contexts/spec/attachment';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';

import type { SessionConfiguration, UserInput } from '@/appsdk/sessions/spec/base';
import {
	hasInvalidComposerAttachments,
	isolatedTextMessageConfiguration,
} from '@/appsdk/sessions/lib/isolated_message';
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

export const invalidDiagramAttachments = hasInvalidComposerAttachments;

export function buildDiagramSubmission(options: DiagramSubmissionOptions): DiagramSubmission {
	if (invalidDiagramAttachments(options.attachments)) {
		throw new Error('Remove unavailable attachments before sending.');
	}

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

	return {
		configuration: isolatedTextMessageConfiguration({
			model: options.model,
			instructionKey: 'inline:diagrammer-instructions',
			instructionLabel: 'Diagram instructions',
			instructions: diagramInstructions(options.targetFormat),
		}),

		message: sessionUserInputFromAttachments({
			text,
			sourceAttachments: options.attachments,
			existingAttachmentHandles: options.handles,
		}),
	};
}
