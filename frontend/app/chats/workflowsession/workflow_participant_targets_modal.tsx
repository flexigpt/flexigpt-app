import { useEffect, useMemo, useState } from 'react';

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

import { Dropdown } from '@/components/dropdown';
import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';

interface WorkflowParticipantTargetsModalProps {
	isOpen: boolean;
	sessionID?: SessionID;
	draft: WorkflowSessionDraft;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	excludeAgentBindings?: boolean;
	embedded?: boolean;
	onClose: () => void;
}

interface BindingOptionsState {
	key: string;
	options: Map<string, WorkflowBindingOption[]>;
}

const EMPTY_WORKFLOW_BINDINGS: WorkflowBindingDescriptor[] = [];
const USE_WORKFLOW_CHOICE = '__use_workflow_choice__';

function familyLabel(family: WorkflowBindingTargetFamily): string {
	switch (family) {
		case WorkflowBindingTargetFamily.Agent:
			return 'Agent';
		case WorkflowBindingTargetFamily.Model:
			return 'Model';
		case WorkflowBindingTargetFamily.Tool:
			return 'Tool';
		case WorkflowBindingTargetFamily.MCPTool:
			return 'MCP server';
		case WorkflowBindingTargetFamily.Workflow:
			return 'Workflow';
	}
}

function bindingChoiceItems(
	binding: WorkflowBindingDescriptor,
	options: WorkflowBindingOption[],
	explicit: WorkflowBindingOption['selection'] | undefined
): Record<string, { isEnabled: boolean; displayName: string }> {
	const inheritedLabel = binding.default?.displayName
		? `Use workflow choice: ${binding.default.displayName}`
		: 'Use workflow choice';
	const items: Record<string, { isEnabled: boolean; displayName: string }> = {
		[USE_WORKFLOW_CHOICE]: {
			isEnabled: true,
			displayName: inheritedLabel,
		},
	};

	for (const option of options) {
		items[artifactRefKey(option.selection)] = {
			isEnabled: option.availability === WorkflowOptionAvailability.Available,
			displayName: option.displayName,
		};
	}

	if (explicit && !items[artifactRefKey(explicit)]) {
		items[artifactRefKey(explicit)] = { isEnabled: false, displayName: 'Saved choice unavailable' };
	}

	return items;
}

