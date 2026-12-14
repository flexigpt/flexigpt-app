import { useEffect, useMemo, useState } from 'react';
import { FiCheck, FiLayers, FiRefreshCw } from 'react-icons/fi';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';

import type { SessionID } from '@/spec/session/base_core';
import type {
	WorkflowBindingDescriptor,
	WorkflowBindingOption,
	WorkflowSelectionRequest,
} from '@/spec/session/workflow_base';
import { artifactRefKey } from '@/spec/artifact';
import {
	WorkflowBindingTargetFamily,
	WorkflowOptionAvailability,
	workflowSelectionKey,
} from '@/spec/session/workflow_base';

import { omitManyKeys } from '@/lib/obj_utils';

import { workflowSessionManagementAPI } from '@/apis/baseapi';
import { loadWorkflowTargetCandidates } from '@/apis/workflow_target_candidates';

import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
} from '@/components/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/components/composer_dropdown_selected_panel';
import { HoverTip } from '@/components/hover_tip';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';

interface AgentSelectorProps {
	draft: WorkflowSessionDraft;
	sessionID?: SessionID;
	disabled?: boolean;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
}

interface LoadedAgentOptions {
	key: string;
	values: Record<string, WorkflowBindingOption[]>;
}

const EMPTY_AGENT_OPTIONS: Record<string, WorkflowBindingOption[]> = {};

function optionKey(option: WorkflowBindingOption): string {
	return artifactRefKey(option.selection);
}

function mergeOptions(
	declared: WorkflowBindingOption[],
	loaded: WorkflowBindingOption[] | undefined
): WorkflowBindingOption[] {
	const byKey = new Map<string, WorkflowBindingOption>();

	for (const option of declared) {
		byKey.set(optionKey(option), option);
	}
	for (const option of loaded ?? []) {
		byKey.set(optionKey(option), option);
	}

	return [...byKey.values()].toSorted((left, right) =>
		left.displayName.localeCompare(right.displayName, undefined, {
			numeric: true,
			sensitivity: 'base',
		})
	);
}

function selectionForBinding(
	selection: WorkflowSelectionRequest,
	binding: WorkflowBindingDescriptor,
	nextTarget?: WorkflowBindingOption['selection']
): WorkflowSelectionRequest {
	let bindings = { ...selection.bindings };

	if (nextTarget) {
		bindings[binding.key] = nextTarget;
	} else {
		bindings = omitManyKeys(bindings, [binding.key]);
	}

	return {
		workflow: selection.workflow,
		...(Object.keys(bindings).length > 0 ? { bindings } : {}),
	};
}

function selectedAgentLabel(
	binding: WorkflowBindingDescriptor,
	selection: WorkflowSelectionRequest,
	options: WorkflowBindingOption[]
): string {
	const explicit = selection.bindings?.[binding.key];

	if (explicit) {
		return (
			options.find(option => optionKey(option) === artifactRefKey(explicit))?.displayName ?? 'Saved choice unavailable'
		);
	}

	return binding.effective?.displayName || binding.default?.displayName || 'Workflow choice';
}

