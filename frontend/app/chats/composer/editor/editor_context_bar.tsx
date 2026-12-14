import { FiSettings, FiSliders } from 'react-icons/fi';

import { Link } from 'react-router';

import type { SessionID } from '@/spec/session/base_core';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';

import { actionTriggerChipButtonClasses, ActionTriggerChipContent } from '@/components/action_trigger_chip';
import { HoverTip } from '@/components/hover_tip';

import type { ComposerContextController } from '@/chats/composer/editor/use_editor_context_state';
import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { ModelDropdown } from '@/chats/composer/models/model_dropdown';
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

	return (
		<div className="bg-base-200 mx-1 flex min-w-0 items-center gap-1 overflow-x-auto p-1 xl:mx-4">
			<div className="flex min-w-64 flex-1 items-center gap-1">
				<div className="min-w-0 flex-1">
					<WorkflowSelector
						draft={workflowDraft}
						disabled={workflowSelectionDisabled}
						onSelectWorkflow={onSelectWorkflow}
					/>
				</div>
				<HoverTip content="Advanced workflow settings" placement="top">
					<button
						type="button"
						className={`${actionTriggerChipButtonClasses} shrink-0 justify-center`}
						onClick={onOpenWorkflowSettings}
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

			<div className="min-w-56 flex-1">
				<AgentSelector
					draft={workflowDraft}
					sessionID={sessionID}
					disabled={workflowSelectionDisabled}
					onSelectWorkflow={onSelectWorkflow}
				/>
			</div>

			<div className="flex min-w-64 flex-1 items-center gap-1">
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
				<HoverTip content="Advanced model settings" placement="top">
					<button
						type="button"
						className={`${actionTriggerChipButtonClasses} shrink-0 justify-center`}
						onClick={onOpenModelSettings}
						disabled={
							workflowSelectionDisabled ||
							modelIsNotRequired ||
							modelRequirementUnknown ||
							context.allOptions.length === 0
						}
						aria-label="Open advanced model settings"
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
		</div>
	);
}
