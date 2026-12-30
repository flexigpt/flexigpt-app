import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';

import type { SessionArtifactSelection } from '@/appsdk/sessions/spec/base_core';
import type { WorkflowEntryDescription, WorkflowExecutionReuseDraft } from '@/appsdk/sessions/spec/workflow';
import { WorkflowAttachmentDestinationKind } from '@/appsdk/sessions/spec/workflow_base';

function workflowChanged(captured: SessionArtifactSelection, current: SessionArtifactSelection): boolean {
	if (captured.rootID !== current.rootID || captured.artifactID !== current.artifactID) {
		return true;
	}

	if (
		captured.expectedRevision !== undefined &&
		current.expectedRevision !== undefined &&
		captured.expectedRevision !== current.expectedRevision
	) {
		return true;
	}

	return (
		captured.expectedDigest !== undefined &&
		current.expectedDigest !== undefined &&
		captured.expectedDigest !== current.expectedDigest
	);
}

interface WorkflowHistoricalSettingsComparisonModalProps {
	isOpen: boolean;
	draft: WorkflowExecutionReuseDraft;
	entry: WorkflowEntryDescription;
	onClose: () => void;
	onPrepareDraft: () => void;
}

export function WorkflowHistoricalSettingsComparisonModal({
	isOpen,
	draft,
	entry,
	onClose,
	onPrepareDraft,
}: WorkflowHistoricalSettingsComparisonModalProps) {
	if (!isOpen) {
		return null;
	}

	const changedWorkflow = workflowChanged(draft.workflow.workflow, entry.workflow.workflow);
	const unavailableBindings = Object.keys(draft.workflow.bindings ?? {}).flatMap(key => {
		const binding = entry.bindings.find(candidate => candidate.key === key);

		return binding ? [] : [key];
	});
	const unsupportedDestinations = (draft.destinationOverrides ?? []).flatMap(override => {
		const supported = entry.destinations.some(
			destination =>
				destination.destination.kind === override.destination.kind &&
				destination.destination.callPath === override.destination.callPath &&
				destination.destination.bindingKey === override.destination.bindingKey
		);

		return supported ? [] : [override];
	});
	const hasSharedMessageAttachments = (draft.sharedMessage?.attachments?.length ?? 0) > 0;
	const supportsSharedAttachments = entry.attachmentDestinations.some(
		destination => destination.kind === WorkflowAttachmentDestinationKind.SharedMessage
	);
	const unavailableAttachmentDestinations = (draft.workflowAttachments ?? []).flatMap(item =>
		entry.attachmentDestinations.some(destination => destination.key === item.destination) ? [] : [item.destination]
	);

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[80vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Review historical execution settings"
					description="A new execution is prepared from captured input. Historical work remains unchanged."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					{!draft.available ? (
						<section className="border-warning/30 bg-warning/10 rounded-xl border p-3 text-sm">
							<h2 className="font-medium">Reuse is unavailable</h2>
							<p className="text-base-content/70 mt-1 text-xs">
								{draft.unavailableReason || 'The backend cannot prove that this execution can be reused safely.'}
							</p>
						</section>
					) : null}
					<section className="border-base-content/10 bg-base-100 rounded-xl border p-3 text-sm">
						<h2 className="font-medium">Workflow definition</h2>
						<p className="text-base-content/70 mt-1 text-xs">
							{changedWorkflow
								? 'The currently selected Workflow definition differs from the definition captured by this execution.'
								: 'The current Workflow definition matches the captured Workflow identity.'}
						</p>
					</section>

					<section className="border-base-content/10 bg-base-100 rounded-xl border p-3 text-sm">
						<h2 className="font-medium">Bindings and destinations</h2>
						{unavailableBindings.length === 0 &&
						unsupportedDestinations.length === 0 &&
						unavailableAttachmentDestinations.length === 0 ? (
							<p className="text-base-content/70 mt-1 text-xs">
								Captured binding names and destination paths are available in the current entry description.
							</p>
						) : (
							<ul className="text-warning mt-2 list-disc space-y-1 pl-5 text-xs">
								{unavailableBindings.length > 0 ? (
									<li>
										{unavailableBindings.length} captured binding
										{unavailableBindings.length === 1 ? ' is' : 's are'} no longer declared.
									</li>
								) : null}
								{unsupportedDestinations.length > 0 ? (
									<li>
										{unsupportedDestinations.length} captured destination
										{unsupportedDestinations.length === 1 ? ' is' : 's are'} no longer declared.
									</li>
								) : null}
								{unavailableAttachmentDestinations.length > 0 ? (
									<li>
										{unavailableAttachmentDestinations.length} captured workflow-data attachment destination
										{unavailableAttachmentDestinations.length === 1 ? ' is' : 's are'} no longer declared.
									</li>
								) : null}
							</ul>
						)}
					</section>

					{hasSharedMessageAttachments ? (
						<section className="border-base-content/10 bg-base-100 rounded-xl border p-3 text-sm">
							<h2 className="font-medium">Captured attachments</h2>
							<p className="text-base-content/70 mt-1 text-xs">
								{supportsSharedAttachments
									? 'Captured message attachments remain available to the new execution.'
									: 'The current Workflow entry does not declare a shared-message attachment destination. Review attachment routing before submission.'}
							</p>
						</section>
					) : null}

					<p className="text-base-content/60 text-xs">
						The next screen opens an editable draft. Backend admission remains authoritative for changed Artifacts,
						target compatibility, context support, and limits.
					</p>
				</div>

				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose}>
						Cancel
					</button>
					<button
						type="button"
						className="btn btn-primary rounded-xl"
						onClick={onPrepareDraft}
						disabled={!draft.available}
					>
						Prepare new execution draft
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