export function WorkflowParticipantTargetsModal({
	isOpen,
	sessionID,
	draft,
	onSelectWorkflow,
	excludeAgentBindings = false,
	embedded = false,
	onClose,
}: WorkflowParticipantTargetsModalProps) {
	const [changingKey, setChangingKey] = useState<string>();
	const [loadedOptions, setLoadedOptions] = useState<BindingOptionsState>({
		key: '',
		options: new Map(),
	});
	const declaredBindings = useMemo(() => draft.entry?.bindings ?? EMPTY_WORKFLOW_BINDINGS, [draft.entry?.bindings]);
	const bindings = useMemo(
		() =>
			excludeAgentBindings
				? declaredBindings.filter(binding => binding.targetFamily !== WorkflowBindingTargetFamily.Agent)
				: declaredBindings,
		[declaredBindings, excludeAgentBindings]
	);
	const replaceableBindings = useMemo(() => bindings.filter(binding => binding.allowReplacement), [bindings]);
	const selection = draft.selection;
	const unavailableBindingKeys = useMemo(
		() => Object.keys(selection?.bindings ?? {}).filter(key => !declaredBindings.some(binding => binding.key === key)),
		[declaredBindings, selection?.bindings]
	);
	const selectionKey = workflowSelectionKey(selection);
	const bindingKey = JSON.stringify(
		bindings.map(binding => [binding.key, binding.targetFamily, binding.allowReplacement])
	);
	const requestKey = JSON.stringify([sessionID, selectionKey, bindingKey]);

	useEffect(() => {
		if (!isOpen || !selection) {
			return;
		}

		let active = true;

		void loadWorkflowTargetCandidates()
			.then(candidates =>
				Promise.allSettled(
					replaceableBindings.map(async binding => ({
						key: binding.key,
						options: await workflowSessionManagementAPI.listWorkflowBindingOptions({
							sessionID,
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

				setLoadedOptions({
					key: requestKey,
					options: new Map(
						results.flatMap(result =>
							result.status === 'fulfilled' ? [[result.value.key, result.value.options] as const] : []
						)
					),
				});
			})
			.catch(() => {
				if (active) {
					setLoadedOptions({ key: requestKey, options: new Map() });
				}
			});

		return () => {
			active = false;
		};
	}, [isOpen, replaceableBindings, requestKey, selection, sessionID]);

	if (!isOpen || !selection) {
		return null;
	}

	const loading = loadedOptions.key !== requestKey;

	const selectTarget = async (binKey: string, option?: WorkflowBindingOption) => {
		if (changingKey !== undefined) {
			return;
		}

		const nextBindings = option
			? { ...selection.bindings, [binKey]: option.selection }
			: omitManyKeys(selection.bindings ?? {}, [binKey]);
		const next: WorkflowSelectionRequest = {
			workflow: selection.workflow,
			...(Object.keys(nextBindings).length > 0 ? { bindings: nextBindings } : {}),
		};

		setChangingKey(binKey);
		try {
			const accepted = onSelectWorkflow ? await onSelectWorkflow(next) : true;
			if (accepted) {
				draft.selectWorkflow(next, {
					committed: sessionID !== undefined && onSelectWorkflow !== undefined,
				});
			}
		} finally {
			setChangingKey(undefined);
		}
	};

	const resetUnavailableBinding = (binKey: string) => {
		void selectTarget(binKey);
	};

	const title = excludeAgentBindings ? 'Other participants' : 'Participants';
	const description = excludeAgentBindings
		? 'Choose participants for the next run. Agent choices are available from the Agent menu.'
		: 'Choose who takes part the next time you run this workflow.';
	const actions = (
		<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
			Done
		</button>
	);
	const content = (
		<section
			className={
				embedded
					? 'border-base-content/10 bg-base-100 space-y-4 rounded-xl border p-3'
					: 'modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0'
			}
		>
			{embedded ? (
				<div>
					<h2 className="text-sm font-medium">{title}</h2>
					<p className="text-base-content/60 mt-1 text-xs">{description}</p>
				</div>
			) : (
				<ModalHeader title={title} description={description} onClose={onClose} />
			)}

			<div className={embedded ? 'space-y-4' : 'min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6'}>
				<p className="text-base-content/70 text-xs">
					Use the workflow choice unless you need a different participant for the next run.
				</p>

				{unavailableBindingKeys.length > 0 ? (
					<section className="border-warning/30 bg-warning/10 space-y-2 rounded-xl border p-3">
						<div className="flex flex-wrap items-start justify-between gap-2">
							<div>
								<h2 className="text-sm font-medium">Choices that need attention</h2>
								<p className="text-base-content/70 mt-1 text-xs">
									These saved choices are no longer available. Reset them before starting another run.
								</p>
							</div>
							<span className="badge badge-warning badge-sm">{unavailableBindingKeys.length}</span>
						</div>

						<div className="space-y-2">
							{unavailableBindingKeys.map((binKey, index) => (
								<div
									key={binKey}
									className="bg-base-100 flex min-w-0 items-center justify-between gap-3 rounded-lg p-2"
								>
									<div className="min-w-0">
										<div className="text-xs font-medium">Unavailable choice {index + 1}</div>
										<div className="text-base-content/60 mt-1 text-xs">
											This saved participant is no longer available.
										</div>
									</div>
									<button
										type="button"
										className="btn btn-ghost btn-xs shrink-0 rounded-lg"
										disabled={changingKey !== undefined}
										onClick={() => {
											resetUnavailableBinding(binKey);
										}}
									>
										Reset selection
									</button>
								</div>
							))}
						</div>
					</section>
				) : null}

				{bindings.map(binding => {
					const queriedOptions = loading ? undefined : loadedOptions.options.get(binding.key);
					const options = queriedOptions ?? binding.options;
					const explicit = selection.bindings?.[binding.key];
					const selectedKey = explicit ? artifactRefKey(explicit) : '';
					const selected = options.find(option => artifactRefKey(option.selection) === selectedKey);
					const effective = binding.effective;
					const choiceItems = bindingChoiceItems(binding, options, explicit);
					const optionQueryUnavailable = binding.allowReplacement && !loading && queriedOptions === undefined;

					return (
						<section key={binding.key} className="border-base-content/10 bg-base-100 space-y-2 rounded-xl border p-3">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div className="min-w-0">
									<h2 className="text-sm font-medium">{binding.displayName || familyLabel(binding.targetFamily)}</h2>
									{binding.description ? (
										<p className="text-base-content/70 mt-1 text-xs">{binding.description}</p>
									) : null}
								</div>
								<span className="badge badge-ghost badge-sm">{familyLabel(binding.targetFamily)}</span>
							</div>

							<p className="text-base-content/70 text-xs">
								Currently using: {effective?.displayName || 'Workflow choice'}
							</p>
							{binding.mcpToolName ? (
								<p className="text-base-content/70 text-xs">MCP tool: {binding.mcpToolName}</p>
							) : null}

							{binding.allowReplacement ? (
								<div className="block">
									<span className="text-xs font-medium">Use for the next run</span>
									<div className="mt-2">
										<Dropdown<string>
											dropdownItems={choiceItems}
											orderedKeys={[USE_WORKFLOW_CHOICE, ...options.map(option => artifactRefKey(option.selection))]}
											selectedKey={selectedKey || USE_WORKFLOW_CHOICE}
											filterDisabled={false}
											inlineMenu
											maxMenuHeight={240}
											title={`Choose ${binding.displayName || familyLabel(binding.targetFamily)}`}
											getDisplayName={key => choiceItems[key]?.displayName ?? 'Choose a participant'}
											disabled={loading || changingKey !== undefined || optionQueryUnavailable}
											onChange={value => {
												if (value === USE_WORKFLOW_CHOICE) {
													void selectTarget(binding.key);
													return;
												}
												void selectTarget(
													binding.key,
													options.find(candidate => artifactRefKey(candidate.selection) === value)
												);
											}}
										/>
									</div>
								</div>
							) : (
								<p className="text-base-content/60 text-xs">This participant is fixed by the workflow.</p>
							)}

							<p className="text-base-content/60 text-xs">
								{explicit ? 'Custom choice for the next run' : 'Using the workflow choice'}
							</p>
							{selected?.availabilityReason || effective?.availabilityReason ? (
								<p className="text-warning text-xs">{selected?.availabilityReason ?? effective?.availabilityReason}</p>
							) : null}
							{loading && binding.allowReplacement ? (
								<output className="text-base-content/60 block text-xs">Loading compatible choices…</output>
							) : null}
							{optionQueryUnavailable ? (
								<p className="text-warning text-xs">
									Choices could not be refreshed. Close and reopen this panel to try again.
								</p>
							) : null}
						</section>
					);
				})}

				{bindings.length === 0 ? (
					<p className="text-base-content/60 text-sm">This workflow has no participants to change.</p>
				) : null}
			</div>
			{!embedded ? <ModalActions>{actions}</ModalActions> : null}
		</section>
	);

	if (embedded) {
		return content;
	}

	return (
		<ModalDialog isOpen onClose={onClose}>
			{content}
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
