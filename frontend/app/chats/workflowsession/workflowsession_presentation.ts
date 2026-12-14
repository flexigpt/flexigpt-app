import type { WorkflowSelection } from '@/spec/session/workflow';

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
	fallbackTitle: 'Conversation',
	tabList: 'Conversation tabs',
	navigation: 'Conversation navigation',
	actions: 'Conversation actions',
	close: 'Close conversation',
	next: 'Next conversation',
	previous: 'Previous conversation',
	search: 'Search conversations',
	focusComposer: 'Focus composer',
	searchPlaceholder: 'Search conversations...',
	export: 'Export complete conversation',
	shortcuts: 'Conversation shortcuts',
	delete: 'Delete conversation',
	rename: 'Rename conversation',
	empty: 'Start a conversation to see it here',
} as const;

export function workflowSessionTitle(title?: string | null): string {
	const value = title?.trim();
	return value || workflowSessionLabels.fallbackTitle;
}

export function workflowSessionDeleteMessage(title?: string | null): string {
	return `Are you sure you want to delete "${workflowSessionTitle(title)}"? This action cannot be undone.`;
}

export function workflowSessionActionFailureMessage(): string {
	return `The ${workflowSessionLabels.singular.toLocaleLowerCase()} could not accept this action.`;
}

export function workflowSessionSubmissionFailureMessage(): string {
	return `The ${workflowSessionLabels.singular.toLocaleLowerCase()} could not accept this submission.`;
}

export function workflowSessionDisplayName(selection?: WorkflowSelection): string {
	// Do not expose an Artifact identifier when historical catalog enrichment
	// is unavailable. Omitted selection has the documented Base Workflow
	// meaning; an explicit unavailable selection remains a generic Workflow.
	return selection ? 'Workflow' : 'Base Workflow';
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
