import { useState } from 'react';
import { FiLayers, FiSettings, FiSliders } from 'react-icons/fi';

import { Link } from 'react-router';

import type { ModelRequestPatch } from '@/spec/model';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { ReasoningType } from '@/spec/inference';
import { ModelDefaultField } from '@/spec/model';
import { WorkflowBindingTargetFamily } from '@/spec/session/workflow_base';

import { actionTriggerChipButtonClasses, ActionTriggerChipContent } from '@/components/action_trigger_chip';
import { HoverTip } from '@/components/hover_tip';

import type { ComposerContextController } from '@/chats/composer/editor/use_editor_context_state';
import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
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
	workflowDraft: WorkflowSessionDraft;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	onOpenWorkflowBindings: () => void;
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
			<span>Model not required</span>
		</output>
	);
}

function ModelRequirementNotice({ loading }: { loading: boolean }) {
	return (
		<output
			className="border-base-content/20 bg-base-100 text-base-content/70 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs"
			aria-label={loading ? 'Checking Workflow Model requirements' : 'Workflow Model requirement is not yet available'}
		>
			<FiSettings size={14} aria-hidden="true" />
			<span>
				{loading
					? 'Checking Workflow Model requirements'
					: 'Model requirement will be confirmed when the Workflow is prepared'}
			</span>
		</output>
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
	workflowDraft,
	onOpen,
	disabled = false,
}: {
	workflowDraft: WorkflowSessionDraft;
	onOpen: () => void;
	disabled?: boolean;
}) {
	return (
		<HoverTip content={workflowDraft.agentSelectionHelp} placement="top" wrapperElement="div" wrapperClassName="w-full">
			<button
				type="button"
				className={`${actionTriggerChipButtonClasses} w-full justify-center`}
				onClick={onOpen}
				disabled={disabled || workflowDraft.loading}
				aria-label={`Workflow bindings: ${workflowDraft.agentSelectionLabel}`}
			>
				<ActionTriggerChipContent
					icon={<FiLayers size={14} />}
					label={workflowDraft.agentSelectionLabel}
					showChevron
					className="w-full justify-center"
					labelClassName="min-w-0 truncate text-center text-xs font-normal"
				/>
			</button>
		</HoverTip>
	);
}

function WorkflowEffectiveModelNotice({ workflowDraft }: { workflowDraft: WorkflowSessionDraft }) {
	const facts = (workflowDraft.preparation?.destinations ?? []).flatMap(destination =>
		destination.model?.required && destination.model.ready && destination.model.displayName
			? [{ displayName: destination.model.displayName, source: destination.model.source }]
			: []
	);
	const unique = [...new Map(facts.map(fact => [`${fact.displayName}:${fact.source ?? ''}`, fact])).values()];

	if (unique.length === 0) {
		if (workflowDraft.requiresModel !== true || workflowDraft.modelReady !== true) {
			return null;
		}

		return (
			<output
				className="border-base-content/20 bg-base-100 text-base-content/70 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs"
				aria-label="An effective Model was prepared for this Workflow"
			>
				<FiSettings size={14} aria-hidden="true" />
				<span>Effective Model prepared</span>
			</output>
		);
	}

	const label = unique.length === 1 ? unique[0].displayName : 'Multiple Models';
	const source = unique.length === 1 ? unique[0].source : undefined;

	return (
		<output
			className="border-base-content/20 bg-base-100 text-base-content/70 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs"
			aria-label={`Effective Model: ${label}${source ? `, ${source}` : ''}`}
		>
			<FiSettings size={14} aria-hidden="true" />
			<span>
				Effective: {label}
				{source ? ` · ${source}` : ''}
			</span>
		</output>
	);
}

function WorkflowModelReadinessNotice({ workflowDraft }: { workflowDraft: WorkflowSessionDraft }) {
	if (workflowDraft.requiresModel !== true || workflowDraft.modelReady !== false) {
		return null;
	}

	return (
		<output
			className="border-warning/30 bg-warning/10 text-warning-content flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs"
			aria-label="The selected Workflow needs a Model selection"
		>
			<FiSettings size={14} aria-hidden="true" />
			<span>
				{workflowDraft.modelReadinessReason || 'Select or configure a runnable Model before starting this execution.'}
			</span>
		</output>
	);
}

