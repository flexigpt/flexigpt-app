import type { UIModelOption } from '@/spec/model';
import type { SessionConfiguration } from '@/spec/session_base';
import type { SessionWorkflowSubmitInput } from '@/spec/session_workflow';

import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import { buildSessionSubmissionIntent } from '@/chats/workflowsession/base_intent';

export interface SessionWorkflowSubmissionIntent {
	configuration: SessionConfiguration;
	input: SessionWorkflowSubmitInput;
	workflowSelection?: EditorSubmitPayload['workflowSelection'];
	bindings?: EditorSubmitPayload['workflowBindings'];
	limits?: EditorSubmitPayload['workflowLimits'];
}

/**
 * The existing Base preparation path remains authoritative for shared message
 * input and invocation configuration. WorkflowSession receives that prepared
 * Base input through the single unified Submit envelope.
 */
export async function buildWorkflowSessionSubmissionIntent(
	payload: EditorSubmitPayload,
	model: UIModelOption
): Promise<SessionWorkflowSubmissionIntent> {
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
