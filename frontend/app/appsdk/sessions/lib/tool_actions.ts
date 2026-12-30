import type { SessionToolCall, TurnWait } from '@/appsdk/sessions/spec/base_tool';
import type { WorkflowActionDescriptor } from '@/appsdk/sessions/spec/workflow';
import { SessionToolBindingKind, SessionToolCallState as State } from '@/appsdk/sessions/spec/base_tool';
import { WorkflowActionKind } from '@/appsdk/sessions/spec/workflow';

import type { UISessionToolCallActions } from '@/appsdk/tools/spec/ui_tool';

export function isProviderCall(call: SessionToolCall): boolean {
	return call.providerManaged === true || call.binding?.kind === SessionToolBindingKind.Provider;
}

export function linksCall(wait: TurnWait, call: SessionToolCall): boolean {
	return wait.toolCallID === call.id || call.waitID === wait.id;
}

export function needsActionInput(schema: unknown): boolean {
	return schema !== undefined && schema !== null && schema !== false;
}

export function sessionToolCallActions(
	call: SessionToolCall,
	descriptors: readonly WorkflowActionDescriptor[]
): UISessionToolCallActions {
	const available = (kind: WorkflowActionKind) =>
		!isProviderCall(call) &&
		!call.consumedByOperationID &&
		descriptors.some(
			a => a.toolCallID === call.id && a.kind === kind && a.available && !needsActionInput(a.inputSchema)
		);

	return {
		canExecute:
			![
				State.Running,
				State.ExecutionQueued,
				State.Resolved,
				State.Observed,
				State.Cancelled,
				State.Failed,
				State.Uncertain,
				State.Blocked,
			].includes(call.state) && available(WorkflowActionKind.ExecuteToolCall),
		canRetry: available(WorkflowActionKind.RetryToolCall),
		canSkip: available(WorkflowActionKind.SkipToolCall),
		canUseError: available(WorkflowActionKind.CompleteToolAsError),
	};
}
