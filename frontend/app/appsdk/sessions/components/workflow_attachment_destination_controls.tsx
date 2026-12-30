import type { AttachmentDraftItem, AttachmentHandle } from '@/appsdk/contexts/spec/attachment';

import type { WorkflowEntryAttachmentDestination } from '@/appsdk/sessions/spec/workflow_base';
import { WorkflowAttachmentDestinationKind } from '@/appsdk/sessions/spec/workflow_base';
import {
	defaultWorkflowAttachmentDestination,
	workflowAttachmentHandleKey,
	workflowAttachmentSourceKey,
} from '@/appsdk/sessions/lib/workflow_attachment_routing';

interface WorkflowAttachmentDestinationControlsProps {
	attachments: AttachmentDraftItem[];
	attachmentHandles: AttachmentHandle[];
	destinations: WorkflowEntryAttachmentDestination[];
	destinationByAttachmentKey: Readonly<Record<string, string>>;
	disabled: boolean;
	onChange?: (attachmentKey: string, destination: string) => void;
}

function workflowAttachmentDestinationLabel(destination: WorkflowEntryAttachmentDestination): string {
	if (destination.displayName.trim()) {
		return destination.displayName;
	}

	return destination.kind === WorkflowAttachmentDestinationKind.SharedMessage ? 'Shared message' : 'Workflow input';
}

/**
 * Generic Session Workflow routing control.
 *
 * This component is intentionally separate from the contexts-domain picker.
 * It is useful to any application that exposes Workflow attachment routing.
 */
export function WorkflowAttachmentDestinationControls({
	attachments,
	attachmentHandles,
	destinations,
	destinationByAttachmentKey,
	disabled,
	onChange,
}: WorkflowAttachmentDestinationControlsProps) {
	const supportsWorkflowData = destinations.some(
		destination => destination.kind === WorkflowAttachmentDestinationKind.WorkflowData
	);

	if (!onChange) {
		return null;
	}

	const defaultDestination = defaultWorkflowAttachmentDestination(destinations);

	const routedItems = [
		...attachments.map(attachment => ({
			key: workflowAttachmentSourceKey(attachment),
			label: attachment.label?.trim() || 'Attachment',
		})),
		...attachmentHandles.map(handle => ({
			key: workflowAttachmentHandleKey(handle),
			label: handle.label?.trim() || 'Captured attachment',
		})),
	];

	const unavailableRouteCount = routedItems.filter(item => {
		const selected = destinationByAttachmentKey[item.key];
		return selected !== undefined && !destinations.some(destination => destination.key === selected);
	}).length;

	if ((!supportsWorkflowData && unavailableRouteCount === 0) || routedItems.length === 0) {
		return null;
	}

	return (
		<section className="border-base-content/10 bg-base-100 mt-2 space-y-2 rounded-xl border p-2">
			<div>
				<div className="text-xs font-medium">Attachment destinations</div>

				{unavailableRouteCount > 0 ? (
					<p className="text-warning mt-1 text-[11px]">
						{unavailableRouteCount} attachment destination{unavailableRouteCount === 1 ? '' : 's'} no longer belongs to
						the selected Workflow. Choose a listed destination before submission.
					</p>
				) : (
					<p className="text-base-content/60 mt-1 text-[11px]">
						Shared message input is the normal destination. Workflow-data destinations are captured with the next
						execution.
					</p>
				)}
			</div>

			{routedItems.map(item => {
				const selected = destinationByAttachmentKey[item.key] ?? defaultDestination ?? '';
				const knownSelection = destinations.some(destination => destination.key === selected);

				return (
					<label key={item.key} className="flex min-w-0 items-center gap-2">
						<span className="min-w-0 flex-1 truncate text-xs">{item.label}</span>

						<select
							data-disable-app-shortcuts="true"
							className="select select-xs max-w-48 rounded-lg"
							value={selected}
							disabled={disabled}
							onChange={event => {
								onChange(item.key, event.currentTarget.value);
							}}
						>
							{selected && !knownSelection ? <option value={selected}>Unavailable destination</option> : null}

							{destinations.map(destination => (
								<option key={destination.key} value={destination.key}>
									{workflowAttachmentDestinationLabel(destination)}
								</option>
							))}
						</select>
					</label>
				);
			})}
		</section>
	);
}
