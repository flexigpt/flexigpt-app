import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type { UIWorkflowAdditionalInputValidation } from '@/spec/session/ui_workflow';
import type { WorkflowEntryInput, WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { UIWorkflowAdditionalInputState, UIWorkflowInputOrigin } from '@/spec/session/ui_workflow';

import { getPropertiesFromJSONSchema } from '@/lib/jsonschema_utils';

export function isWorkflowInputRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function artifactSelectionValue(selection: SessionArtifactSelection): unknown[] {
	return [selection.rootID, selection.artifactID, selection.expectedRevision, selection.expectedDigest];
}

export function workflowSelectionKey(selection: WorkflowSelectionRequest | undefined): string {
	if (!selection) {
		return 'default';
	}

	return JSON.stringify([
		artifactSelectionValue(selection.workflow),
		Object.entries(selection.bindings ?? {})
			.toSorted(([left], [right]) => left.localeCompare(right))
			.map(([key, value]) => [key, artifactSelectionValue(value)]),
	]);
}

export function workflowInputJSON(value: unknown): string {
	return value === undefined ? '' : (JSON.stringify(value, null, 2) ?? '');
}

export function workflowPrimaryTextProperty(description: WorkflowEntryInput | undefined): string | undefined {
	const destination = description?.primaryTextDestination;
	if (!destination || destination === '$') {
		return undefined;
	}

	const path = destination.startsWith('$.') ? destination.slice(2) : destination;
	return path && !path.includes('.') ? path : undefined;
}

function isMessageOnlyWorkflowInput(description: WorkflowEntryInput | undefined): boolean {
	return description?.available === true && description.schema === true;
}

export function workflowDataForSubmission(description: WorkflowEntryInput | undefined, value: unknown): unknown {
	if (!description?.available || isMessageOnlyWorkflowInput(description)) {
		return undefined;
	}

	return value;
}

/**
 * This state is presentation-only. Backend preparation owns required-field,
 * schema, target, attachment, and semantic input admission.
 */
export function deriveWorkflowAdditionalInputState(
	description: WorkflowEntryInput | undefined,
	origin: UIWorkflowInputOrigin
): UIWorkflowAdditionalInputValidation {
	if (description?.available === false) {
		return {
			state: UIWorkflowAdditionalInputState.Unavailable,
			error: description.unavailableReason ?? 'This Workflow entry input is unavailable.',
		};
	}

	if (!description?.available || isMessageOnlyWorkflowInput(description)) {
		return { state: UIWorkflowAdditionalInputState.NotRequired };
	}

	return {
		state:
			origin === UIWorkflowInputOrigin.Default
				? UIWorkflowAdditionalInputState.Defaulted
				: origin === UIWorkflowInputOrigin.Edited
					? UIWorkflowAdditionalInputState.Edited
					: UIWorkflowAdditionalInputState.Optional,
	};
}

export function workflowHasAdditionalInput(description: WorkflowEntryInput | undefined): boolean {
	if (!description?.available || isMessageOnlyWorkflowInput(description)) {
		return false;
	}

	if (description.primaryTextDestination === '$') {
		return false;
	}

	const primaryProperty = workflowPrimaryTextProperty(description);
	const properties = getPropertiesFromJSONSchema(description.schema);
	if (primaryProperty && properties) {
		return Object.keys(properties).some(key => key !== primaryProperty);
	}
	return true;
}
