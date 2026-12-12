import { useEffect, useMemo, useState } from 'react';
import { FiCheck, FiCode, FiTrash2 } from 'react-icons/fi';

import type { SessionInvocationDefaultsOverride } from '@/spec/session/base';
import type { SessionArtifactSelection, SessionID } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { WorkflowPreparationSummary } from '@/spec/session/workflow_base';
import type { ToolJSONSchema } from '@/spec/tool';
import {
	WorkflowDestinationOverrideState,
	WorkflowOptionAvailability,
	WorkflowParticipantKind,
} from '@/spec/session/workflow_base';

import type { AgentCatalogOption } from '@/apis/agent_management';
import { agentManagementAPI, mcpManagementAPI, toolManagementAPI, workflowSessionManagementAPI } from '@/apis/baseapi';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { WorkflowDestinationInvocationModal } from '@/chats/workflowsession/workflow_destination_invocation_modal';
import {
	workflowDestinationKey,
	workflowDestinationOverrideFor,
} from '@/chats/workflowsession/workflow_destination_overrides';
import { WorkflowDirectOperationSettingsModal } from '@/chats/workflowsession/workflow_direct_operation_settings_modal';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflowsession_commands';
import { humanizeWorkflowState } from '@/chats/workflowsession/workflowsession_presentation';

interface DestinationTargetOption {
	key: string;
	label: string;
	source: string;
	selection: SessionArtifactSelection;
	available: boolean;
	inputSchema?: ToolJSONSchema;
}

interface WorkflowDestinationOverridesModalProps {
	isOpen: boolean;
	sessionID?: SessionID;
	draft: WorkflowSessionDraft;
	models: UIModelOption[];
	sharedInvocationConfiguration?: SessionInvocationDefaultsOverride;
	onClose: () => void;
}

function selectionKey(selection: SessionArtifactSelection): string {
	return `${selection.rootID}:${selection.artifactID}`;
}

function targetOption(
	selection: SessionArtifactSelection,
	label: string,
	source: string,
	available = true
): DestinationTargetOption {
	return {
		key: selectionKey(selection),
		label,
		source,
		selection,
		available,
	};
}

function dedupeTargetOptions(options: DestinationTargetOption[]): DestinationTargetOption[] {
	const byKey = new Map<string, DestinationTargetOption>();

	for (const option of options) {
		if (!byKey.has(option.key)) {
			byKey.set(option.key, option);
		}
	}

	return [...byKey.values()];
}

function preparationDestinationOptions(args: {
	targetKind: WorkflowParticipantKind;
	agents: AgentCatalogOption[];
	models: UIModelOption[];
	tools: DestinationTargetOption[];
	workflows: DestinationTargetOption[];
	mcpServers: DestinationTargetOption[];
}): DestinationTargetOption[] {
	switch (args.targetKind) {
		case WorkflowParticipantKind.Agent:
			return args.agents.map(agent =>
				targetOption(
					{
						...agent.ref,
						expectedRevision: agent.agent.revision,
						...(agent.agent.definitionDigest ? { expectedDigest: agent.agent.definitionDigest } : {}),
					},
					agent.displayName || 'Agent',
					'Agent',
					agent.isSelectable
				)
			);

		case WorkflowParticipantKind.Model:
			return args.models.flatMap(model =>
				model.model
					? [
							targetOption(
								{
									...model.model,
									...(model.modelArtifactRevision === undefined
										? {}
										: { expectedRevision: model.modelArtifactRevision }),
									...(model.modelDefinitionDigest ? { expectedDigest: model.modelDefinitionDigest } : {}),
								},
								`${model.modelDisplayName || 'Model'} · ${model.providerDisplayName || 'Provider'}`,
								'Model'
							),
						]
					: []
			);

		case WorkflowParticipantKind.Tool:
			return dedupeTargetOptions([...args.tools, ...args.mcpServers]);

		case WorkflowParticipantKind.Workflow:
			return args.workflows;

		default:
			return [];
	}
}

function destinationScopeText(summary: WorkflowPreparationSummary): string {
	if (summary.destinations.length === 0) {
		return 'This Workflow has no configurable execution destinations.';
	}

	return 'Changes here apply only to the next execution unless you explicitly save them as conversation defaults.';
}

interface DirectSettingsTarget {
	destinationKey: string;
	title: string;
	schema?: ToolJSONSchema;
}

interface InvocationSettingsTarget {
	destinationKey: string;
	title: string;
}

