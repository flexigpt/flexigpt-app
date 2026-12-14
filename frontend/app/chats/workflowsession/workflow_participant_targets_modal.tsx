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
	onClose: () => void;
}

interface BindingOptionsState {
	key: string;
	options: Map<string, WorkflowBindingOption[]>;
}

const EMPTY_WORKFLOW_BINDINGS: WorkflowBindingDescriptor[] = [];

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

export function WorkflowParticipantTargetsModal({
	isOpen,
	sessionID,
	draft,
	onSelectWorkflow,
	onClose,
}: WorkflowParticipantTargetsModalProps) {
	const [changingKey, setChangingKey] = useState<string>();
	const [loadedOptions, setLoadedOptions] = useState<BindingOptionsState>({
		key: '',
		options: new Map(),
	});
	const bindings = useMemo(() => draft.entry?.bindings ?? EMPTY_WORKFLOW_BINDINGS, [draft.entry?.bindings]);
	const replaceableBindings = useMemo(() => bindings.filter(binding => binding.allowReplacement), [bindings]);
	const selection = draft.selection;
	const unavailableBindingKeys = useMemo(
		() => Object.keys(selection?.bindings ?? {}).filter(key => !bindings.some(binding => binding.key === key)),
		[bindings, selection?.bindings]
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

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Workflow bindings"
					description="Selections affect future admissions. Accepted work keeps its captured targets."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					<p className="text-base-content/70 text-xs">
						Each control addresses one declared binding. Reset removes the explicit selection and restores its declared
						fallback. Call-specific target changes remain available under Execution destinations.
					</p>

					{unavailableBindingKeys.length > 0 ? (
						<section className="border-warning/30 bg-warning/10 space-y-2 rounded-xl border p-3">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div>
									<h2 className="text-sm font-medium">Unavailable binding selections</h2>
									<p className="text-base-content/70 mt-1 text-xs">
										These saved choices no longer belong to the selected Workflow. Reset them before starting another
										execution.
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
											<div className="text-xs font-medium">Unavailable binding choice {index + 1}</div>
											<div className="text-base-content/60 mt-1 text-xs">
												The saved target no longer applies to the selected Workflow.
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
									Effective selection: {effective?.displayName || familyLabel(binding.targetFamily)}
								</p>
								{binding.mcpToolName ? (
									<p className="text-base-content/70 text-xs">Declared MCP Tool: {binding.mcpToolName}</p>
								) : null}

								{binding.allowReplacement ? (
									<label className="block">
										<span className="text-xs font-medium">Selection for future admissions</span>
										<select
											data-disable-chat-shortcuts="true"
											className="select mt-2 w-full rounded-xl"
											value={selectedKey}
											disabled={loading || changingKey !== undefined || optionQueryUnavailable}
											onChange={event => {
												const option = options.find(
													candidate => artifactRefKey(candidate.selection) === event.currentTarget.value
												);
												void selectTarget(binding.key, option);
											}}
										>
											<option value="">
												{binding.default?.displayName
													? `Inherited: ${binding.default.displayName}`
													: 'Use declared fallback'}
											</option>
											{explicit && !selected ? (
												<option value={selectedKey}>Unavailable explicit selection</option>
											) : null}
											{options.map(option => (
												<option
													key={artifactRefKey(option.selection)}
													value={artifactRefKey(option.selection)}
													disabled={option.availability !== WorkflowOptionAvailability.Available}
												>
													{option.displayName || familyLabel(binding.targetFamily)}
													{option.availability === WorkflowOptionAvailability.Available ? '' : ' (unavailable)'}
												</option>
											))}
										</select>
									</label>
								) : (
									<p className="text-base-content/60 text-xs">
										This declared binding is fixed. Call-specific overrides are separate.
									</p>
								)}

								<p className="text-base-content/60 text-xs">
									{explicit ? 'Explicit binding selection' : 'Inherited binding selection'}
								</p>
								{selected?.availabilityReason || effective?.availabilityReason ? (
									<p className="text-warning text-xs">
										{selected?.availabilityReason ?? effective?.availabilityReason}
									</p>
								) : null}
								{loading && binding.allowReplacement ? (
									<output className="text-base-content/60 block text-xs">Loading compatible choices…</output>
								) : null}
								{optionQueryUnavailable ? (
									<p className="text-warning text-xs">
										Compatible choices are unavailable. Reopening this view refreshes them.
									</p>
								) : null}
							</section>
						);
					})}

					{bindings.length === 0 ? (
						<p className="text-base-content/60 text-sm">This Workflow declares no callable bindings.</p>
					) : null}
				</div>

				<ModalActions>
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
