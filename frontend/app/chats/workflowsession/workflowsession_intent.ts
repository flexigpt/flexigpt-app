import type { UIModelOption } from '@/spec/model';
import type { SessionConfiguration } from '@/spec/session';
import type { SessionV3SubmitInput } from '@/spec/sessionv3';

import type { EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import { buildSessionSubmissionIntent } from '@/chats/session/session_intent';

export interface WorkflowSessionSubmissionIntent {
	configuration: SessionConfiguration;
	input: SessionV3SubmitInput;
}

/**
 * The existing Base preparation path remains authoritative for shared message
 * input and invocation configuration. WorkflowSession receives that prepared
 * Base input through the single unified Submit envelope.
 */
export async function buildWorkflowSessionSubmissionIntent(
	payload: EditorSubmitPayload,
	model: UIModelOption
): Promise<WorkflowSessionSubmissionIntent> {
	const base = await buildSessionSubmissionIntent(payload, model);

	return {
		configuration: base.defaults,
		input: {
			message: base.input,
		},
	};
}
