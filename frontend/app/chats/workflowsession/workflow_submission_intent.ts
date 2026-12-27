import type { UIModelOption } from '@/appsdk/spec/models/ui_model';
import type { SessionConfiguration } from '@/appsdk/spec/sessions/base';
import type {
	WorkflowResultSourceReference,
	WorkflowSubmissionInput,
	WorkflowSubmissionLimits,
} from '@/appsdk/spec/sessions/workflow';
import type { WorkflowDestinationOverride, WorkflowSelectionRequest } from '@/appsdk/spec/sessions/workflow_base';

import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import { compactWorkflowSubmissionLimits } from '@/chats/composer/workflows/workflow_limits';
import { buildBaseSessionSubmissionIntent } from '@/chats/workflowsession/base_submission_intent';

export interface WorkflowSessionSubmissionIntent {
	configuration: SessionConfiguration;
	sessionDefaultsConfiguration: SessionConfiguration;
	input: WorkflowSubmissionInput;
	workflowSelection?: WorkflowSelectionRequest;
	limits?: WorkflowSubmissionLimits;
	resultSource?: WorkflowResultSourceReference;
	destinationOverrides?: WorkflowDestinationOverride[];
}

export async function buildWorkflowSessionSubmissionIntent(
	payload: EditorSubmitPayload,
	model: UIModelOption
): Promise<WorkflowSessionSubmissionIntent> {
	const base = await buildBaseSessionSubmissionIntent(payload, model);
	const message = base.input;
	const hasSharedMessage =
		Boolean(message.text?.trim()) ||
		(message.attachments?.length ?? 0) > 0 ||
		(message.attachmentReferences?.length ?? 0) > 0 ||
		(message.appContext?.length ?? 0) > 0 ||
		payload.workflowResultSource !== undefined;
	const limits = compactWorkflowSubmissionLimits(payload.workflowLimits);

	return {
		configuration: base.configuration,
		sessionDefaultsConfiguration: base.sessionDefaultsConfiguration,
		input: {
			...(hasSharedMessage ? { message } : {}),
			...(payload.workflowData === undefined ? {} : { data: payload.workflowData }),
			...(payload.workflowAttachments?.length ? { attachments: payload.workflowAttachments } : {}),
		},
		...(payload.workflowSelection ? { workflowSelection: payload.workflowSelection } : {}),
		...(limits ? { limits } : {}),
		...(payload.workflowResultSource ? { resultSource: payload.workflowResultSource } : {}),
		...(payload.workflowDestinationOverrides?.length
			? { destinationOverrides: payload.workflowDestinationOverrides }
			: {}),
	};
}
