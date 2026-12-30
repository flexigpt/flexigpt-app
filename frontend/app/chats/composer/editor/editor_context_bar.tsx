import { LuArrowRight, LuSettings, LuSlidersHorizontal } from 'react-icons/lu';

import { Link } from 'react-router';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import { ReasoningLevel, ReasoningType } from '@/appsdk/models/spec/inference';
import { ModelDefaultField } from '@/appsdk/models/spec/model';
import { modelSupportsTemperatureControl } from '@/appsdk/models/lib/model_option_helpers';
import { HybridReasoningDropdown } from '@/appsdk/models/components/modelcomposer/hybrid_reasoning_dropdown';
import { ModelDropdown } from '@/appsdk/models/components/modelcomposer/model_dropdown';
import { SingleReasoningDropdown } from '@/appsdk/models/components/modelcomposer/reasoning_levels_dropdown';
import { TemperatureDropdown } from '@/appsdk/models/components/modelcomposer/temperature_dropdown';

import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import { WorkflowBindingTargetFamily } from '@/appsdk/sessions/spec/workflow_base';
import type { SessionModelPreferencesController } from '@/appsdk/sessions/hooks/use_session_model_preferences';
import type { WorkflowSessionDraft } from '@/appsdk/sessions/components/workflowcomposer/hooks/use_workflow_draft';
import { AgentSelector } from '@/appsdk/sessions/components/workflowcomposer/agent_selector';
import { WorkflowSelector } from '@/appsdk/sessions/components/workflowcomposer/workflows_bottom_bar_chip';

interface ContextBarProps {
	context: SessionModelPreferencesController;
	workflowDraft: WorkflowSessionDraft;
	sessionID?: SessionID;
	onOpenWorkflowSettings: () => void;
	onOpenModelSettings: () => void;
	workflowSelectionDisabled?: boolean;
}

function ModelSetupAction({
	unavailableReason,
	hasCatalogError,
}: {
	unavailableReason: SessionModelPreferencesController['modelCatalogUnavailableReason'];
	hasCatalogError: boolean;
}) {
	const noProvider = unavailableReason === 'no-runnable-provider';
	const noModel = unavailableReason === 'no-runnable-model';
	const destination = '/models/';
	const label = noProvider ? 'No providers configured' : noModel ? 'No enabled model configured' : 'Models unavailable';
	const description = noProvider
		? 'Configure an enabled provider API key in Models before sending a request.'
		: noModel
			? 'Enable or add a model in Models before sending a request.'
			: hasCatalogError
				? 'Open Models to review provider and model configuration.'
				: 'Configure a provider and model before sending a request.';

	return (
		<div className="flex justify-center">
			<HoverTip content={description} placement="top" wrapperElement="div">
				<Link to={destination} className={`${actionTriggerChipButtonClasses} justify-center`}>
					<ActionTriggerChipContent
						icon={<LuSettings size={14} />}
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

function AdvancedSettingsButton({
	disabled,
	onClick,
	label,
}: {
	disabled: boolean;
	onClick: () => void;
	label: string;
}) {
	return (
		<HoverTip content={label} placement="top">
			<button
				type="button"
				className="btn btn-ghost btn-xs btn-circle text-base-content/70 shrink-0"
				onClick={onClick}
				disabled={disabled}
				aria-label={label}
			>
				<LuSlidersHorizontal size={14} aria-hidden="true" />
			</button>
		</HoverTip>
	);
}

export function ContextBar({
	context,
	workflowDraft,
	sessionID,
	onOpenWorkflowSettings,
	onOpenModelSettings,
	workflowSelectionDisabled = false,
}: ContextBarProps) {
	const selectedReasoningType =
		context.selectedModel.reasoning?.type ?? context.selectedModel.requestPatch?.defaults?.reasoning?.type;
	const hasAgentBinding =
		workflowDraft.entry?.bindings.some(binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent) ?? false;
	const canShowModelPreferences = context.allOptions.length > 0;
	const hybridPreference = context.selectedModel.requestPatch?.clear?.includes(ModelDefaultField.Reasoning)
		? false
		: context.selectedModel.requestPatch?.defaults?.reasoning?.type === ReasoningType.HybridWithTokens
			? true
			: undefined;
	return (
		<div className="bg-base-200 mx-1 flex min-w-0 items-center justify-center gap-1 overflow-x-auto p-1 xl:mx-2">
			<div className="flex min-w-0 items-center gap-1">
				<AdvancedSettingsButton
					label="Workflow settings"
					disabled={workflowSelectionDisabled}
					onClick={onOpenWorkflowSettings}
				/>
				<div className="min-w-0">
					<WorkflowSelector draft={workflowDraft} disabled={workflowSelectionDisabled} />
				</div>
			</div>
			{hasAgentBinding ? (
				<div className="min-w-0">
					<AgentSelector
						draft={workflowDraft}
						sessionID={sessionID}
						disabled={workflowSelectionDisabled}
						manageAction={
							<Link to="/agents" className="btn btn-ghost btn-xs rounded-lg">
								Create/Manage
								<LuArrowRight size={12} />
							</Link>
						}
					/>
				</div>
			) : null}

			<div className="flex min-w-0 grow items-center justify-end gap-1">
				<div className="flex min-w-0">
					{context.allOptions.length > 0 ? (
						<ModelDropdown
							selectedModel={context.selectedModel}
							setSelectedModel={context.handleSetSelectedModel}
							allOptions={context.allOptions}
							modelSelectionSource={context.modelSelectionSource}
							onUseApplicationModel={context.useApplicationModel}
							manageModelsHref="/models"
							manageModelsLabel="Create/Manage"
							triggerLabelPrefix="Model"
						/>
					) : (
						<ModelSetupAction
							unavailableReason={context.modelCatalogUnavailableReason}
							hasCatalogError={context.modelCatalogError !== null}
						/>
					)}
				</div>
				{canShowModelPreferences ? (
					<div className="min-w-0">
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
				<AdvancedSettingsButton
					label="Model settings"
					onClick={onOpenModelSettings}
					disabled={workflowSelectionDisabled || context.allOptions.length === 0}
				/>
			</div>
		</div>
	);
}
