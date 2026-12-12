import type { SessionToolCall } from '@/spec/session/base_tool';
import type { UISessionToolCallActions } from '@/spec/session/ui_tool';
import type { WorkflowActionDescriptor } from '@/spec/session/workflow';
import { WorkflowActionKind, WorkflowActionOwner } from '@/spec/session/workflow';

export function sessionToolCallActions(
	call: SessionToolCall,
	descriptors: readonly WorkflowActionDescriptor[]
): UISessionToolCallActions {
	const actions = descriptors.filter(
		descriptor => descriptor.owner === WorkflowActionOwner.ToolCall && descriptor.toolCallID === call.id
	);
	const available = (kind: WorkflowActionKind): boolean =>
		actions.some(descriptor => descriptor.kind === kind && descriptor.available);

	const canExecute = available(WorkflowActionKind.ExecuteToolCall);
	const canRetry = available(WorkflowActionKind.RetryToolCall);
	const canSkip = available(WorkflowActionKind.SkipToolCall);
	const canUseError = available(WorkflowActionKind.CompleteToolAsError);
	const hasAvailableAction = canExecute || canRetry || canSkip || canUseError;

	return {
		canExecute,
		canRetry,
		canSkip,
		canUseError,
		...(hasAvailableAction
			? {}
			: {
					reason:
						actions.find(descriptor => descriptor.disabledReason)?.disabledReason ??
						'No manual action is currently available for this Tool.',
				}),
	};
}
