import type { AttachmentHandle } from '@/appsdk/contexts/attachment';
import type { UIAttachment } from '@/appsdk/sessions/ui_conversation';
import type {
	WorkflowAttachmentSubmissionInput,
	WorkflowEntryAttachmentDestination,
} from '@/appsdk/sessions/workflow_base';
import { WorkflowAttachmentDestinationKind } from '@/appsdk/sessions/workflow_base';
import { attachmentHandleKey, attachmentIdentityKey } from '@/chats/composer/attachments/attachment_presentation';
import { sessionAttachmentReferencesFromAttachments } from '@/chats/composer/workflows/session_attachment_input';

export type WorkflowAttachmentDestinationByAttachmentKey = Readonly<Record<string, string>>;

export interface WorkflowAttachmentRoutingResult {
	sharedSourceAttachments: UIAttachment[];
	sharedAttachmentHandles: AttachmentHandle[];
	workflowAttachments: WorkflowAttachmentSubmissionInput[];
}

export function workflowAttachmentSourceKey(attachment: UIAttachment): string {
	return `source:${attachmentIdentityKey(attachment)}`;
}

export function workflowAttachmentHandleKey(handle: AttachmentHandle): string {
	return `handle:${attachmentHandleKey(handle)}`;
}

export function defaultWorkflowAttachmentDestination(
	destinations: readonly WorkflowEntryAttachmentDestination[] | undefined
): string | undefined {
	const available = destinations ?? [];

	return (
		available.find(destination => destination.kind === WorkflowAttachmentDestinationKind.SharedMessage)?.key ??
		available.find(destination => destination.default)?.key
	);
}

function isSharedMessageDestination(
	destinationKey: string,
	destinations: readonly WorkflowEntryAttachmentDestination[]
): boolean {
	return destinations.some(
		destination =>
			destination.key === destinationKey && destination.kind === WorkflowAttachmentDestinationKind.SharedMessage
	);
}

function appendWorkflowAttachmentReferences(
	grouped: Map<string, WorkflowAttachmentSubmissionInput>,
	destination: string,
	attachments: UIAttachment[]
): void {
	if (attachments.length === 0) {
		return;
	}

	const existing = grouped.get(destination);

	grouped.set(destination, {
		destination,
		attachments: existing?.attachments ?? [],
		attachmentReferences: [
			...(existing?.attachmentReferences ?? []),
			...sessionAttachmentReferencesFromAttachments(attachments),
		],
	});
}

function appendWorkflowAttachmentHandles(
	grouped: Map<string, WorkflowAttachmentSubmissionInput>,
	destination: string,
	attachments: AttachmentHandle[]
): void {
	if (attachments.length === 0) {
		return;
	}

	const existing = grouped.get(destination);

	grouped.set(destination, {
		destination,
		attachments: [...(existing?.attachments ?? []), ...attachments],
		attachmentReferences: existing?.attachmentReferences ?? [],
	});
}

/**
 * Separates the standard shared-message attachment channel from declared
 * Workflow-data attachment channels. The backend remains responsible for
 * cardinality, mode, capture, and destination admission.
 */
export function workflowAttachmentInputsFromComposer(args: {
	sourceAttachments: UIAttachment[];
	attachmentHandles: AttachmentHandle[];
	destinations?: readonly WorkflowEntryAttachmentDestination[];
	destinationByAttachmentKey: WorkflowAttachmentDestinationByAttachmentKey;
}): WorkflowAttachmentRoutingResult {
	const destinations = args.destinations ?? [];

	if (destinations.length === 0) {
		return {
			sharedSourceAttachments: args.sourceAttachments,
			sharedAttachmentHandles: args.attachmentHandles,
			workflowAttachments: [],
		};
	}

	const defaultDestination = defaultWorkflowAttachmentDestination(destinations);
	const sharedSourceAttachments: UIAttachment[] = [];
	const sharedAttachmentHandles: AttachmentHandle[] = [];
	const groupedWorkflowAttachments = new Map<string, WorkflowAttachmentSubmissionInput>();

	for (const attachment of args.sourceAttachments) {
		const destination = args.destinationByAttachmentKey[workflowAttachmentSourceKey(attachment)] ?? defaultDestination;

		if (!destination || isSharedMessageDestination(destination, destinations)) {
			sharedSourceAttachments.push(attachment);
			continue;
		}

		appendWorkflowAttachmentReferences(groupedWorkflowAttachments, destination, [attachment]);
	}

	for (const handle of args.attachmentHandles) {
		const destination = args.destinationByAttachmentKey[workflowAttachmentHandleKey(handle)] ?? defaultDestination;

		if (!destination || isSharedMessageDestination(destination, destinations)) {
			sharedAttachmentHandles.push(handle);
			continue;
		}

		appendWorkflowAttachmentHandles(groupedWorkflowAttachments, destination, [handle]);
	}

	return {
		sharedSourceAttachments,
		sharedAttachmentHandles,
		workflowAttachments: [...groupedWorkflowAttachments.values()].map(value => ({
			destination: value.destination,
			...(value.attachments?.length ? { attachments: value.attachments } : {}),
			...(value.attachmentReferences?.length ? { attachmentReferences: value.attachmentReferences } : {}),
		})),
	};
}
