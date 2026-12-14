import { FiSettings, FiSliders } from 'react-icons/fi';

import { Link } from 'react-router';

import type { SessionID } from '@/spec/session/base_core';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { ReasoningLevel, ReasoningType } from '@/spec/inference';
import { ModelDefaultField } from '@/spec/model';
import { WorkflowBindingTargetFamily } from '@/spec/session/workflow_base';

import { actionTriggerChipButtonClasses, ActionTriggerChipContent } from '@/components/action_trigger_chip';
import { HoverTip } from '@/components/hover_tip';

import type { ComposerContextController } from '@/chats/composer/editor/use_editor_context_state';
import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { HybridReasoningDropdown } from '@/chats/composer/models/hybrid_reasoning_dropdown';
import { ModelDropdown } from '@/chats/composer/models/model_dropdown';
import { modelSupportsTemperatureControl } from '@/chats/composer/models/model_option_helpers';
import { SingleReasoningDropdown } from '@/chats/composer/models/reasoning_levels_dropdown';
import { TemperatureDropdown } from '@/chats/composer/models/temperature_dropdown';
import { AgentSelector } from '@/chats/workflowsession/agent_selector';
import { WorkflowSelector } from '@/chats/workflowsession/workflow_selector';

interface ContextBarProps {
	context: ComposerContextController;
	workflowDraft: WorkflowSessionDraft;
	sessionID?: SessionID;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	onOpenWorkflowSettings: () => void;
	onOpenModelSettings: () => void;
	workflowSelectionDisabled?: boolean;
}

function ModelSetupAction({
	unavailableReason,
	hasCatalogError,
	preparationReason,
}: {
	unavailableReason: ComposerContextController['modelCatalogUnavailableReason'];
	hasCatalogError: boolean;
	preparationReason?: string;
}) {
	const noProvider = unavailableReason === 'no-runnable-provider';
	const noModel = unavailableReason === 'no-runnable-model';
	const destination = '/models/';
	const label = noProvider ? 'No providers configured' : noModel ? 'No enabled model configured' : 'Models unavailable';
	const description =
		preparationReason?.trim() ||
		(noProvider
			? 'Configure an enabled provider API key in Models before sending a request.'
			: noModel
				? 'Enable or add a model in Models before sending a request.'
				: hasCatalogError
					? 'Open Models to review provider and model configuration.'
					: 'Configure a provider and model before sending a request.');

	return (
		<div className="flex w-full justify-center">
			<HoverTip content={description} placement="top" wrapperElement="div" wrapperClassName="w-full">
				<Link to={destination} className={`${actionTriggerChipButtonClasses} w-full justify-center`}>
					<ActionTriggerChipContent
						icon={<FiSettings size={14} />}
						label={label}
						showChevron={false}
						className="w-full justify-center"
						labelClassName="min-w-0 truncate text-center text-xs font-normal"
					/>
				</Link>
			</HoverTip>
		</div>
	);
}

function ModelNotRequiredNotice() {
	return (
		<output
			className="border-base-content/20 bg-base-100 text-base-content/70 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs"
			aria-label="A Model is not required by the selected Workflow"
		>
			<FiSettings size={14} aria-hidden="true" />
			<span>This workflow does not need a model</span>
		</output>
	);
}

function ModelRequirementNotice({ loading }: { loading: boolean }) {
	return (
		<output
			className="border-base-content/20 bg-base-100 text-base-content/70 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs"
			aria-label={loading ? 'Checking what this workflow needs' : 'Workflow requirements are not yet available'}
		>
			<FiSettings size={14} aria-hidden="true" />
			<span>{loading ? 'Checking what this workflow needs' : 'Model needs will be confirmed shortly'}</span>
		</output>
	);
}

function AdvancedSettingsButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
	return (
		<HoverTip content="Advanced settings" placement="top">
			<button
				type="button"
				className="btn btn-ghost btn-xs btn-circle shrink-0"
				onClick={onClick}
				disabled={disabled}
				aria-label="Advanced settings"
			>
				<FiSliders size={14} aria-hidden="true" />
			</button>
		</HoverTip>
	);
}

