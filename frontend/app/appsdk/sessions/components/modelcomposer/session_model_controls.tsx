import { LuSettings, LuSlidersHorizontal } from 'react-icons/lu';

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

import type { SessionModelPreferencesController } from '@/appsdk/sessions/hooks/use_session_model_preferences';

interface SessionModelControlsProps {
	context: SessionModelPreferencesController;
	onOpenModelSettings?: () => void;
	settingsDisabled?: boolean;
	showTemperature?: boolean;
	manageModelsHref?: string;
	className?: string;
}

function ModelSetupAction({ context, href }: { context: SessionModelPreferencesController; href: string }) {
	const reason = context.modelCatalogUnavailableReason;

	const label =
		reason === 'no-runnable-provider'
			? 'No providers configured'
			: reason === 'no-runnable-model'
				? 'No enabled model configured'
				: 'Models unavailable';

	const description =
		reason === 'no-runnable-provider'
			? 'Configure an enabled provider API key in Models before sending a request.'
			: reason === 'no-runnable-model'
				? 'Enable or add a model in Models before sending a request.'
				: context.modelCatalogError
					? 'Open Models to review provider and model configuration.'
					: 'Configure a provider and model before sending a request.';

	return (
		<HoverTip content={description} placement="top" wrapperElement="div">
			<Link to={href} className={`${actionTriggerChipButtonClasses} justify-center`}>
				<ActionTriggerChipContent
					icon={<LuSettings size={14} />}
					label={label}
					showChevron={false}
					className="w-full justify-center"
					labelClassName="min-w-0 truncate text-center text-xs font-normal"
				/>
			</Link>
		</HoverTip>
	);
}

export function ComposerSettingsButton({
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

export function SessionModelControls({
	context,
	onOpenModelSettings,
	settingsDisabled = false,
	showTemperature = true,
	manageModelsHref = '/models',
	className = '',
}: SessionModelControlsProps) {
	const model = context.selectedModel;
	const reasoning = model.requestPatch?.defaults?.reasoning;

	const reasoningType = model.reasoning?.type ?? reasoning?.type;

	const hybridPreference = model.requestPatch?.clear?.includes(ModelDefaultField.Reasoning)
		? false
		: reasoning?.type === ReasoningType.HybridWithTokens
			? true
			: undefined;

	const hasOptions = context.allOptions.length > 0;

	return (
		<div className={`flex min-w-0 items-center gap-1 ${className}`}>
			<div className="flex min-w-0">
				{hasOptions ? (
					<ModelDropdown
						selectedModel={model}
						setSelectedModel={context.handleSetSelectedModel}
						allOptions={context.allOptions}
						modelSelectionSource={context.modelSelectionSource}
						onUseApplicationModel={context.useApplicationModel}
						manageModelsHref={manageModelsHref}
						manageModelsLabel="Create/Manage"
						triggerLabelPrefix="Model"
					/>
				) : (
					<ModelSetupAction context={context} href={manageModelsHref} />
				)}
			</div>

			{hasOptions ? (
				<div className="min-w-0">
					{reasoningType === ReasoningType.HybridWithTokens ? (
						<HybridReasoningDropdown
							isReasoningEnabled={context.isHybridReasoningEnabled}
							preference={hybridPreference}
							tokens={reasoning?.tokens}
							setIsReasoningEnabled={context.handleSetIsHybridReasoningEnabled}
							setTokens={context.setHybridTokens}
						/>
					) : reasoningType === ReasoningType.SingleWithLevels ? (
						<SingleReasoningDropdown
							reasoningLevel={reasoning?.level !== '' ? reasoning?.level : ReasoningLevel.Medium}
							levelOptions={context.reasoningLevelOptions}
							setReasoningLevel={context.setReasoningLevel}
						/>
					) : showTemperature && modelSupportsTemperatureControl(model) ? (
						<TemperatureDropdown
							temperature={model.requestPatch?.defaults?.temperature}
							setTemperature={context.setTemperature}
						/>
					) : null}
				</div>
			) : null}

			{onOpenModelSettings ? (
				<ComposerSettingsButton
					label="Model settings"
					onClick={onOpenModelSettings}
					disabled={settingsDisabled || !hasOptions}
				/>
			) : null}
		</div>
	);
}
