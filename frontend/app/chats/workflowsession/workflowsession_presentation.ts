import type { WorkflowSessionSelection } from '@/spec/workflowsession';

/**
 * Central user-facing Session terminology.
 *
 * Application lifecycle code continues to use Session, Execution, and Turn.
 * This module controls only product wording.
 */
export const workflowSessionLabels = {
	singular: 'Conversation',
	plural: 'Conversations',
	new: 'New conversation',
	searchPlaceholder: 'Search conversations...',
	export: 'Export complete conversation',
	delete: 'Delete conversation',
	rename: 'Rename conversation',
	empty: 'Start a conversation to see it here',
} as const;

export function workflowSessionDisplayName(selection?: WorkflowSessionSelection): string {
	const displayName = selection?.displayName?.trim();

	if (displayName) {
		return displayName;
	}

	// Do not expose an Artifact identifier when historical catalog enrichment
	// is unavailable. Omitted selection has the documented Base Workflow
	// meaning; an explicit unavailable selection remains a generic Workflow.
	return selection ? 'Workflow' : 'Base Workflow';
}

export function workflowSessionDescription(selection?: WorkflowSessionSelection): string | undefined {
	const description = selection?.description?.trim();

	return description || undefined;
}

export function humanizeWorkflowState(value: string | undefined): string {
	if (!value?.trim()) {
		return 'Pending';
	}

	return value
		.replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replaceAll(/[-_]/g, ' ')
		.replaceAll(/\b\w/g, character => character.toUpperCase());
}

/**
 * Preserve canonical JSON semantics. In particular, false, zero, null,
 * empty strings, and empty collections are valid Workflow results.
 */
export function formatWorkflowCanonicalValue(value: unknown): string {
	if (value === undefined) {
		return 'No result was published.';
	}

	if (value === null) {
		return 'null';
	}

	if (typeof value === 'string') {
		return value;
	}

	if (typeof value === 'number' || typeof value === 'boolean') {
		return String(value);
	}

	try {
		const serialized = JSON.stringify(value, null, 2);

		return serialized === undefined ? 'No result was published.' : serialized;
	} catch {
		return 'The result is not available for display.';
	}
}
