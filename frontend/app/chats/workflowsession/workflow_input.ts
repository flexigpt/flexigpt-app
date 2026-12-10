import type { SessionArtifactSelection } from '@/spec/session_base_core';
import type { WorkflowAdditionalInputValidation, WorkflowEntryInput, WorkflowSelectionRequest } from '@/spec/workflow';
import { UIWorkflowAdditionalInputState, UIWorkflowInputOrigin } from '@/spec/workflow';

import { getPropertiesFromJSONSchema, isJSONObject } from '@/lib/jsonschema_utils';

const UNSAFE_PATH_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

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

function primaryTextPath(destination: string): string[] {
	const path = destination.startsWith('$.') ? destination.slice(2) : destination;
	const segments = path.split('.');

	if (segments.length === 0 || segments.some(segment => !segment || UNSAFE_PATH_SEGMENTS.has(segment))) {
		throw new Error('The Workflow declares an unsupported primary-text destination.');
	}

	return segments;
}

export function workflowPrimaryTextProperty(description: WorkflowEntryInput | undefined): string | undefined {
	const destination = description?.primaryTextDestination;
	if (!destination || destination === '$') {
		return undefined;
	}

	try {
		const path = primaryTextPath(destination);
		return path.length === 1 ? path[0] : undefined;
	} catch {
		return undefined;
	}
}

export function workflowInputWithPrimaryText(
	description: WorkflowEntryInput | undefined,
	value: unknown,
	messageText: string
): unknown {
	if (!description?.available) {
		return undefined;
	}

	const destination = description.primaryTextDestination;
	if (!destination || messageText.length === 0) {
		return value;
	}
	if (destination === '$') {
		return messageText;
	}

	const path = primaryTextPath(destination);
	const result: Record<string, unknown> = isJSONObject(value) ? { ...value } : {};
	let cursor = result;

	for (const segment of path.slice(0, -1)) {
		const existing = Object.hasOwn(cursor, segment) ? cursor[segment] : undefined;
		if (isJSONObject(existing)) {
			cursor = existing;
		} else {
			const child: Record<string, unknown> = {};
			cursor[segment] = child;
			cursor = child;
		}
	}

	const finalSegment = path.at(-1);
	if (finalSegment !== undefined) {
		cursor[finalSegment] = messageText;
	}
	return result;
}

/**
 * This state is only for Composer presentation. Backend preparation remains
 * authoritative for semantic JSON Schema admission.
 */
export function deriveWorkflowAdditionalInputState(
	description: WorkflowEntryInput | undefined,
	value: unknown,
	origin: UIWorkflowInputOrigin,
	parseError?: string
): WorkflowAdditionalInputValidation {
	if (parseError) {
		return {
			state: UIWorkflowAdditionalInputState.Invalid,
			error: parseError,
		};
	}
	if (!description?.available) {
		return { state: UIWorkflowAdditionalInputState.NotRequired };
	}
	if (value === undefined) {
		return description.required
			? {
					state: UIWorkflowAdditionalInputState.Incomplete,
					error: 'Additional input is required.',
				}
			: { state: UIWorkflowAdditionalInputState.Optional };
	}

	return {
		state:
			origin === UIWorkflowInputOrigin.Edited
				? UIWorkflowAdditionalInputState.Edited
				: UIWorkflowAdditionalInputState.Defaulted,
	};
}

export function workflowHasAdditionalInput(description: WorkflowEntryInput | undefined): boolean {
	if (!description?.available) {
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
