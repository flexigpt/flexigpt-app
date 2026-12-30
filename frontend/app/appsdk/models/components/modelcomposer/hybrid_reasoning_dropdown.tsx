import { useState } from 'react';
import { LuCheck } from 'react-icons/lu';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import { parseOptionalPositiveInteger } from '@/appsdk/app/lib/number_utils';
import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	actionTriggerMenuFieldCardClasses,
	actionTriggerMenuFieldInputClasses,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
	actionTriggerMenuMetaClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerCurrentSettingPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import { DEFAULT_REASONING_TOKENS } from '@/appsdk/models/spec/model';

const TOKEN_PRESETS = [DEFAULT_REASONING_TOKENS, 8192, 32000] as const;

function reasoningLabel(preference: boolean | undefined, enabled: boolean, tokens: number | undefined): string {
	if (preference === undefined) {
		return 'Default';
	}
	if (!enabled) {
		return 'Off';
	}
	return tokens === undefined ? 'On' : `${tokens.toLocaleString()} tokens`;
}

export function HybridReasoningDropdown({
	isReasoningEnabled,
	preference,
	tokens,
	setIsReasoningEnabled,
	setTokens,
}: {
	isReasoningEnabled: boolean;
	preference?: boolean;
	tokens?: number;
	setIsReasoningEnabled: (enabled?: boolean) => void;
	setTokens: (tokens?: number) => void;
}) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const open = useStoreState(menu, 'open');
	const [customError, setCustomError] = useState<string | null>(null);
	const label = reasoningLabel(preference, isReasoningEnabled, tokens);

	const useDefault = () => {
		setTokens(undefined);
		setIsReasoningEnabled(undefined);
		setCustomError(null);
		menu.hide();
	};

	const disableReasoning = () => {
		setTokens(undefined);
		setIsReasoningEnabled(false);
		setCustomError(null);
		menu.hide();
	};

	const enableReasoning = (nextTokens?: number) => {
		setIsReasoningEnabled(true);
		setTokens(nextTokens);
		setCustomError(null);
		menu.hide();
	};

	const commitCustomTokens = (rawValue: string): boolean => {
		const parsed = parseOptionalPositiveInteger(rawValue);

		if (parsed === undefined) {
			enableReasoning(undefined);
			return true;
		}
		if (Number.isNaN(parsed) || parsed < DEFAULT_REASONING_TOKENS) {
			setCustomError(`Enter a whole number of at least ${DEFAULT_REASONING_TOKENS.toLocaleString()}.`);
			return false;
		}

		enableReasoning(parsed);
		return true;
	};

	return (
		<div className="flex justify-center">
			<div className="relative">
				<HoverTip content="Choose reasoning effort." placement="top" wrapperElement="div">
					<MenuButton
						store={menu}
						className={`${actionTriggerChipButtonClasses} flex-1 justify-center ${
							open
								? 'border-base-300 bg-base-300/60'
								: preference !== undefined
									? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15'
									: ''
						}`}
					>
						<ActionTriggerChipContent
							label={`Reasoning: ${label}`}
							open={open}
							suffix={isReasoningEnabled && preference === true ? <LuCheck size={14} aria-hidden="true" /> : undefined}
							className="justify-center"
							labelClassName="min-w-0 truncate text-center text-xs font-normal"
						/>
					</MenuButton>
				</HoverTip>

				<ActionTriggerMenu store={menu}>
					<ActionTriggerMenuHeader>
						<div className={actionTriggerMenuHeaderRowClasses}>
							<div className="min-w-0 flex-1 truncate text-xs font-semibold">Reasoning</div>
							<span className={actionTriggerMenuMetaClasses}>{TOKEN_PRESETS.length} effort presets</span>
						</div>
					</ActionTriggerMenuHeader>

					<ActionTriggerMenuBody className="space-y-2">
						<MenuItem className={actionTriggerMenuItemClasses} onClick={useDefault}>
							Default
						</MenuItem>
						<MenuItem className={actionTriggerMenuItemClasses} onClick={disableReasoning}>
							Off
						</MenuItem>
						<MenuItem
							className={actionTriggerMenuItemClasses}
							onClick={() => {
								enableReasoning(undefined);
							}}
						>
							On
						</MenuItem>

						<div className="space-y-1">
							{TOKEN_PRESETS.map(tokenCount => (
								<MenuItem
									key={tokenCount}
									className={actionTriggerMenuItemClasses}
									onClick={() => {
										enableReasoning(tokenCount);
									}}
								>
									{tokenCount.toLocaleString()} tokens
								</MenuItem>
							))}
						</div>

						<div className={actionTriggerMenuFieldCardClasses}>
							<label htmlFor="hybrid-reasoning-token-budget" className="block text-xs font-semibold">
								Custom token budget
							</label>
							<input
								id="hybrid-reasoning-token-budget"
								key={tokens ?? '__default__'}
								data-disable-app-shortcuts="true"
								type="text"
								inputMode="numeric"
								autoComplete="off"
								className={`${actionTriggerMenuFieldInputClasses} ${customError ? 'input-error' : ''}`}
								defaultValue={tokens?.toString() ?? ''}
								placeholder={`At least ${DEFAULT_REASONING_TOKENS.toLocaleString()}`}
								spellCheck={false}
								aria-invalid={customError ? 'true' : undefined}
								onChange={() => {
									setCustomError(null);
								}}
								onClick={event => {
									event.stopPropagation();
								}}
								onBlur={event => {
									commitCustomTokens(event.currentTarget.value);
								}}
								onKeyDown={event => {
									if (event.key !== 'Escape') {
										event.stopPropagation();
									}
									if (event.key === 'Enter') {
										event.preventDefault();
										commitCustomTokens(event.currentTarget.value);
									}
								}}
							/>
							{customError ? (
								<div role="alert" className="text-error mt-1 text-[11px]">
									{customError}
								</div>
							) : null}
						</div>
					</ActionTriggerMenuBody>

					<ComposerCurrentSettingPanel
						label="Current reasoning"
						value={label}
						help="Use Default to defer to the selected model."
						isDefault={preference === undefined}
						onUseDefault={useDefault}
					/>
				</ActionTriggerMenu>
			</div>
		</div>
	);
}