export function ContextBar({
	context,
	workflowDraft,
	sessionID,
	onSelectWorkflow,
	onOpenWorkflowSettings,
	onOpenModelSettings,
	workflowSelectionDisabled = false,
}: ContextBarProps) {
	const modelRequirementUnknown = workflowDraft.modelRequirementLoading || workflowDraft.requiresModel === undefined;
	const modelIsNotRequired = !modelRequirementUnknown && workflowDraft.requiresModel === false;
	const selectedReasoningType =
		context.selectedModel.reasoning?.type ?? context.selectedModel.requestPatch?.defaults?.reasoning?.type;
	const hasAgentBinding =
		workflowDraft.entry?.bindings.some(binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent) ?? false;
	const canShowModelPreferences = !modelRequirementUnknown && !modelIsNotRequired && context.allOptions.length > 0;
	const hybridPreference = context.selectedModel.requestPatch?.clear?.includes(ModelDefaultField.Reasoning)
		? false
		: context.selectedModel.requestPatch?.defaults?.reasoning?.type === ReasoningType.HybridWithTokens
			? true
			: undefined;
	return (
		<div className="bg-base-200 mx-1 grid min-w-0 grid-cols-1 gap-1 overflow-x-auto p-1 lg:grid-cols-2 xl:mx-4 xl:grid-cols-3">
			<div className="flex min-w-0 items-center gap-1">
				<div className="min-w-0 flex-1">
					<WorkflowSelector
						draft={workflowDraft}
						disabled={workflowSelectionDisabled}
						onSelectWorkflow={onSelectWorkflow}
					/>
				</div>
				<AdvancedSettingsButton disabled={workflowSelectionDisabled} onClick={onOpenWorkflowSettings} />
			</div>
			{hasAgentBinding ? (
				<div className="min-w-0">
					<AgentSelector
						draft={workflowDraft}
						sessionID={sessionID}
						disabled={workflowSelectionDisabled}
						onSelectWorkflow={onSelectWorkflow}
					/>
				</div>
			) : null}

			<div className="min-w-0">
				<div className="flex min-w-0 items-center gap-1">
					<div className="min-w-0 flex-1">
						{modelIsNotRequired ? (
							<ModelNotRequiredNotice />
						) : context.allOptions.length > 0 ? (
							<ModelDropdown
								selectedModel={context.selectedModel}
								setSelectedModel={context.handleSetSelectedModel}
								allOptions={context.allOptions}
								modelSelectionSource={context.modelSelectionSource}
								onUseApplicationModel={context.useApplicationModel}
								triggerLabelPrefix="Model"
							/>
						) : modelRequirementUnknown ? (
							<ModelRequirementNotice loading={workflowDraft.modelRequirementLoading} />
						) : (
							<ModelSetupAction
								unavailableReason={context.modelCatalogUnavailableReason}
								hasCatalogError={context.modelCatalogError !== null}
								preparationReason={workflowDraft.modelReadinessReason}
							/>
						)}
					</div>
					<AdvancedSettingsButton
						onClick={onOpenModelSettings}
						disabled={
							workflowSelectionDisabled ||
							modelIsNotRequired ||
							modelRequirementUnknown ||
							context.allOptions.length === 0
						}
					/>
				</div>
				{canShowModelPreferences ? (
					<div className="mt-1 min-w-0">
						{selectedReasoningType === ReasoningType.HybridWithTokens ? (
							<HybridReasoningDropdown
								isReasoningEnabled={context.isHybridReasoningEnabled}
								preference={hybridPreference}
								tokens={context.selectedModel.requestPatch?.defaults?.reasoning?.tokens}
								setIsReasoningEnabled={context.handleSetIsHybridReasoningEnabled}
								setTokens={context.setHybridTokens}
							/>
						) : selectedReasoningType === ReasoningType.SingleWithLevels ? (
							<SingleReasoningDropdown
								reasoningLevel={
									context.selectedModel.requestPatch?.defaults?.reasoning?.level !== ''
										? context.selectedModel.requestPatch?.defaults?.reasoning?.level
										: ReasoningLevel.Medium
								}
								levelOptions={context.reasoningLevelOptions}
								setReasoningLevel={context.setReasoningLevel}
							/>
						) : modelSupportsTemperatureControl(context.selectedModel) ? (
							<TemperatureDropdown
								temperature={context.selectedModel.requestPatch?.defaults?.temperature}
								setTemperature={context.setTemperature}
							/>
						) : null}
					</div>
				) : null}
			</div>
		</div>
	);
}