function hasInvocationConfiguration(value: SessionInvocationDefaultsOverride | undefined): boolean {
	return value !== undefined && Object.keys(value).length > 0;
}

export function WorkflowDestinationOverridesModal({
	isOpen,
	sessionID,
	draft,
	models,
	sharedInvocationConfiguration,
	onClose,
}: WorkflowDestinationOverridesModalProps) {
	const [summary, setSummary] = useState<WorkflowPreparationSummary>();
	const [agentOptions, setAgentOptions] = useState<AgentCatalogOption[]>([]);
	const [toolOptions, setToolOptions] = useState<DestinationTargetOption[]>([]);
	const [workflowOptions, setWorkflowOptions] = useState<DestinationTargetOption[]>([]);
	const [mcpServerOptions, setMCPServerOptions] = useState<DestinationTargetOption[]>([]);
	const [directSettingsTarget, setDirectSettingsTarget] = useState<DirectSettingsTarget>();
	const [invocationSettingsTarget, setInvocationSettingsTarget] = useState<InvocationSettingsTarget>();
	const [hasSavedPreferences, setHasSavedPreferences] = useState(false);
	const [loading, setLoading] = useState(false);
	const selectionKeyValue = JSON.stringify(draft.selection);
	const overridesKey = JSON.stringify(draft.destinationOverrides);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		let active = true;
		// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setLoading(true);

		void (async () => {
			const [preparationResult, agentsResult, toolsResult, workflowsResult, mcpResult, preferencesResult] =
				await Promise.allSettled([
					workflowSessionManagementAPI.prepareWorkflowSubmission({
						sessionID,
						input: draft.data === undefined ? {} : { data: draft.data },
						...(draft.limits ? { limits: draft.limits } : {}),
						...(draft.selection ? { workflowSelection: draft.selection } : {}),
						...(draft.destinationOverrides.length > 0 ? { destinationOverrides: draft.destinationOverrides } : {}),
					}),
					agentManagementAPI.listAgentCatalogOptions(),
					toolManagementAPI.listComposerSelectableTools(),
					workflowSessionManagementAPI.listWorkflowOptions(),
					mcpManagementAPI.listComposerMCPDeclarations(),
					sessionID
						? workflowSessionManagementAPI.getWorkflowDestinationPreferences(sessionID, draft.selection)
						: Promise.resolve(undefined),
				]);

			if (!active) {
				return;
			}

			if (preparationResult.status === 'fulfilled') {
				setSummary(preparationResult.value);
			}

			if (agentsResult.status === 'fulfilled') {
				setAgentOptions(agentsResult.value);
			}

			if (workflowsResult.status === 'fulfilled') {
				setWorkflowOptions(
					workflowsResult.value.map(workflow =>
						targetOption(
							workflow.workflow,
							workflow.displayName || 'Workflow',
							'Workflow',
							workflow.availability === WorkflowOptionAvailability.Available
						)
					)
				);
			}

			if (mcpResult.status === 'fulfilled') {
				setMCPServerOptions(
					mcpResult.value.flatMap(declaration =>
						declaration.servers.map(server =>
							targetOption(
								{
									...server.ref,
									expectedRevision: server.artifact.revision,
									...(server.artifact.resolvedDefinition ? { expectedDigest: server.artifact.resolvedDefinition } : {}),
								},
								server.displayName || 'MCP server',
								'MCP server',
								server.enabled
							)
						)
					)
				);
			}

			if (toolsResult.status === 'fulfilled') {
				setToolOptions(
					toolsResult.value.flatMap(tool =>
						tool.target.artifact
							? [
									{
										...targetOption(
											{
												...tool.target.artifact,
												expectedRevision: tool.toolDefinition.artifact.revision,
												expectedDigest: tool.toolDefinition.definitionDigest,
											},
											tool.toolDefinition.displayName || 'Tool',
											'Tool'
										),
										inputSchema: tool.toolDefinition.inputSchema,
									},
								]
							: []
					)
				);
			}

			if (preferencesResult.status === 'fulfilled') {
				setHasSavedPreferences(preferencesResult.value?.[1] === true);
			}
		})().finally(() => {
			if (active) {
				setLoading(false);
			}
		});

		return () => {
			active = false;
		};
	}, [
		draft.data,
		draft.destinationOverrides,
		draft.limits,
		draft.selection,
		isOpen,
		overridesKey,
		selectionKeyValue,
		sessionID,
	]);

	const unavailableOverrides = useMemo(() => {
		const known = new Set(summary?.destinations.map(destination => workflowDestinationKey(destination.destination)));

		return draft.destinationOverrides.filter(override => !known.has(workflowDestinationKey(override.destination)));
	}, [draft.destinationOverrides, summary?.destinations]);

	const saveAsConversationDefaults = async () => {
		if (!sessionID || !draft.selection) {
			return;
		}

		const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(sessionID);

		requireAcceptedWorkflowSessionCommand(
			await workflowSessionManagementAPI.setWorkflowDestinationPreferences({
				meta: workflowSessionCommandMeta({
					expectedBaseRevision: snapshot.base.session.revision,
					expectedWorkflowRevision: snapshot.workflow.workflowRevision,
					expectedBindingGeneration: snapshot.selection?.generation,
				}),
				sessionID,
				workflowSelection: draft.selection,
				overrides: draft.destinationOverrides,
			}),
			'Save destination defaults'
		);

		draft.clearDestinationOverrides();
		setHasSavedPreferences(true);
		await workflowSessionManagementAPI.refreshSession(sessionID);
	};
	const activeDirectOverride = directSettingsTarget
		? summary?.destinations.find(
				destination => workflowDestinationKey(destination.destination) === directSettingsTarget.destinationKey
			)?.destination
		: undefined;
	const activeInvocationDestination = invocationSettingsTarget
		? summary?.destinations.find(
				destination => workflowDestinationKey(destination.destination) === invocationSettingsTarget.destinationKey
			)
		: undefined;
	const directArguments =
		activeDirectOverride === undefined
			? undefined
			: workflowDestinationOverrideFor(draft.destinationOverrides, activeDirectOverride)?.state ===
				  WorkflowDestinationOverrideState.Set
				? workflowDestinationOverrideFor(draft.destinationOverrides, activeDirectOverride)?.direct?.arguments
				: undefined;

	if (!isOpen) {
		return null;
	}

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[88vh] max-w-4xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Execution destinations"
					description={summary ? destinationScopeText(summary) : 'Loading Workflow destination details.'}
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					{hasSavedPreferences ? (
						<output className="border-info/30 bg-info/10 block rounded-xl border px-3 py-2 text-xs">
							Conversation defaults are available for this Workflow. Per-execution changes below override them.
						</output>
					) : null}

					{loading && !summary ? (
						<output className="text-base-content/60 block text-sm">Loading execution destinations…</output>
					) : null}

					{summary?.destinations.map(destination => {
						const override = workflowDestinationOverrideFor(draft.destinationOverrides, destination.destination);
						const selectedTarget =
							override?.state === WorkflowDestinationOverrideState.Set ? override.target : undefined;
						const explicitOverride = override?.state === WorkflowDestinationOverrideState.Set ? override : undefined;
						const explicitlyCleared = override?.state === WorkflowDestinationOverrideState.Clear;
						const candidates = preparationDestinationOptions({
							targetKind: destination.targetKind,
							agents: agentOptions,
							models,
							tools: toolOptions,
							workflows: workflowOptions,
							mcpServers: mcpServerOptions,
						});
						const selectedKey = selectedTarget ? selectionKey(selectedTarget) : '';
						const selectedKnown = candidates.some(candidate => candidate.key === selectedKey);
						const supportsDirectSettings = destination.capabilities.supportsDirectOperationSettings;
						const automatic =
							override?.state === WorkflowDestinationOverrideState.Set ? override.direct?.automatic : undefined;

						return (
							<section
								key={workflowDestinationKey(destination.destination)}
								className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3"
							>
								<div className="flex flex-wrap items-start justify-between gap-2">
									<div className="min-w-0">
										<div className="text-sm font-medium">{destination.displayName || 'Workflow destination'}</div>
										<div className="text-base-content/60 mt-1 text-xs">
											{destination.targetDisplayName || 'Workflow target'}
											{destination.modelDisplayName ? ` · ${destination.modelDisplayName}` : ''}
										</div>
									</div>
									<span className="badge badge-ghost badge-sm">{humanizeWorkflowState(destination.targetKind)}</span>
								</div>

								{destination.contributions.length > 0 ? (
									<div className="text-base-content/70 flex flex-wrap gap-1 text-xs">
										{destination.contributions.map(contribution => (
											<span
												key={`${contribution.owner}:${contribution.kind}:${contribution.displayName}`}
												className="badge badge-ghost badge-xs"
											>
												{contribution.displayName}
											</span>
										))}
									</div>
								) : null}

								{candidates.length > 0 ? (
									<label className="block">
										<span className="text-xs font-medium">Target for this execution</span>
										<select
											data-disable-chat-shortcuts="true"
											className="select mt-2 w-full rounded-xl"
											value={selectedKey}
											onChange={event => {
												const candidate = candidates.find(option => option.key === event.currentTarget.value);
												if (!candidate) {
													draft.clearDestinationOverride(destination.destination);
													return;
												}

												draft.setDestinationOverride({
													destination: destination.destination,
													state: WorkflowDestinationOverrideState.Set,
													target: candidate.selection,
													...(explicitOverride?.configuration ? { configuration: explicitOverride.configuration } : {}),
													...(explicitOverride?.direct ? { direct: explicitOverride.direct } : {}),
												});
											}}
										>
											<option value="">Use Workflow selection</option>
											{selectedTarget && !selectedKnown ? (
												<option value={selectedKey} disabled>
													Unavailable saved selection
												</option>
											) : null}
											{candidates.map(candidate => (
												<option key={candidate.key} value={candidate.key} disabled={!candidate.available}>
													{candidate.label}
													{candidate.available ? '' : ' (unavailable)'}
												</option>
											))}
										</select>
									</label>
								) : null}

								{supportsDirectSettings ? (
									<div className="flex flex-wrap items-center gap-3">
										<label className="flex items-center gap-2 text-xs">
											<input
												type="checkbox"
												className="checkbox checkbox-sm"
												checked={automatic === true}
												onChange={event => {
													draft.setDestinationOverride({
														destination: destination.destination,
														state: WorkflowDestinationOverrideState.Set,
														...(explicitOverride?.target ? { target: explicitOverride.target } : {}),
														...(explicitOverride?.configuration
															? { configuration: explicitOverride.configuration }
															: {}),
														direct: {
															...explicitOverride?.direct,
															automatic: event.currentTarget.checked,
														},
													});
												}}
											/>
											<span>Automatically execute this direct Workflow operation</span>
										</label>
										<button
											type="button"
											className="btn btn-ghost btn-xs rounded-lg"
											onClick={() => {
												const selectedOption = candidates.find(candidate => candidate.key === selectedKey);
												setDirectSettingsTarget({
													destinationKey: workflowDestinationKey(destination.destination),
													title: destination.displayName || 'Direct Workflow Tool',
													schema: selectedOption?.inputSchema,
												});
											}}
										>
											<FiCode size={12} />
											Operation arguments
										</button>
									</div>
								) : null}

								{destination.capabilities.supportsInvocationConfiguration && !supportsDirectSettings ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											setInvocationSettingsTarget({
												destinationKey: workflowDestinationKey(destination.destination),
												title: destination.displayName || 'Workflow destination',
											});
										}}
									>
										Configure destination settings
									</button>
								) : null}
								{destination.capabilities.supportsInvocationConfiguration &&
								hasInvocationConfiguration(sharedInvocationConfiguration) ? (
									<div className="flex flex-wrap items-center gap-2">
										<button
											type="button"
											className="btn btn-ghost btn-xs rounded-lg"
											onClick={() => {
												draft.setDestinationOverride({
													destination: destination.destination,
													state: WorkflowDestinationOverrideState.Set,
													...(explicitOverride?.target ? { target: explicitOverride.target } : {}),
													...(explicitOverride?.direct ? { direct: explicitOverride.direct } : {}),
													configuration: sharedInvocationConfiguration,
												});
											}}
										>
											Apply shared Model settings
										</button>
										{explicitOverride?.configuration ? (
											<button
												type="button"
												className="btn btn-ghost btn-xs rounded-lg"
												onClick={() => {
													if (!explicitOverride.target && !explicitOverride.direct) {
														draft.removeDestinationOverride(destination.destination);
														return;
													}
													draft.setDestinationOverride({
														destination: destination.destination,
														state: WorkflowDestinationOverrideState.Set,
														...(explicitOverride.target ? { target: explicitOverride.target } : {}),
														...(explicitOverride.direct ? { direct: explicitOverride.direct } : {}),
													});
												}}
											>
												Restore destination inheritance
											</button>
										) : null}
									</div>
								) : null}

								<div className="flex flex-wrap items-center gap-2">
									{explicitlyCleared ? (
										<>
											<span className="text-warning text-xs">
												An explicit clear will reveal the next backend-owned fallback for this destination.
											</span>
											<button
												type="button"
												className="btn btn-ghost btn-xs rounded-lg"
												onClick={() => {
													draft.removeDestinationOverride(destination.destination);
												}}
											>
												Remove explicit clear
											</button>
										</>
									) : override ? (
										<button
											type="button"
											className="btn btn-ghost btn-xs rounded-lg"
											onClick={() => {
												draft.clearDestinationOverride(destination.destination);
											}}
										>
											Clear this destination
										</button>
									) : (
										<span className="text-base-content/60 text-xs">
											Inherited from the Workflow, Agent, Session, or application defaults.
										</span>
									)}
								</div>
							</section>
						);
					})}

					{unavailableOverrides.length > 0 ? (
						<section className="border-warning/30 bg-warning/10 rounded-xl border p-3">
							<div className="text-sm font-medium">Unavailable destination overrides</div>
							<p className="text-base-content/70 mt-1 text-xs">
								These saved draft choices do not apply to the selected Workflow.
							</p>
							<div className="mt-2 flex flex-wrap gap-2">
								{unavailableOverrides.map(override => (
									<button
										key={workflowDestinationKey(override.destination)}
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											draft.removeDestinationOverride(override.destination);
										}}
									>
										<FiTrash2 size={12} />
										Discard unavailable choice
									</button>
								))}
							</div>
						</section>
					) : null}
				</div>

				<ModalActions>
					{draft.destinationOverrides.length > 0 ? (
						<button type="button" className="btn btn-ghost rounded-xl" onClick={draft.clearDestinationOverrides}>
							Clear draft overrides
						</button>
					) : null}
					{sessionID && draft.selection && draft.destinationOverrides.length > 0 ? (
						<button
							type="button"
							className="btn btn-neutral rounded-xl"
							onClick={() => {
								void saveAsConversationDefaults();
							}}
						>
							<FiCheck size={14} />
							Use as conversation defaults
						</button>
					) : null}
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
			{directSettingsTarget && activeDirectOverride ? (
				<WorkflowDirectOperationSettingsModal
					isOpen
					title={directSettingsTarget.title}
					schema={directSettingsTarget.schema}
					value={directArguments}
					onClose={() => {
						setDirectSettingsTarget(undefined);
					}}
					onSave={argumentsValue => {
						const current = workflowDestinationOverrideFor(draft.destinationOverrides, activeDirectOverride);
						const currentSet = current?.state === WorkflowDestinationOverrideState.Set ? current : undefined;
						const { arguments: _previousArguments, ...directSettings } = currentSet?.direct ?? {};

						draft.setDestinationOverride({
							destination: activeDirectOverride,
							state: WorkflowDestinationOverrideState.Set,
							...(currentSet?.target ? { target: currentSet.target } : {}),
							...(currentSet?.configuration ? { configuration: currentSet.configuration } : {}),
							direct: {
								...directSettings,
								...(argumentsValue === undefined ? {} : { arguments: argumentsValue }),
							},
						});
						setDirectSettingsTarget(undefined);
					}}
				/>
			) : null}
			{invocationSettingsTarget && activeInvocationDestination ? (
				<WorkflowDestinationInvocationModal
					key={invocationSettingsTarget.destinationKey}
					isOpen
					destination={activeInvocationDestination}
					contributions={activeInvocationDestination.contributions}
					value={
						workflowDestinationOverrideFor(draft.destinationOverrides, activeInvocationDestination.destination)
							?.configuration
					}
					agents={[]}
					models={models}
					onClose={() => {
						setInvocationSettingsTarget(undefined);
					}}
					onSave={configuration => {
						const destination = activeInvocationDestination.destination;
						const current = workflowDestinationOverrideFor(draft.destinationOverrides, destination);
						if (!configuration) {
							if (!current?.target && !current?.direct) {
								draft.removeDestinationOverride(destination);
								return;
							}
							draft.setDestinationOverride({
								destination,
								state: WorkflowDestinationOverrideState.Set,
								...(current.target ? { target: current.target } : {}),
								...(current.direct ? { direct: current.direct } : {}),
							});
							return;
						}
						draft.setDestinationOverride({
							destination,
							state: WorkflowDestinationOverrideState.Set,
							...(current?.target ? { target: current.target } : {}),
							...(current?.direct ? { direct: current.direct } : {}),
							configuration,
						});
					}}
				/>
			) : null}
		</ModalDialog>
	);
}