export function ContextBar({
	context,
	workflowDraft,
	onSelectWorkflow,
	onOpenWorkflowBindings,
	workflowSelectionDisabled = false,
}: ContextBarProps) {
	const [isAdvancedModalOpen, setIsAdvancedModalOpen] = useState(false);
	const hybridPreference = getHybridReasoningPreference(context.selectedModel.requestPatch);
	const hasAgentDestination =
		workflowDraft.entry?.bindings.some(binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent) === true;
	const showAgentSelection = workflowDraft.loading || hasAgentDestination;
	const modelNeedsAttention = workflowDraft.requiresModel === true && workflowDraft.modelReady === false;
	const modelRequirementUnknown = workflowDraft.modelRequirementLoading || workflowDraft.requiresModel === undefined;
	const modelIsNotRequired = !modelRequirementUnknown && workflowDraft.requiresModel === false;

	if (context.allOptions.length === 0) {
		return (
			<div
				className={`bg-base-200 mx-1 grid grid-cols-1 gap-1 p-1 xl:mx-4 ${
					showAgentSelection ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
				}`}
			>
				<WorkflowSelector
					draft={workflowDraft}
					disabled={workflowSelectionDisabled}
					onSelectWorkflow={onSelectWorkflow}
				/>
				{showAgentSelection ? (
					<AgentSelectionControl
						workflowDraft={workflowDraft}
						onOpen={onOpenWorkflowBindings}
						disabled={workflowSelectionDisabled}
					/>
				) : null}
				{modelRequirementUnknown ? (
					<ModelRequirementNotice loading={workflowDraft.modelRequirementLoading} />
				) : modelIsNotRequired ? (
					<ModelNotRequiredNotice />
				) : modelNeedsAttention ? (
					<ModelSetupAction
						unavailableReason={context.modelCatalogUnavailableReason}
						hasCatalogError={context.modelCatalogError !== null}
						preparationReason={workflowDraft.modelReadinessReason}
					/>
				) : workflowDraft.requiresModel ? (
					<WorkflowEffectiveModelNotice workflowDraft={workflowDraft} />
				) : (
					<ModelNotRequiredNotice />
				)}
			</div>
		);
	}

	const hasPreparedWorkflowModel =
		(workflowDraft.preparation?.participants.some(participant => participant.modelDisplayName !== undefined) ??
			false) ||
		(workflowDraft.preparation?.destinations.some(destination => destination.modelDisplayName !== undefined) ?? false);

	return (
		<div
			className={`bg-base-200 mx-1 grid grid-cols-1 gap-1 p-1 sm:grid-cols-2 xl:mx-4 ${
				showAgentSelection ? 'xl:grid-cols-7' : 'xl:grid-cols-6'
			}`}
		>
			<WorkflowSelector
				draft={workflowDraft}
				disabled={workflowSelectionDisabled}
				onSelectWorkflow={onSelectWorkflow}
			/>

			{showAgentSelection ? (
				<AgentSelectionControl
					workflowDraft={workflowDraft}
					onOpen={onOpenWorkflowBindings}
					disabled={workflowSelectionDisabled}
				/>
			) : null}

			{modelRequirementUnknown ? (
				<ModelRequirementNotice loading={workflowDraft.modelRequirementLoading} />
			) : modelIsNotRequired ? (
				<ModelNotRequiredNotice />
			) : (
				<>
					<ModelDropdown
						selectedModel={context.selectedModel}
						setSelectedModel={context.handleSetSelectedModel}
						allOptions={context.allOptions}
						modelSelectionSource={context.modelSelectionSource}
						onUseApplicationModel={context.useApplicationModel}
						triggerLabelPrefix={hasPreparedWorkflowModel ? 'Model override' : 'Model'}
					/>

					<WorkflowEffectiveModelNotice workflowDraft={workflowDraft} />
					<WorkflowModelReadinessNotice workflowDraft={workflowDraft} />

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
								setTokens={tokens => {
									context.setHybridTokens(tokens);
								}}
							/>
						) : (
							<TemperatureDropdown
								temperature={context.selectedModel.requestPatch?.defaults?.temperature}
								setTemperature={temperature => {
									context.setTemperature(temperature);
								}}
							/>
						)
					) : context.selectedModel.reasoning?.type === ReasoningType.SingleWithLevels ? (
						<SingleReasoningDropdown
							reasoningLevel={context.selectedModel.requestPatch?.defaults?.reasoning?.level || undefined}
							setReasoningLevel={reasoningLevel => {
								context.setReasoningLevel(reasoningLevel);
							}}
							levelOptions={context.reasoningLevelOptions}
						/>
					) : (
						<TemperatureDropdown
							temperature={context.selectedModel.requestPatch?.defaults?.temperature}
							setTemperature={temperature => {
								context.setTemperature(temperature);
							}}
						/>
					)}

					<PreviousMessagesDropdown
						value={context.includePreviousMessages}
						setValue={context.setIncludePreviousMessages}
					/>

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
				</>
			)}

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
