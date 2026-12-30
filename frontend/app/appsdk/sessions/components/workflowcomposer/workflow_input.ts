import { getPropertiesFromJSONSchema, jsonPointerValue, withJSONPointerValue } from '@/appsdk/app/lib/jsonschema_utils';

import type { UIWorkflowAdditionalInputValidation } from '@/appsdk/sessions/spec/ui_workflow';
import type { WorkflowEntryInput } from '@/appsdk/sessions/spec/workflow_base';
import { UIWorkflowAdditionalInputState, UIWorkflowInputOrigin } from '@/appsdk/sessions/spec/ui_workflow';

export function workflowInputJSON(value: unknown): string {
	return value === undefined ? '' : (JSON.stringify(value, null, 2) ?? '');
}

function declaredPrimaryTextDestination(description: WorkflowEntryInput | undefined): string | undefined {
	return description?.primaryTextDestination ?? undefined;
}

export function workflowHasPrimaryTextDestination(description: WorkflowEntryInput | undefined): boolean {
	return declaredPrimaryTextDestination(description) !== undefined;
}

/**
 * Reads composer text from the declared Workflow business-input destination.
 *
 * This is used only for restoring an accepted edit draft. Submission still
 * uses `workflowDataForSubmission`, which remains the single write path.
 */
export function workflowPrimaryTextFromData(
	description: WorkflowEntryInput | undefined,
	value: unknown
): string | undefined {
	const destination = declaredPrimaryTextDestination(description);
	if (destination === undefined) {
		return undefined;
	}

	if (destination === '') {
		return typeof value === 'string' ? value : undefined;
	}

	const candidate = jsonPointerValue(value, destination);
	return typeof candidate === 'string' ? candidate : undefined;
}

/**
 * The backend supplies and validates the destination.
 * This function serializes composer text without resolving Workflow semantics.
 */
export function workflowDataForSubmission(
	description: WorkflowEntryInput | undefined,
	value: unknown,
	text?: string
): unknown {
	const destination = declaredPrimaryTextDestination(description);

	return text === undefined || destination === undefined ? value : withJSONPointerValue(value, destination, text);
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

	const primary = declaredPrimaryTextDestination(description);
	const hasEditableField = (schema: unknown, path: string): boolean => {
		if (path === primary) {
			return false;
		}

		const properties = getPropertiesFromJSONSchema(schema);
		if (!properties) {
			return true;
		}

		const entries = Object.entries(properties);
		if (entries.length === 0) {
			return true;
		}

		return entries.some(([key, property]) => {
			const propertyPath = `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
			return hasEditableField(property, propertyPath);
		});
	};

	return hasEditableField(description.schema, '');
}
