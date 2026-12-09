import type { UIModelOption } from '@/spec/model';
import type { SessionConfiguration } from '@/spec/session_base';
import type { SessionArtifactSelection } from '@/spec/session_base_core';
import type { WorkflowSubmissionInput, WorkflowSubmissionLimits } from '@/spec/session_workflow';
import type { WorkflowSelectionRequest } from '@/spec/workflow';

import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import { buildSessionSubmissionIntent } from '@/chats/workflowsession/base_intent';

export interface WorkflowSessionSubmissionIntent {
	configuration: SessionConfiguration;
	input: WorkflowSubmissionInput;
	workflowSelection?: WorkflowSelectionRequest;
	bindings?: Record<string, SessionArtifactSelection>;
	limits?: WorkflowSubmissionLimits;
}

export async function buildWorkflowSessionSubmissionIntent(
	payload: EditorSubmitPayload,
	model: UIModelOption
): Promise<WorkflowSessionSubmissionIntent> {
	const base = await buildSessionSubmissionIntent(payload, model);
	const message = base.input;
	const hasSharedMessage =
		Boolean(message.text?.trim()) ||
		(message.attachments?.length ?? 0) > 0 ||
		(message.attachmentReferences?.length ?? 0) > 0 ||
		(message.appContext?.length ?? 0) > 0;

	return {
		configuration: base.defaults,
		input: {
			...(hasSharedMessage ? { message } : {}),
			...(payload.workflowData === undefined ? {} : { data: payload.workflowData }),
		},
		...(payload.workflowSelection ? { workflowSelection: payload.workflowSelection } : {}),
		...(payload.workflowBindings ? { bindings: payload.workflowBindings } : {}),
		...(payload.workflowLimits ? { limits: payload.workflowLimits } : {}),
	};
}
