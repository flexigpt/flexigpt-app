import type { SessionToolCall } from '@/appsdk/sessions/base_tool';
import type { WorkflowActionDescriptor } from '@/appsdk/sessions/workflow';
import type { UISessionToolCallActions } from '@/appsdk/tools/ui_tool';
import { WorkflowActionKind } from '@/appsdk/sessions/workflow';

export function sessionToolCallActions(
	call: SessionToolCall,
	descriptors: readonly WorkflowActionDescriptor[]
): UISessionToolCallActions {
	// Caller has scoped these descriptors to one public response. A turn-owned
	// descriptor must still name this exact durable call, never its provider ID.
	const actions =
		call.providerManaged || call.consumedByOperationID
			? []
			: descriptors.filter(descriptor => descriptor.toolCallID === call.id);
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
