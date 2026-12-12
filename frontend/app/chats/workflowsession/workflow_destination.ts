import type { WorkflowDestinationRef } from '@/spec/session/workflow_base';
import { WorkflowDestinationKind } from '@/spec/session/workflow_base';

export function workflowDestinationKey(destination: WorkflowDestinationRef): string {
	if (destination.kind === WorkflowDestinationKind.Binding) {
		return `binding:${destination.bindingKey ?? ''}`;
	}

	return `call:${destination.callPath ?? ''}`;
}