export function AgentSelector({ draft, sessionID, disabled = false, onSelectWorkflow }: AgentSelectorProps) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const open = useStoreState(menu, 'open');
	const [loadedOptions, setLoadedOptions] = useState<LoadedAgentOptions>({
		key: '',
		values: {},
	});
	const [loading, setLoading] = useState(false);
	const [loadError, setLoadError] = useState<string>();
	const [changingBindingKey, setChangingBindingKey] = useState<string>();

	const selection = draft.selection;
	const agentBindings = useMemo(
		() => (draft.entry?.bindings ?? []).filter(binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent),
		[draft.entry?.bindings]
	);
	const replaceableBindings = useMemo(() => agentBindings.filter(binding => binding.allowReplacement), [agentBindings]);
	const requestKey = JSON.stringify([
		sessionID ?? '',
		workflowSelectionKey(selection),
		replaceableBindings.map(binding => binding.key),
	]);

	useEffect(() => {
		if (!open || !selection || replaceableBindings.length === 0) {
			return;
		}

		let active = true;
		// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setLoading(true);
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setLoadError(undefined);

		void loadWorkflowTargetCandidates()
			.then(candidates =>
				Promise.allSettled(
					replaceableBindings.map(async binding => ({
						key: binding.key,
						options: await workflowSessionManagementAPI.listWorkflowBindingOptions({
							...(sessionID ? { sessionID } : {}),
							selection,
							bindingKey: binding.key,
							candidates,
						}),
					}))
				)
			)
			.then(results => {
				if (!active) {
					return;
				}

				const values: Record<string, WorkflowBindingOption[]> = {};
				for (const result of results) {
					if (result.status === 'fulfilled') {
						values[result.value.key] = result.value.options;
					}
				}

				setLoadedOptions({ key: requestKey, values });
				if (results.some(result => result.status === 'rejected')) {
					setLoadError('Some agent choices could not be refreshed.');
				}
			})
			.catch(() => {
				if (active) {
					setLoadedOptions({ key: requestKey, values: {} });
					setLoadError('Agent choices could not be refreshed.');
				}
			})
			.finally(() => {
				if (active) {
					setLoading(false);
				}
			});

		return () => {
			active = false;
		};
	}, [open, replaceableBindings, requestKey, selection, sessionID]);

	const loadedByBinding = loadedOptions.key === requestKey ? loadedOptions.values : EMPTY_AGENT_OPTIONS;

	const chooseAgent = async (
		binding: WorkflowBindingDescriptor,
		target?: WorkflowBindingOption['selection']
	): Promise<void> => {
		if (!selection || changingBindingKey !== undefined || disabled) {
			return;
		}

		const next = selectionForBinding(selection, binding, target);
		setChangingBindingKey(binding.key);

		try {
			const accepted = onSelectWorkflow ? await onSelectWorkflow(next) : true;
			if (!accepted) {
				return;
			}

			draft.selectWorkflow(next, {
				committed: draft.selectionIsPersisted && onSelectWorkflow !== undefined,
			});
			menu.hide();
		} finally {
			setChangingBindingKey(undefined);
		}
	};

	const triggerLabel = draft.loading
		? 'Agent: Loading'
		: agentBindings.length === 0
			? 'Agent: None'
			: `Agent: ${draft.agentSelectionLabel}`;

	return (
		<div className="relative w-full">
			<HoverTip
				content="Choose the agent used by the next run."
				placement="top"
				wrapperElement="div"
				wrapperClassName="w-full"
			>
				<MenuButton
					store={menu}
					disabled={disabled || changingBindingKey !== undefined}
					className={`${actionTriggerChipButtonClasses} w-full justify-center ${
						agentBindings.length > 0 ? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15' : ''
					}`}
					aria-label={triggerLabel}
				>
					<ActionTriggerChipContent
						icon={<FiLayers size={14} />}
						label={triggerLabel}
						open={open}
						suffix={changingBindingKey ? <span className="loading loading-spinner loading-xs" /> : undefined}
						className="w-full justify-center"
						labelClassName="min-w-0 truncate text-center text-xs font-normal"
					/>
				</MenuButton>
			</HoverTip>

			<ActionTriggerMenu store={menu}>
				<ActionTriggerMenuHeader>
					<div className={actionTriggerMenuHeaderRowClasses}>
						<span className="min-w-0 flex-1 truncate text-xs font-semibold">Agents</span>
						<button
							type="button"
							className="btn btn-ghost btn-xs rounded-lg"
							disabled={!selection || loading || changingBindingKey !== undefined}
							onClick={() => {
								setLoadedOptions({ key: '', values: {} });
							}}
							title="Refresh agent choices"
						>
							<FiRefreshCw size={13} />
						</button>
					</div>

					{loadError ? <div className="alert alert-warning rounded-xl text-xs">{loadError}</div> : null}
				</ActionTriggerMenuHeader>

				<ActionTriggerMenuBody className="space-y-2">
					{draft.loading ? (
						<div className={`${actionTriggerMenuItemClasses} text-base-content/60 cursor-default`}>
							Loading agent choices…
						</div>
					) : agentBindings.length === 0 ? (
						<div className={`${actionTriggerMenuItemClasses} text-base-content/60 cursor-default`}>
							This workflow does not use an agent.
						</div>
					) : (
						agentBindings.map(binding => {
							const options = mergeOptions(binding.options, loadedByBinding[binding.key]);
							const explicit = selection?.bindings?.[binding.key];
							const currentLabel = selection ? selectedAgentLabel(binding, selection, options) : 'Workflow choice';

							return (
								<section key={binding.key} className="border-base-content/10 bg-base-100 rounded-xl border p-2">
									<div className="mb-2 flex min-w-0 items-start justify-between gap-2">
										<div className="min-w-0">
											<div className="truncate text-xs font-medium">{binding.displayName || 'Agent'}</div>
											{binding.description ? (
												<div className="text-base-content/60 mt-1 text-[11px]">{binding.description}</div>
											) : null}
										</div>
										<span className="badge badge-ghost badge-xs">Current: {currentLabel}</span>
									</div>

									{binding.allowReplacement ? (
										<div className="space-y-1">
											<MenuItem
												store={menu}
												hideOnClick={false}
												disabled={!selection || changingBindingKey !== undefined}
												className={actionTriggerMenuItemClasses}
												onClick={() => {
													void chooseAgent(binding);
												}}
											>
												<span className="min-w-0 flex-1 truncate">
													Use workflow choice
													{binding.default?.displayName ? `: ${binding.default.displayName}` : ''}
												</span>
												{!explicit ? <FiCheck size={14} className="shrink-0" /> : null}
											</MenuItem>

											{options.map(option => {
												const available = option.availability === WorkflowOptionAvailability.Available;
												const selected = explicit && optionKey(option) === artifactRefKey(explicit);

												return (
													<MenuItem
														key={optionKey(option)}
														store={menu}
														hideOnClick={false}
														disabled={!available || !selection || changingBindingKey !== undefined}
														className={actionTriggerMenuItemClasses}
														title={option.availabilityReason}
														onClick={() => {
															if (available) {
																void chooseAgent(binding, option.selection);
															}
														}}
													>
														<span className="min-w-0 flex-1 truncate">{option.displayName}</span>
														{selected ? <FiCheck size={14} className="shrink-0" /> : null}
														{!available ? <span className="badge badge-warning badge-xs">Unavailable</span> : null}
													</MenuItem>
												);
											})}

											{loading && options.length === 0 ? (
												<output className="text-base-content/60 block px-2 py-1 text-xs">
													Loading compatible agents…
												</output>
											) : null}
										</div>
									) : (
										<p className="text-base-content/60 text-xs">This agent is fixed by the workflow.</p>
									)}
								</section>
							);
						})
					)}
				</ActionTriggerMenuBody>

				<ComposerDropdownSelectedPanel
					label="Current agent"
					ariaLabel="Current agent"
					isEmpty={agentBindings.length === 0}
					emptyLabel="The selected workflow does not declare an agent."
					help="Agent choices apply to the next run. Earlier results do not change."
				>
					{agentBindings.map(binding => {
						const options = mergeOptions(binding.options, loadedByBinding[binding.key]);

						return (
							<div
								key={binding.key}
								className="bg-base-200 flex min-w-0 items-center gap-2 rounded-xl px-2 py-1 text-xs"
							>
								<span className="min-w-0 flex-1 truncate">
									{binding.displayName || 'Agent'}:{' '}
									{selection ? selectedAgentLabel(binding, selection, options) : 'Workflow choice'}
								</span>
								<span className="badge badge-ghost badge-xs">
									{selection?.bindings?.[binding.key] ? 'Conversation choice' : 'Workflow choice'}
								</span>
							</div>
						);
					})}
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>
		</div>
	);
}
