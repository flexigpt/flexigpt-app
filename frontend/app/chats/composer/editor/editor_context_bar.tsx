import { FiLayers, FiSettings, FiSliders } from 'react-icons/fi';

import { Link } from 'react-router';

import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { WorkflowBindingTargetFamily } from '@/spec/session/workflow_base';

import { actionTriggerChipButtonClasses, ActionTriggerChipContent } from '@/components/action_trigger_chip';
import { HoverTip } from '@/components/hover_tip';

import type { ComposerContextController } from '@/chats/composer/editor/use_editor_context_state';
import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { ModelDropdown } from '@/chats/composer/models/model_dropdown';
import { WorkflowSelector } from '@/chats/workflowsession/workflow_selector';

interface ContextBarProps {
	context: ComposerContextController;
	workflowDraft: WorkflowSessionDraft;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	onOpenWorkflowBindings: () => void;
	onOpenAdvancedSettings: () => void;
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
				<span>Model ready</span>
			</output>
		);
	}

	const label = unique.length === 1 ? unique[0].displayName : 'Multiple Models';

	return (
		<output
			className="border-base-content/20 bg-base-100 text-base-content/70 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs"
			aria-label={`Model: ${label}`}
		>
			<FiSettings size={14} aria-hidden="true" />
			<span>Using: {label}</span>
		</output>
	);
}

export function ContextBar({
	context,
	workflowDraft,
	onSelectWorkflow,
	onOpenWorkflowBindings,
	onOpenAdvancedSettings,
	workflowSelectionDisabled = false,
}: ContextBarProps) {
	const hasAgentDestination =
		workflowDraft.entry?.bindings.some(binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent) === true;
	const showAgentSelection = workflowDraft.loading || hasAgentDestination;
	const modelRequirementUnknown = workflowDraft.modelRequirementLoading || workflowDraft.requiresModel === undefined;
	const modelIsNotRequired = !modelRequirementUnknown && workflowDraft.requiresModel === false;

	return (
		<div
			className={`bg-base-200 mx-1 grid grid-cols-1 gap-1 p-1 sm:grid-cols-2 xl:mx-4 ${
				showAgentSelection ? 'xl:grid-cols-5' : 'xl:grid-cols-4'
			}`}
		>
			<WorkflowSelector
				draft={workflowDraft}
				disabled={workflowSelectionDisabled}
				onSelectWorkflow={onSelectWorkflow}
			/>
			<div className="flex items-center justify-center">
				<HoverTip content="Advanced workflow settings" placement="top">
					<button
						type="button"
						className={`${actionTriggerChipButtonClasses} justify-center`}
						onClick={onOpenAdvancedSettings}
						disabled={workflowSelectionDisabled}
						aria-label="Open advanced workflow settings"
					>
						<ActionTriggerChipContent
							icon={<FiSliders size={14} />}
							label="Advanced"
							showChevron={false}
							className="justify-center"
							labelClassName="text-xs font-normal"
						/>
					</button>
				</HoverTip>
			</div>

			{showAgentSelection ? (
				<AgentSelectionControl
					workflowDraft={workflowDraft}
					onOpen={onOpenWorkflowBindings}
					disabled={workflowSelectionDisabled}
				/>
			) : null}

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

			{workflowDraft.requiresModel === true && workflowDraft.modelReady === true ? (
				<WorkflowEffectiveModelNotice workflowDraft={workflowDraft} />
			) : null}
		</div>
	);
}
