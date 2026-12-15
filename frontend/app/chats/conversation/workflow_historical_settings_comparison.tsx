import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { ConversationMessage } from '@/appsdk/sessions/base';
import type { SessionArtifactPin, SessionArtifactSelection } from '@/appsdk/sessions/base_core';
import type { WorkflowEntryDescription, WorkflowExecution } from '@/appsdk/sessions/workflow';
import { WorkflowAttachmentDestinationKind } from '@/appsdk/sessions/workflow_base';

function workflowChanged(pin: SessionArtifactPin, current: SessionArtifactSelection): boolean {
	if (pin.rootID !== current.rootID || pin.artifactID !== current.artifactID) {
		return true;
	}

	if (current.expectedRevision !== undefined && current.expectedRevision !== pin.revision) {
		return true;
	}

	return current.expectedDigest !== undefined && current.expectedDigest !== pin.digest;
}

interface WorkflowHistoricalSettingsComparisonModalProps {
	isOpen: boolean;
	execution: WorkflowExecution;
	entry: WorkflowEntryDescription;
	sourceMessage?: ConversationMessage;
	onClose: () => void;
	onPrepareDraft: () => void;
}

export function WorkflowHistoricalSettingsComparisonModal({
	isOpen,
	execution,
	entry,
	sourceMessage,
	onClose,
	onPrepareDraft,
}: WorkflowHistoricalSettingsComparisonModalProps) {
	if (!isOpen || !execution.origin) {
		return null;
	}

	const origin = execution.origin;
	const changedWorkflow = workflowChanged(origin.workflow, entry.workflow.workflow);
	const unavailableBindings = Object.keys(origin.bindings ?? {}).flatMap(key => {
		const binding = entry.bindings.find(candidate => candidate.key === key);

		return binding ? [] : [key];
	});
	const unsupportedDestinations = (origin.invocation?.destinationOverrides ?? []).flatMap(override => {
		const supported = entry.destinations.some(
			destination =>
				destination.destination.kind === override.destination.kind &&
				destination.destination.callPath === override.destination.callPath &&
				destination.destination.bindingKey === override.destination.bindingKey
		);

		return supported ? [] : [override];
	});
	const hasSharedMessageAttachments = (sourceMessage?.attachments?.length ?? 0) > 0;
	const supportsSharedAttachments = entry.attachmentDestinations.some(
		destination => destination.kind === WorkflowAttachmentDestinationKind.SharedMessage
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
						{unavailableBindings.length === 0 && unsupportedDestinations.length === 0 ? (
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
					<button type="button" className="btn btn-primary rounded-xl" onClick={onPrepareDraft}>
						Prepare new execution draft
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
