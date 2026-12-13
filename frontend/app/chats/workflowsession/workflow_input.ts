import type { UIWorkflowAdditionalInputValidation } from '@/spec/session/ui_workflow';
import type { WorkflowEntryInput } from '@/spec/session/workflow_base';
import { UIWorkflowAdditionalInputState, UIWorkflowInputOrigin } from '@/spec/session/ui_workflow';

import { getPropertiesFromJSONSchema } from '@/lib/jsonschema_utils';

export function isWorkflowInputRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function workflowInputJSON(value: unknown): string {
	return value === undefined ? '' : (JSON.stringify(value, null, 2) ?? '');
}

function declaredPrimaryTextDestination(description: WorkflowEntryInput | undefined): string | undefined {
	const destination = description?.primaryTextDestination;

	return destination === null || destination === undefined ? undefined : destination;
}

function jsonPointerSegments(pointer: string): string[] | undefined {
	if (pointer === '') {
		return [];
	}

	if (!pointer.startsWith('/')) {
		return undefined;
	}

	return pointer
		.slice(1)
		.split('/')
		.map(segment => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
}

export function workflowHasPrimaryTextDestination(description: WorkflowEntryInput | undefined): boolean {
	return declaredPrimaryTextDestination(description) !== undefined;
}

export function workflowPrimaryTextProperty(description: WorkflowEntryInput | undefined): string | undefined {
	const destination = declaredPrimaryTextDestination(description);
	const segments = destination === undefined ? undefined : jsonPointerSegments(destination);

	if (!segments || segments.length !== 1) {
		return undefined;
	}

	return segments[0];
}

function withPrimaryTextAtPointer(value: unknown, segments: string[], text: string): unknown {
	if (segments.length === 0) {
		return text;
	}

	const root: Record<string, unknown> = isWorkflowInputRecord(value) ? { ...value } : {};
	let cursor = root;

	for (const segment of segments.slice(0, -1)) {
		const existing = cursor[segment];
		const next = isWorkflowInputRecord(existing) ? { ...existing } : {};

		cursor[segment] = next;
		cursor = next;
	}

	const finalSegment = segments.at(-1);
	if (finalSegment === undefined) {
		return text;
	}

	cursor[finalSegment] = text;
	return root;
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
	const destination = declaredPrimaryTextDestination(description);

	if (text === undefined || destination === undefined) {
		return value;
	}

	const segments = jsonPointerSegments(destination);
	if (!segments) {
		return value;
	}

	return withPrimaryTextAtPointer(value, segments, text);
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
	if (!description || !description.available || description.schema === true) {
		return false;
	}

	const destination = declaredPrimaryTextDestination(description);
	if (destination === '') {
		return false;
	}

	const primaryProperty = workflowPrimaryTextProperty(description);
	const properties = getPropertiesFromJSONSchema(description.schema);

	if (!properties) {
		return true;
	}

	return primaryProperty === undefined || Object.keys(properties).some(key => key !== primaryProperty);
}
