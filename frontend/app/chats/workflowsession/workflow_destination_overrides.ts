import type { WorkflowDestinationOverride, WorkflowDestinationRef } from '@/spec/session/workflow_base';
import { WorkflowDestinationKind, WorkflowDestinationOverrideState } from '@/spec/session/workflow_base';

export function workflowDestinationKey(destination: WorkflowDestinationRef): string {
	if (destination.kind === WorkflowDestinationKind.Binding) {
		return `binding:${destination.bindingKey ?? ''}`;
	}

	return `call:${destination.callPath ?? ''}`;
}

export function workflowDestinationOverrideFor(
	overrides: readonly WorkflowDestinationOverride[],
	destination: WorkflowDestinationRef
): WorkflowDestinationOverride | undefined {
	const key = workflowDestinationKey(destination);

	return overrides.find(override => workflowDestinationKey(override.destination) === key);
}

export function replaceWorkflowDestinationOverride(
	overrides: readonly WorkflowDestinationOverride[],
	next: WorkflowDestinationOverride
): WorkflowDestinationOverride[] {
	const key = workflowDestinationKey(next.destination);

	return [...overrides.filter(override => workflowDestinationKey(override.destination) !== key), next];
}

export function removeWorkflowDestinationOverride(
	overrides: readonly WorkflowDestinationOverride[],
	destination: WorkflowDestinationRef
): WorkflowDestinationOverride[] {
	const key = workflowDestinationKey(destination);

	return overrides.filter(override => workflowDestinationKey(override.destination) !== key);
}

export function clearWorkflowDestinationOverride(destination: WorkflowDestinationRef): WorkflowDestinationOverride {
	return {
		destination,
		state: WorkflowDestinationOverrideState.Clear,
	};
}
