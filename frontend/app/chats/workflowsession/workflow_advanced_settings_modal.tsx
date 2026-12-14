import { useState } from 'react';
import { FiGitBranch, FiLayers, FiSliders } from 'react-icons/fi';

import { ReasoningType } from '@/spec/inference';
import { ModelDefaultField } from '@/spec/model';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { ComposerContextController } from '@/chats/composer/editor/use_editor_context_state';
import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { AdvancedParamsModal } from '@/chats/composer/models/advanced_params_modal';
import { ModelDropdown } from '@/chats/composer/models/model_dropdown';
import { PreviousMessagesDropdown } from '@/chats/composer/models/previous_messages_dropdown';
import { HybridReasoningCheckbox } from '@/chats/composer/models/reasoning_hybrid_checkbox';
import { SingleReasoningDropdown } from '@/chats/composer/models/reasoning_levels_dropdown';
import { ReasoningTokensDropdown } from '@/chats/composer/models/reasoning_tokens_dropdown';
import { TemperatureDropdown } from '@/chats/composer/models/temperature_dropdown';

interface WorkflowAdvancedSettingsModalProps {
	isOpen: boolean;
	onClose: () => void;
	context: ComposerContextController;
	workflowDraft: WorkflowSessionDraft;
	rememberForConversation: boolean;
	onRememberForConversationChange: (value: boolean) => void;
	onOpenParticipants: () => void;
	onOpenStepSettings: () => void;
	onOpenLimits: () => void;
	disabled?: boolean;
}

function hybridReasoningPreference(context: ComposerContextController): boolean | undefined {
	const patch = context.selectedModel.requestPatch;

	if (patch?.clear?.includes(ModelDefaultField.Reasoning)) {
		return false;
	}

	return patch?.defaults?.reasoning?.type === ReasoningType.HybridWithTokens ? true : undefined;
}

export function WorkflowAdvancedSettingsModal({
	isOpen,
	onClose,
	context,
	workflowDraft,
	rememberForConversation,
	onRememberForConversationChange,
	onOpenParticipants,
	onOpenStepSettings,
	onOpenLimits,
	disabled = false,
}: WorkflowAdvancedSettingsModalProps) {
	const [modelParametersOpen, setModelParametersOpen] = useState(false);

	if (!isOpen) {
		return null;
	}

	const workflowName = workflowDraft.selectedOption?.displayName || 'Current workflow';
	const participantCount = workflowDraft.entry?.bindings.length ?? 0;
	const stepCount = workflowDraft.entry?.destinations.length ?? 0;
	const needsModel = workflowDraft.requiresModel !== false;
	const hybridReasoning = context.selectedModel.reasoning?.type === ReasoningType.HybridWithTokens;

	return (
		<>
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
									<FiSliders size={15} aria-hidden="true" />
									<h2 className="text-sm font-medium">Response model</h2>
								</div>

								{needsModel && context.allOptions.length > 0 ? (
									<>
										<ModelDropdown
											selectedModel={context.selectedModel}
											setSelectedModel={context.handleSetSelectedModel}
											allOptions={context.allOptions}
											modelSelectionSource={context.modelSelectionSource}
											onUseApplicationModel={context.useApplicationModel}
											triggerLabelPrefix="Model"
										/>

										{hybridReasoning ? (
											<>
												<HybridReasoningCheckbox
													isReasoningEnabled={context.isHybridReasoningEnabled}
													preference={hybridReasoningPreference(context)}
													setIsReasoningEnabled={context.handleSetIsHybridReasoningEnabled}
												/>
												{context.isHybridReasoningEnabled ? (
													<ReasoningTokensDropdown
														tokens={context.selectedModel.requestPatch?.defaults?.reasoning?.tokens}
														setTokens={context.setHybridTokens}
													/>
												) : (
													<TemperatureDropdown
														temperature={context.selectedModel.requestPatch?.defaults?.temperature}
														setTemperature={context.setTemperature}
													/>
												)}
											</>
										) : context.selectedModel.reasoning?.type === ReasoningType.SingleWithLevels ? (
											<SingleReasoningDropdown
												reasoningLevel={context.selectedModel.requestPatch?.defaults?.reasoning?.level || undefined}
												setReasoningLevel={context.setReasoningLevel}
												levelOptions={context.reasoningLevelOptions}
											/>
										) : (
											<TemperatureDropdown
												temperature={context.selectedModel.requestPatch?.defaults?.temperature}
												setTemperature={context.setTemperature}
											/>
										)}

										<PreviousMessagesDropdown
											value={context.includePreviousMessages}
											setValue={context.setIncludePreviousMessages}
										/>
									</>
								) : needsModel ? (
									<p className="text-base-content/70 text-sm">
										No model is ready yet. Configure one in Models when this workflow needs a response model.
									</p>
								) : (
									<p className="text-base-content/70 text-sm">This workflow does not need a response model.</p>
								)}

								<button
									type="button"
									className="btn btn-ghost btn-sm rounded-xl"
									disabled={!needsModel || context.allOptions.length === 0}
									onClick={() => {
										setModelParametersOpen(true);
									}}
								>
									<FiSliders size={14} />
									More model settings
								</button>
							</section>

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
										Participants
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

			<AdvancedParamsModal
				isOpen={modelParametersOpen}
				onClose={() => {
					setModelParametersOpen(false);
				}}
				currentModel={context.selectedModel}
				effectiveReasoningEnabled={
					hybridReasoning ? context.isHybridReasoningEnabled : Boolean(context.selectedModel.reasoning)
				}
				onSave={context.applyAdvancedModel}
			/>
		</>
	);
}
