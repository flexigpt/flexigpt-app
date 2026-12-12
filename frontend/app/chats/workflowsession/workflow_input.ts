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

/**
 * Serializes an explicitly declared composer destination.
 * Schema defaults, validity, and admission remain backend-owned.
 */
export function workflowDataForSubmission(
	description: WorkflowEntryInput | undefined,
	value: unknown,
	text?: string
): unknown {
	if (text === undefined || !description?.primaryTextDestination) {
		return value;
	}

	if (description.primaryTextDestination === '$') {
		return text;
	}

	const property = workflowPrimaryTextProperty(description);
	if (!property) {
		return value;
	}

	return {
		...(isWorkflowInputRecord(value) ? value : {}),
		[property]: text,
	};
}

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

	if (!description) {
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
	if (!description || !description.available || description.primaryTextDestination === '$') {
		return false;
	}

	const primaryProperty = workflowPrimaryTextProperty(description);
	const properties = getPropertiesFromJSONSchema(description.schema);
	return primaryProperty && properties ? Object.keys(properties).some(key => key !== primaryProperty) : true;
}
