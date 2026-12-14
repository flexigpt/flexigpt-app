import type { SessionInvocationDefaultsOverride } from '@/spec/session/base';
import type { SessionID } from '@/spec/session/base_core';
import type {
	WorkflowDestinationOverride,
	WorkflowEntryDestination,
	WorkflowSelectionRequest,
} from '@/spec/session/workflow_base';
import { WorkflowBindingTargetFamily } from '@/spec/session/workflow_base';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { WorkflowDestinationPreferencesModal } from '@/chats/workflowsession/workflow_destination_preferences_modal';
import { WorkflowLimitsModal } from '@/chats/workflowsession/workflow_limits_modal';
import { WorkflowParticipantTargetsModal } from '@/chats/workflowsession/workflow_participant_targets_modal';

interface WorkflowAdvancedSettingsModalProps {
	isOpen: boolean;
	onClose: () => void;
	workflowDraft: WorkflowSessionDraft;
	sessionID?: SessionID;
	rememberForConversation: boolean;
	onRememberForConversationChange: (value: boolean) => void;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	onPersistDestinationPreferences?: (
		selection: WorkflowSelectionRequest,
		overrides: WorkflowDestinationOverride[]
	) => Promise<boolean>;
	onCaptureDestinationConfiguration?: () => Promise<SessionInvocationDefaultsOverride | undefined>;
	onEditDestinationConfiguration?: (destination: WorkflowEntryDestination) => Promise<void>;
	disabled?: boolean;
}

export function WorkflowAdvancedSettingsModal({
	isOpen,
	onClose,
	workflowDraft,
	sessionID,
	rememberForConversation,
	onRememberForConversationChange,
	onSelectWorkflow,
	onPersistDestinationPreferences,
	onCaptureDestinationConfiguration,
	onEditDestinationConfiguration,
	disabled = false,
}: WorkflowAdvancedSettingsModalProps) {
	if (!isOpen) {
		return null;
	}

	const participantCount =
		workflowDraft.entry?.bindings.filter(binding => binding.targetFamily !== WorkflowBindingTargetFamily.Agent)
			.length ?? 0;
	const hasStepChoices = (workflowDraft.entry?.destinations.length ?? 0) > 0;

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Workflow settings"
					description="Choose optional settings for the next run."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
					<fieldset disabled={disabled} className="space-y-5 border-0 p-0">
						<div className="border-base-content/10 bg-base-100 flex cursor-pointer items-start gap-3 rounded-xl border p-3">
							<input
								type="checkbox"
								className="checkbox checkbox-sm mt-0.5"
								checked={rememberForConversation}
								onChange={event => {
									onRememberForConversationChange(event.currentTarget.checked);
								}}
							/>
							<span>
								<span className="block text-sm font-medium">Remember these choices for this conversation</span>
								<span className="text-base-content/60 mt-1 block text-xs">
									When disabled, these choices apply only to the next run.
								</span>
							</span>
						</div>

						{participantCount > 0 ? (
							<WorkflowParticipantTargetsModal
								isOpen
								embedded
								sessionID={sessionID}
								draft={workflowDraft}
								onSelectWorkflow={onSelectWorkflow}
								excludeAgentBindings
								onClose={onClose}
							/>
						) : null}

						{hasStepChoices ? (
							<WorkflowDestinationPreferencesModal
								isOpen
								embedded
								sessionID={sessionID}
								draft={workflowDraft}
								onPersist={onPersistDestinationPreferences}
								onCaptureConfiguration={onCaptureDestinationConfiguration}
								onEditConfiguration={onEditDestinationConfiguration}
								onClose={onClose}
							/>
						) : null}

						<WorkflowLimitsModal
							isOpen
							embedded
							value={workflowDraft.limits}
							onChange={workflowDraft.setLimits}
							onClose={onClose}
						/>
					</fieldset>
				</div>

				<ModalActions>
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
