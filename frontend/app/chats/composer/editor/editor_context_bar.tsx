import { useState } from 'react';
import { FiLayers, FiSettings, FiSliders } from 'react-icons/fi';

import { Link } from 'react-router';

import type { ModelRequestPatch } from '@/spec/model';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { ReasoningType } from '@/spec/inference';
import { ModelDefaultField } from '@/spec/model';

import { actionTriggerChipButtonClasses, ActionTriggerChipContent } from '@/components/action_trigger_chip';
import { HoverTip } from '@/components/hover_tip';

import type { AgentManagerState } from '@/chats/composer/agents/use_agent_manager';
import type { ComposerContextController } from '@/chats/composer/editor/use_editor_context_state';
import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { AgentDropdown } from '@/chats/composer/agents/agent_dropdown';
import { AdvancedParamsModal } from '@/chats/composer/models/advanced_params_modal';
import { ModelDropdown } from '@/chats/composer/models/model_dropdown';
import { PreviousMessagesDropdown } from '@/chats/composer/models/previous_messages_dropdown';
import { HybridReasoningCheckbox } from '@/chats/composer/models/reasoning_hybrid_checkbox';
import { SingleReasoningDropdown } from '@/chats/composer/models/reasoning_levels_dropdown';
import { ReasoningTokensDropdown } from '@/chats/composer/models/reasoning_tokens_dropdown';
import { TemperatureDropdown } from '@/chats/composer/models/temperature_dropdown';
import { WorkflowSelector } from '@/chats/workflowsession/workflow_selector';

interface ContextBarProps {
	context: ComposerContextController;
	agent: AgentManagerState;
	workflowDraft: WorkflowSessionDraft;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
}

function ModelSetupAction({
	unavailableReason,
	hasCatalogError,
}: {
	unavailableReason: ComposerContextController['modelCatalogUnavailableReason'];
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

function getHybridReasoningPreference(patch: ModelRequestPatch | undefined): boolean | undefined {
	if (patch?.clear?.includes(ModelDefaultField.Reasoning)) {
		return false;
	}

	if (patch?.defaults?.reasoning?.type === ReasoningType.HybridWithTokens) {
		return true;
	}

	return undefined;
}

function AgentSelectionControl({
	agent,
	workflowDraft,
}: {
	agent: AgentManagerState;
	workflowDraft: WorkflowSessionDraft;
}) {
	if (workflowDraft.agentBinding) {
		return <AgentDropdown manager={agent} />;
	}

	return (
		<HoverTip content={workflowDraft.agentSelectionHelp} placement="top" wrapperElement="div" wrapperClassName="w-full">
			<output
				className={`${actionTriggerChipButtonClasses} pointer-events-none w-full justify-center opacity-70`}
				aria-label={workflowDraft.agentSelectionHelp}
			>
				<ActionTriggerChipContent
					icon={<FiLayers size={14} />}
					label={workflowDraft.agentSelectionLabel}
					showChevron={false}
					className="w-full justify-center"
					labelClassName="min-w-0 truncate text-center text-xs font-normal"
				/>
			</output>
		</HoverTip>
	);
}

export function ContextBar({ context, agent, workflowDraft, onSelectWorkflow }: ContextBarProps) {
	const [isAdvancedModalOpen, setIsAdvancedModalOpen] = useState(false);
	const hybridPreference = getHybridReasoningPreference(context.selectedModel.requestPatch);

	if (context.allOptions.length === 0) {
		return (
			<div className="bg-base-200 mx-1 grid grid-cols-1 gap-1 p-1 sm:grid-cols-3 xl:mx-4">
				<WorkflowSelector draft={workflowDraft} disabled={false} onSelectWorkflow={onSelectWorkflow} />
				<AgentSelectionControl agent={agent} workflowDraft={workflowDraft} />
				<ModelSetupAction
					unavailableReason={context.modelCatalogUnavailableReason}
					hasCatalogError={context.modelCatalogError !== null}
				/>
			</div>
		);
	}

	return (
		<div className="bg-base-200 mx-1 grid grid-cols-1 gap-1 p-1 sm:grid-cols-2 xl:mx-4 xl:grid-cols-7">
			<WorkflowSelector draft={workflowDraft} onSelectWorkflow={onSelectWorkflow} />

			<AgentSelectionControl agent={agent} workflowDraft={workflowDraft} />

			<ModelDropdown
				selectedModel={context.selectedModel}
				setSelectedModel={context.handleSetSelectedModel}
				allOptions={context.allOptions}
				modelSelectionSource={context.modelSelectionSource}
				agentModelRef={agent.agentModelRef}
				onUseApplicationModel={context.useApplicationModel}
				onUseAgentModel={() => {
					void agent.resetModelToAgent();
				}}
			/>

			{context.selectedModel.reasoning?.type === ReasoningType.HybridWithTokens && (
				<HybridReasoningCheckbox
					isReasoningEnabled={context.isHybridReasoningEnabled}
					preference={hybridPreference}
					setIsReasoningEnabled={context.handleSetIsHybridReasoningEnabled}
				/>
			)}

			{context.selectedModel.reasoning?.type === ReasoningType.HybridWithTokens ? (
				context.isHybridReasoningEnabled ? (
					<ReasoningTokensDropdown
						tokens={context.selectedModel.requestPatch?.defaults?.reasoning?.tokens}
						setTokens={t => {
							context.setHybridTokens(t);
						}}
					/>
				) : (
					<TemperatureDropdown
						temperature={context.selectedModel.requestPatch?.defaults?.temperature}
						setTemperature={t => {
							context.setTemperature(t);
						}}
					/>
				)
			) : context.selectedModel.reasoning?.type === ReasoningType.SingleWithLevels ? (
				<SingleReasoningDropdown
					reasoningLevel={context.selectedModel.requestPatch?.defaults?.reasoning?.level || undefined}
					setReasoningLevel={r => {
						context.setReasoningLevel(r);
					}}
					levelOptions={context.reasoningLevelOptions}
				/>
			) : (
				<TemperatureDropdown
					temperature={context.selectedModel.requestPatch?.defaults?.temperature}
					setTemperature={t => {
						context.setTemperature(t);
					}}
				/>
			)}

			<PreviousMessagesDropdown value={context.includePreviousMessages} setValue={context.setIncludePreviousMessages} />

			<div className="flex items-center justify-center">
				<HoverTip
					content="Advanced parameters: streaming, token limits, output format, verbosity, stop sequences, provider JSON"
					placement="left"
				>
					<button
						type="button"
						aria-label="Advanced Model parameters"
						className={`${actionTriggerChipButtonClasses} justify-center p-0`}
						onClick={() => {
							setIsAdvancedModalOpen(true);
						}}
					>
						<ActionTriggerChipContent
							icon={<FiSliders size={14} />}
							label=""
							showChevron={false}
							className="justify-center"
							labelClassName="truncate text-xs font-normal"
						/>
					</button>
				</HoverTip>
			</div>

			<AdvancedParamsModal
				isOpen={isAdvancedModalOpen}
				onClose={() => {
					setIsAdvancedModalOpen(false);
				}}
				currentModel={context.selectedModel}
				effectiveReasoningEnabled={
					context.selectedModel.reasoning?.type === ReasoningType.HybridWithTokens
						? context.isHybridReasoningEnabled
						: Boolean(context.selectedModel.reasoning)
				}
				onSave={(updatedModel: UIModelOption) => {
					context.applyAdvancedModel(updatedModel);
				}}
			/>
		</div>
	);
}
