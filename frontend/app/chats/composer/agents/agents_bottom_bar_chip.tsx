import { useEffect, useMemo, useState } from 'react';
import { LuArrowRight, LuCheck, LuLayers, LuRefreshCw } from 'react-icons/lu';

import { MenuButton, MenuItem, useMenuStore, useStoreState } from '@ariakit/react';
import { Link } from 'react-router';

import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type {
	WorkflowBindingDescriptor,
	WorkflowBindingOption,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/spec/workflow_base';
import {
	actionTriggerChipButtonClasses,
	ActionTriggerChipContent,
	ActionTriggerMenu,
	ActionTriggerMenuBody,
	ActionTriggerMenuHeader,
	actionTriggerMenuHeaderRowClasses,
	actionTriggerMenuItemClasses,
} from '@/appsdk/app/components/patterns/action_trigger_chip';
import { ComposerDropdownSelectedPanel } from '@/appsdk/app/components/patterns/composer_dropdown_selected_panel';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';
import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';
import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';
import {
	WorkflowBindingTargetFamily,
	WorkflowOptionAvailability,
	workflowSelectionKey,
} from '@/appsdk/sessions/spec/workflow_base';

import type { WorkflowSessionDraft } from '@/chats/composer/workflows/use_workflow_draft';

interface AgentSelectorProps {
	draft: WorkflowSessionDraft;
	sessionID?: SessionID;
	disabled?: boolean;
}

interface LoadedAgentOptions {
	key: string;
	values: Record<string, WorkflowBindingOption[]>;
	error?: string;
}

const EMPTY_AGENT_OPTIONS: Record<string, WorkflowBindingOption[]> = {};

function optionKey(option: WorkflowBindingOption): string {
	return artifactRefKey(option.selection);
}

function optionDescription(option: unknown): string | undefined {
	if (!option || typeof option !== 'object' || Array.isArray(option)) {
		return undefined;
	}

	const description = (option as { description?: unknown }).description;
	return typeof description === 'string' && description.trim() ? description.trim() : undefined;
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
		const previous = byKey.get(optionKey(option));
		const description = optionDescription(option) ?? optionDescription(previous);
		byKey.set(optionKey(option), {
			...previous,
			...option,
			...(description ? { description } : {}),
		});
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

export function AgentSelector({ draft, sessionID, disabled = false }: AgentSelectorProps) {
	const menu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const open = useStoreState(menu, 'open');
	const [loadedOptions, setLoadedOptions] = useState<LoadedAgentOptions>({
		key: '',
		values: {},
	});
	const [refreshRevision, setRefreshRevision] = useState(0);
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
		refreshRevision,
	]);
	const loading = open && selection !== undefined && replaceableBindings.length > 0 && loadedOptions.key !== requestKey;
	const loadError = loadedOptions.key === requestKey ? loadedOptions.error : undefined;

	useEffect(() => {
		if (!open || !selection || replaceableBindings.length === 0) {
			return;
		}

		let active = true;

		void workflowSessionAppAPI
			.listWorkflowTargetCandidates()
			.then(candidates =>
				Promise.allSettled(
					replaceableBindings.map(async binding => ({
						key: binding.key,
						options: await workflowSessionAppAPI.listWorkflowBindingOptions({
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

				setLoadedOptions({
					key: requestKey,
					values,
					...(results.some(result => result.status === 'rejected')
						? { error: 'Some agent choices could not be refreshed.' }
						: {}),
				});
			})
			.catch(() => {
				if (active) {
					setLoadedOptions({
						key: requestKey,
						values: {},
						error: 'Agent choices could not be refreshed.',
					});
				}
			});

		return () => {
			active = false;
		};
	}, [open, replaceableBindings, requestKey, selection, sessionID]);

	const loadedByBinding = loadedOptions.key === requestKey ? loadedOptions.values : EMPTY_AGENT_OPTIONS;
	const selectedAgentSummaries = useMemo(
		() =>
			agentBindings.map(binding => {
				const explicit = selection?.bindings?.[binding.key];
				const options = mergeOptions(binding.options, loadedByBinding[binding.key]);
				const selected = explicit
					? options.find(option => optionKey(option) === artifactRefKey(explicit))
					: (binding.effective ?? binding.default);

				return {
					key: binding.key,
					label: selected?.displayName || binding.displayName || 'Agent',
					description: optionDescription(selected),
					custom: Boolean(explicit),
				};
			}),
		[agentBindings, loadedByBinding, selection?.bindings]
	);

	const chooseAgent = (binding: WorkflowBindingDescriptor, target?: WorkflowBindingOption['selection']): void => {
		if (!selection || changingBindingKey !== undefined || disabled) {
			return;
		}

		const next = selectionForBinding(selection, binding, target);
		setChangingBindingKey(binding.key);

		try {
			draft.selectWorkflow(next);
			menu.hide();
		} finally {
			setChangingBindingKey(undefined);
		}
	};

	if (!draft.loading && agentBindings.length === 0) {
		return null;
	}

	const selectedLabel =
		selectedAgentSummaries.length === 1 ? selectedAgentSummaries[0].label : `${selectedAgentSummaries.length} agents`;
	const triggerLabel = draft.loading
		? 'Agent: Loading'
		: agentBindings.length === 0
			? 'Agent: None'
			: `Agent: ${selectedLabel}`;

	return (
		<div className="relative">
			<HoverTip content="Choose the agent used by the next run." placement="top" wrapperElement="div">
				<MenuButton
					store={menu}
					disabled={disabled || changingBindingKey !== undefined}
					className={`${actionTriggerChipButtonClasses} w-full justify-center ${
						agentBindings.length > 0 ? 'border-secondary/50 bg-secondary/10 hover:bg-secondary/15' : ''
					}`}
					aria-label={triggerLabel}
				>
					<ActionTriggerChipContent
						icon={<LuLayers size={14} />}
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
						<div className="flex shrink-0 items-center gap-1">
							<Link
								to="/agents"
								className="btn btn-ghost btn-xs rounded-lg"
								onClick={() => {
									menu.hide();
								}}
							>
								Create/Manage
								<LuArrowRight size={12} />
							</Link>
							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								disabled={!selection || loading || changingBindingKey !== undefined}
								onClick={() => {
									setRefreshRevision(current => current + 1);
								}}
								title="Refresh agent choices"
							>
								<LuRefreshCw size={12} className={loading ? 'animate-spin' : undefined} />
								<span className="ml-1">Refresh</span>
							</button>
						</div>
					</div>

					<p className="text-base-content/60 text-xs">Choose the agent used by the next response.</p>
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
							const options = mergeOptions(binding.options, loadedByBinding[binding.key]).filter(
								option => option.availability === WorkflowOptionAvailability.Available
							);
							const explicit = selection?.bindings?.[binding.key];

							return (
								<div key={binding.key} className="space-y-1">
									{agentBindings.length > 1 ? (
										<div className="text-base-content/60 px-2 pt-1 text-[11px] font-semibold">
											{binding.displayName || 'Agent'}
										</div>
									) : null}

									{binding.allowReplacement ? (
										<>
											<MenuItem
												store={menu}
												hideOnClick={false}
												disabled={!selection || changingBindingKey !== undefined}
												className={actionTriggerMenuItemClasses}
												onClick={() => {
													chooseAgent(binding);
												}}
											>
												<div className="min-w-0 flex-1">
													<div className="truncate">
														Use default agent
														{binding.default?.displayName ? `: ${binding.default.displayName}` : ''}
													</div>
													<p className="text-base-content/60 mt-1 line-clamp-2 text-xs">
														{optionDescription(binding.default) || ''}
													</p>
												</div>
												{!explicit ? <LuCheck size={14} className="shrink-0" /> : null}
											</MenuItem>

											{options.map(option => {
												const selected = explicit && optionKey(option) === artifactRefKey(explicit);

												return (
													<MenuItem
														key={optionKey(option)}
														store={menu}
														hideOnClick={false}
														disabled={!selection || changingBindingKey !== undefined}
														className={actionTriggerMenuItemClasses}
														onClick={() => {
															chooseAgent(binding, option.selection);
														}}
													>
														<div className="min-w-0 flex-1">
															<div className="truncate">{option.displayName}</div>
															<div
																className="text-base-content/60 mt-1 line-clamp-2 text-xs"
																title={optionDescription(option)}
															>
																{optionDescription(option) || ''}
															</div>
														</div>
														{selected ? <LuCheck size={14} className="shrink-0" /> : null}
													</MenuItem>
												);
											})}

											{!loading && options.length === 0 ? (
												<output className="text-base-content/60 block px-2 py-1 text-xs">
													No other agents are available.
												</output>
											) : null}
										</>
									) : (
										<div className="px-2 py-1 text-xs">
											<div>{binding.effective?.displayName || binding.default?.displayName || 'Default agent'}</div>
											<p className="text-base-content/60 mt-1">
												{optionDescription(binding.effective ?? binding.default) || ''}
											</p>
											<p className="text-base-content/60 mt-1">Selected by this workflow.</p>
										</div>
									)}
								</div>
							);
						})
					)}
				</ActionTriggerMenuBody>

				<ComposerDropdownSelectedPanel
					label="Current agent"
					ariaLabel="Current agent"
					isEmpty={selectedAgentSummaries.length === 0}
					emptyLabel="This message does not use an agent."
					help="The selected agent applies to the next response. Earlier responses do not change."
					summary={
						selectedAgentSummaries.length > 0 ? (
							<span>
								{selectedAgentSummaries.length} selected
								{selectedAgentSummaries.some(agent => agent.custom) ? ' · custom choice' : ''}
							</span>
						) : undefined
					}
				>
					{selectedAgentSummaries.map(agent => (
						<div key={agent.key} className="bg-base-200 flex min-w-0 items-start gap-2 rounded-xl px-2 py-1">
							<LuLayers size={13} className="mt-0.5 shrink-0" />
							<div className="min-w-0 flex-1">
								<div className="truncate text-xs font-medium">{agent.label}</div>
								{agent.description ? (
									<div className="text-base-content/60 mt-1 text-xs">{agent.description}</div>
								) : null}
							</div>
						</div>
					))}
				</ComposerDropdownSelectedPanel>
			</ActionTriggerMenu>
		</div>
	);
}
