import type { SessionArtifactSelection } from '@/spec/session_base_core';
import type { WorkflowAdditionalInputValidation, WorkflowEntryInput, WorkflowSelectionRequest } from '@/spec/workflow';
import { UIWorkflowAdditionalInputState, UIWorkflowInputOrigin, UIWorkflowJSONType } from '@/spec/workflow';

interface WorkflowInputIssue {
	message: string;
	property?: string;
	incomplete: boolean;
}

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
	const result: Record<string, unknown> = isWorkflowInputRecord(value) ? structuredClone(value) : {};
	let cursor = result;

	for (const segment of path.slice(0, -1)) {
		const existing = Object.hasOwn(cursor, segment) ? cursor[segment] : undefined;
		if (isWorkflowInputRecord(existing)) {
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

function canonicalJSON(value: unknown): string | undefined {
	if (Array.isArray(value)) {
		const items = value.map(item => canonicalJSON(item));
		if (items.some(item => item === undefined)) {
			return undefined;
		}
		return `[${items.join(',')}]`;
	}

	if (isWorkflowInputRecord(value)) {
		const entries: string[] = [];

		for (const key of Object.keys(value).toSorted()) {
			const serialized = canonicalJSON(value[key]);
			if (serialized === undefined) {
				return undefined;
			}

			entries.push(`${JSON.stringify(key)}:${serialized}`);
		}

		return `{${entries.join(',')}}`;
	}

	return JSON.stringify(value);
}

function matchesType(value: unknown, type: string): boolean {
	switch (type as UIWorkflowJSONType) {
		case UIWorkflowJSONType.Object:
			return isWorkflowInputRecord(value);
		case UIWorkflowJSONType.Array:
			return Array.isArray(value);
		case UIWorkflowJSONType.String:
			return typeof value === 'string';
		case UIWorkflowJSONType.Number:
			return typeof value === 'number' && Number.isFinite(value);
		case UIWorkflowJSONType.Integer:
			return typeof value === 'number' && Number.isSafeInteger(value);
		case UIWorkflowJSONType.Boolean:
			return typeof value === 'boolean';
		case UIWorkflowJSONType.Null:
			return value === null;
		default:
			// Unknown schema vocabulary remains backend-owned.
			return true;
	}
}

function schemaIssue(schema: unknown, value: unknown, path: string[] = [], depth = 0): WorkflowInputIssue | undefined {
	const property = path[0];
	const label = path.length > 0 ? path.join('.') : 'Additional input';
	const issue = (message: string, incomplete = false): WorkflowInputIssue => ({
		message,
		property,
		incomplete,
	});

	if (depth > 32) {
		return issue('Additional input exceeds the supported nesting depth.');
	}
	if (schema === false) {
		return issue(`${label} is not accepted by this Workflow.`);
	}
	if (!isWorkflowInputRecord(schema)) {
		return undefined;
	}

	const types =
		typeof schema.type === 'string'
			? [schema.type]
			: Array.isArray(schema.type)
				? schema.type.filter((type): type is string => typeof type === 'string')
				: [];
	if (types.length > 0 && !types.some(type => matchesType(value, type))) {
		return issue(`${label} has the wrong value type.`);
	}
	if (Array.isArray(schema.enum) && !schema.enum.some(candidate => canonicalJSON(candidate) === canonicalJSON(value))) {
		return issue(`${label} must use one of its declared choices.`);
	}
	if (Object.hasOwn(schema, 'const') && canonicalJSON(schema.const) !== canonicalJSON(value)) {
		return issue(`${label} must use its declared value.`);
	}

	if (isWorkflowInputRecord(value)) {
		const required = Array.isArray(schema.required)
			? schema.required.filter((key): key is string => typeof key === 'string')
			: [];
		for (const key of required) {
			if (!Object.hasOwn(value, key) || value[key] === undefined) {
				return {
					message: `${[...path, key].join('.')} is required.`,
					property: property ?? key,
					incomplete: true,
				};
			}
		}

		if (isWorkflowInputRecord(schema.properties)) {
			for (const [key, childSchema] of Object.entries(schema.properties)) {
				if (!Object.hasOwn(value, key) || value[key] === undefined) {
					continue;
				}
				const childIssue = schemaIssue(childSchema, value[key], [...path, key], depth + 1);
				if (childIssue) {
					return childIssue;
				}
			}
		}
	}

	if (Array.isArray(value)) {
		if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
			return issue(`${label} needs at least ${schema.minItems} items.`, true);
		}
		if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
			return issue(`${label} permits at most ${schema.maxItems} items.`);
		}
		if (schema.items !== undefined && !Array.isArray(schema.items)) {
			for (const [index, child] of value.entries()) {
				const childIssue = schemaIssue(schema.items, child, [...path, String(index)], depth + 1);
				if (childIssue) {
					return childIssue;
				}
			}
		}
	}

	if (typeof value === 'string') {
		if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
			return issue(`${label} needs at least ${schema.minLength} characters.`, true);
		}
		if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
			return issue(`${label} permits at most ${schema.maxLength} characters.`);
		}
	}

	if (typeof value === 'number') {
		if (!Number.isFinite(value)) {
			return issue(`${label} must be a finite number.`);
		}
		if (typeof schema.minimum === 'number' && value < schema.minimum) {
			return issue(`${label} must be at least ${schema.minimum}.`);
		}
		if (typeof schema.maximum === 'number' && value > schema.maximum) {
			return issue(`${label} must be at most ${schema.maximum}.`);
		}
	}

	return undefined;
}

export function validateWorkflowAdditionalInput(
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

	const issue = schemaIssue(description.schema, value);
	if (issue) {
		return {
			state: issue.incomplete ? UIWorkflowAdditionalInputState.Incomplete : UIWorkflowAdditionalInputState.Invalid,
			error: issue.message,
			invalidProperty: issue.property,
		};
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
	const schema = description.schema;
	if (primaryProperty && isWorkflowInputRecord(schema) && isWorkflowInputRecord(schema.properties)) {
		return Object.keys(schema.properties).some(key => key !== primaryProperty);
	}
	return true;
}
