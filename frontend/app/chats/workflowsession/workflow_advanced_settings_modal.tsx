import { FiGitBranch, FiLayers, FiSliders } from 'react-icons/fi';

import { WorkflowBindingTargetFamily } from '@/spec/session/workflow_base';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';

interface WorkflowAdvancedSettingsModalProps {
	isOpen: boolean;
	onClose: () => void;
	workflowDraft: WorkflowSessionDraft;
	rememberForConversation: boolean;
	onRememberForConversationChange: (value: boolean) => void;
	onOpenParticipants: () => void;
	onOpenStepSettings: () => void;
	onOpenLimits: () => void;
	disabled?: boolean;
}

export function WorkflowAdvancedSettingsModal({
	isOpen,
	onClose,
	workflowDraft,
	rememberForConversation,
	onRememberForConversationChange,
	onOpenParticipants,
	onOpenStepSettings,
	onOpenLimits,
	disabled = false,
}: WorkflowAdvancedSettingsModalProps) {
	if (!isOpen) {
		return null;
	}

	const workflowName = workflowDraft.selectedOption?.displayName || 'Current workflow';
	const participantCount =
		workflowDraft.entry?.bindings.filter(binding => binding.targetFamily !== WorkflowBindingTargetFamily.Agent)
			.length ?? 0;
	const stepCount = workflowDraft.entry?.destinations.length ?? 0;

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Advanced workflow settings"
					description={`Adjust optional settings for ${workflowName}. Most runs can use the current choices.`}
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
					<fieldset disabled={disabled} className="space-y-5 border-0 p-0">
						<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<div className="flex items-center gap-2">
								<FiGitBranch size={15} aria-hidden="true" />
								<h2 className="text-sm font-medium">Workflow options</h2>
							</div>

							<div className="flex flex-wrap gap-2">
								<button
									type="button"
									className="btn btn-ghost btn-sm rounded-xl"
									disabled={participantCount === 0}
									onClick={onOpenParticipants}
								>
									<FiLayers size={14} />
									Other participants
								</button>

								<button
									type="button"
									className="btn btn-ghost btn-sm rounded-xl"
									disabled={stepCount === 0}
									onClick={onOpenStepSettings}
								>
									<FiGitBranch size={14} />
									Step choices
								</button>

								<button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onOpenLimits}>
									<FiSliders size={14} />
									Safety limits{workflowDraft.limits ? ' · Changed' : ''}
								</button>
							</div>

							<p className="text-base-content/60 text-xs">
								Participant and step choices affect the next run. Existing results do not change.
							</p>
						</section>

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
