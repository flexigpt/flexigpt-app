import { useEffect, useMemo, useState } from 'react';

import type { SessionArtifactSelection, SessionID } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import type {
	WorkflowBindingDescriptor,
	WorkflowBindingOption,
	WorkflowSelectionRequest,
} from '@/spec/session/workflow_base';
import { artifactRefKey } from '@/spec/artifact';
import { WorkflowBindingTargetFamily, WorkflowOptionAvailability } from '@/spec/session/workflow_base';

import { omitManyKeys } from '@/lib/obj_utils';

import type { AgentCatalogOption } from '@/apis/agent_management';
import { mcpManagementAPI, toolManagementAPI, workflowSessionManagementAPI } from '@/apis/baseapi';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { workflowSelectionKey } from '@/chats/workflowsession/workflow_input';

interface WorkflowParticipantTargetsModalProps {
	isOpen: boolean;
	sessionID?: SessionID;
	draft: WorkflowSessionDraft;
	agents: AgentCatalogOption[];
	models: UIModelOption[];
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	onClose: () => void;
}

interface BindingOptionsState {
	key: string;
	options: Map<string, WorkflowBindingOption[]>;
}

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

function uniqueSelections(values: SessionArtifactSelection[]): SessionArtifactSelection[] {
	const byKey = new Map<string, SessionArtifactSelection>();
	for (const value of values) {
		byKey.set(artifactRefKey(value), value);
	}
	return [...byKey.values()];
}

export function WorkflowParticipantTargetsModal({
	isOpen,
	sessionID,
	draft,
	agents,
	models,
	onSelectWorkflow,
	onClose,
}: WorkflowParticipantTargetsModalProps) {
	const [changingKey, setChangingKey] = useState<string>();
	const [loadedOptions, setLoadedOptions] = useState<BindingOptionsState>({
		key: '',
		options: new Map(),
	});
	const bindings = draft.entry?.bindings ?? [];
	const selection = draft.selection;
	const selectionKey = workflowSelectionKey(selection);
	const candidates = useMemo(
		() =>
			uniqueSelections([
				...agents.map(agent => ({
					...agent.ref,
					expectedRevision: agent.agent.revision,
					...(agent.agent.definitionDigest ? { expectedDigest: agent.agent.definitionDigest } : {}),
				})),
				...models.flatMap(model =>
					model.model
						? [
								{
									...model.model,
									...(model.modelArtifactRevision === undefined
										? {}
										: { expectedRevision: model.modelArtifactRevision }),
									...(model.modelDefinitionDigest ? { expectedDigest: model.modelDefinitionDigest } : {}),
								},
							]
						: []
				),
			]),
		[agents, models]
	);
	const candidatesKey = JSON.stringify(candidates);
	const bindingKey = JSON.stringify(bindings.map(binding => [binding.key, binding.allowReplacement]));
	const requestKey = JSON.stringify([sessionID, selectionKey, candidatesKey, bindingKey]);

	useEffect(() => {
		if (!isOpen || !selection) {
			return;
		}

		let active = true;

		void (async () => {
			const [tools, workflows, mcp] = await Promise.allSettled([
				toolManagementAPI.listComposerSelectableTools(),
				workflowSessionManagementAPI.listWorkflowOptions(),
				mcpManagementAPI.listComposerMCPDeclarations(),
			]);

			const allCandidates = uniqueSelections([
				...candidates,
				...(tools.status === 'fulfilled'
					? tools.value.flatMap(tool =>
							tool.target.artifact
								? [
										{
											...tool.target.artifact,
											expectedRevision: tool.toolDefinition.artifact.revision,
											expectedDigest: tool.toolDefinition.definitionDigest,
										},
									]
								: []
						)
					: []),
				...(workflows.status === 'fulfilled' ? workflows.value.map(workflow => workflow.workflow) : []),
				...(mcp.status === 'fulfilled'
					? mcp.value.flatMap(declaration =>
							declaration.servers.map(server => ({
								...server.ref,
								expectedRevision: server.artifact.revision,
								...(server.artifact.resolvedDefinition ? { expectedDigest: server.artifact.resolvedDefinition } : {}),
							}))
						)
					: []),
			]);

			const results = await Promise.allSettled(
				bindings
					.filter(binding => binding.allowReplacement)
					.map(async binding => ({
						key: binding.key,
						options: await workflowSessionManagementAPI.listWorkflowBindingOptions({
							sessionID,
							selection,
							bindingKey: binding.key,
							candidates: allCandidates,
						}),
					}))
			);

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
		})();

		return () => {
			active = false;
		};
		// Request-owned values are represented by the semantic keys.
		// oxlint-disable-next-line react/exhaustive-deps
	}, [isOpen, requestKey]);

	if (!isOpen || !selection) {
		return null;
	}

	const loading = loadedOptions.key !== requestKey;

	const selectTarget = async (binding: WorkflowBindingDescriptor, option?: WorkflowBindingOption) => {
		if (changingKey !== undefined) {
			return;
		}

		const nextBindings = option
			? { ...selection.bindings, [binding.key]: option.selection }
			: omitManyKeys(selection.bindings ?? {}, [binding.key]);
		const next: WorkflowSelectionRequest = {
			workflow: selection.workflow,
			bindings: nextBindings,
		};

		setChangingKey(binding.key);
		try {
			const accepted = onSelectWorkflow ? await onSelectWorkflow(next) : true;
			if (accepted) {
				draft.selectWorkflow(next);
			}
		} finally {
			setChangingKey(undefined);
		}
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
												void selectTarget(binding, option);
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
