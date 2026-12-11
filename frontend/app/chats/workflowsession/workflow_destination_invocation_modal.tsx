import { useEffect, useMemo, useState } from 'react';
import { FiCode, FiSliders } from 'react-icons/fi';

import type {
	SessionCollectionPolicies,
	SessionCollectionPolicy,
	SessionInstruction,
	SessionInvocationDefaultsOverride,
	SessionToolSelection,
} from '@/spec/session/base';
import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { WorkflowPreparationContribution, WorkflowPreparationDestination } from '@/spec/session/workflow_base';
import { SessionInvocationDefaultField } from '@/spec/session/base';
import { SessionCollectionOverrideMode } from '@/spec/session/base_core';
import { MCPToolExposure } from '@/spec/session/base_mcp';
import { ToolImplType } from '@/spec/tool';

import type { AgentCatalogOption } from '@/apis/agent_management';
import { mcpManagementAPI, skillManagementAPI, toolManagementAPI, workspaceManagementAPI } from '@/apis/baseapi';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import { AdvancedParamsModal } from '@/chats/composer/models/advanced_params_modal';
import { ToolUserArgsModal } from '@/chats/composer/tools/tool_user_args_modal';
import { sessionInvocationModelOverrideFromComposer } from '@/chats/workflowsession/base_intent';
import { workflowDestinationKey } from '@/chats/workflowsession/workflow_destination_overrides';

type CollectionPolicyKey =
	'systemInstructions' | 'instructionArtifacts' | 'toolSelections' | 'skills' | 'activeSkills' | 'mcp';

interface DestinationToolOption {
	selection: SessionArtifactSelection;
	displayName: string;
	description?: string;
	autoExecute: boolean;
	userArgSchema?: Parameters<typeof ToolUserArgsModal>[0]['schema'];
}

interface DestinationSkillOption {
	selection: SessionArtifactSelection;
	displayName: string;
}

interface DestinationMCPOption {
	selection: SessionArtifactSelection;
	displayName: string;
}

interface DestinationWorkspaceOption {
	selection: SessionArtifactSelection;
	displayName: string;
}

interface WorkflowDestinationInvocationModalProps {
	isOpen: boolean;
	destination: WorkflowPreparationDestination;
	contributions: WorkflowPreparationContribution[];
	value?: SessionInvocationDefaultsOverride;
	agents: AgentCatalogOption[];
	models: UIModelOption[];
	onClose: () => void;
	onSave: (value?: SessionInvocationDefaultsOverride) => void;
}

function artifactSelectionKey(selection: SessionArtifactSelection | undefined): string {
	return selection ? `${selection.rootID}:${selection.artifactID}` : '';
}

function removeClear(
	value: SessionInvocationDefaultsOverride,
	field: SessionInvocationDefaultField
): SessionInvocationDefaultsOverride {
	const clear = value.clear?.filter(candidate => candidate !== field) ?? [];

	if (clear.length === 0) {
		const { clear: _clear, ...rest } = value;
		return rest;
	}

	return {
		...value,
		clear,
	};
}

function clearField(
	value: SessionInvocationDefaultsOverride,
	field: SessionInvocationDefaultField
): SessionInvocationDefaultsOverride {
	const clear = [...new Set([...(value.clear ?? []), field])];

	switch (field) {
		case SessionInvocationDefaultField.Model: {
			const { model: _model, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.ModelOverrides: {
			const { modelOverrides: _modelOverrides, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.Agent: {
			const { agent: _agent, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.Workspace: {
			const { workspace: _workspace, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.WorkspaceOverrides: {
			const { workspaceOverrides: _workspaceOverrides, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.SystemInstructions: {
			const { systemInstructions: _systemInstructions, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.InstructionArtifacts: {
			const { instructionArtifacts: _instructionArtifacts, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.Metadata: {
			const { metadata: _metadata, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.History: {
			const { history: _history, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.ToolSelections: {
			const { toolSelections: _toolSelections, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.Skills: {
			const { skills: _skills, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.ActiveSkills: {
			const { activeSkills: _activeSkills, ...rest } = value;
			return { ...rest, clear };
		}

		case SessionInvocationDefaultField.MCP: {
			const { mcp: _mcp, ...rest } = value;
			return { ...rest, clear };
		}
	}
}

function collectionPolicyAt(
	policies: SessionCollectionPolicies | undefined,
	key: CollectionPolicyKey
): SessionCollectionPolicy | undefined {
	switch (key) {
		case 'systemInstructions':
			return policies?.systemInstructions;
		case 'instructionArtifacts':
			return policies?.instructionArtifacts;
		case 'toolSelections':
			return policies?.toolSelections;
		case 'skills':
			return policies?.skills;
		case 'activeSkills':
			return policies?.activeSkills;
		case 'mcp':
			return policies?.mcp;
	}
}

function withCollectionPolicy(
	value: SessionInvocationDefaultsOverride,
	key: CollectionPolicyKey,
	policy: SessionCollectionPolicy
): SessionInvocationDefaultsOverride {
	const policies = value.collectionPolicies ?? {};

	switch (key) {
		case 'systemInstructions':
			return { ...value, collectionPolicies: { ...policies, systemInstructions: policy } };
		case 'instructionArtifacts':
			return { ...value, collectionPolicies: { ...policies, instructionArtifacts: policy } };
		case 'toolSelections':
			return { ...value, collectionPolicies: { ...policies, toolSelections: policy } };
		case 'skills':
			return { ...value, collectionPolicies: { ...policies, skills: policy } };
		case 'activeSkills':
			return { ...value, collectionPolicies: { ...policies, activeSkills: policy } };
		case 'mcp':
			return { ...value, collectionPolicies: { ...policies, mcp: policy } };
	}
}

function collectionPolicyKeyForContribution(
	contribution: WorkflowPreparationContribution
): CollectionPolicyKey | undefined {
	switch (contribution.kind) {
		case 'tool':
			return 'toolSelections';
		case 'skill':
			return 'skills';
		case 'mcp':
			return 'mcp';
		case 'text':
		case 'workspacePrompt':
			return 'instructionArtifacts';
		default:
			return undefined;
	}
}

function collectionModeFromValue(value: string): SessionCollectionOverrideMode {
	switch (value as SessionCollectionOverrideMode) {
		case SessionCollectionOverrideMode.Add:
			return SessionCollectionOverrideMode.Add;
		case SessionCollectionOverrideMode.Remove:
			return SessionCollectionOverrideMode.Remove;
		case SessionCollectionOverrideMode.Replace:
			return SessionCollectionOverrideMode.Replace;
		default:
			return SessionCollectionOverrideMode.Inherit;
	}
}

const COLLECTION_POLICIES: Array<{ key: CollectionPolicyKey; label: string }> = [
	{ key: 'systemInstructions', label: 'System instructions' },
	{ key: 'instructionArtifacts', label: 'Instruction sources' },
	{ key: 'toolSelections', label: 'Tools' },
	{ key: 'skills', label: 'Skills' },
	{ key: 'activeSkills', label: 'Active Skills' },
	{ key: 'mcp', label: 'MCP selections' },
];

const CLEARABLE_FIELDS: Array<{ field: SessionInvocationDefaultField; label: string }> = [
	{ field: SessionInvocationDefaultField.Model, label: 'Model selection' },
	{ field: SessionInvocationDefaultField.ModelOverrides, label: 'Model parameters' },
	{ field: SessionInvocationDefaultField.Agent, label: 'Agent contribution' },
	{ field: SessionInvocationDefaultField.Workspace, label: 'Workspace selection' },
	{ field: SessionInvocationDefaultField.WorkspaceOverrides, label: 'Workspace contribution overrides' },
	{ field: SessionInvocationDefaultField.SystemInstructions, label: 'System instructions' },
	{ field: SessionInvocationDefaultField.InstructionArtifacts, label: 'Instruction Artifacts' },
	{ field: SessionInvocationDefaultField.History, label: 'History selection' },
	{ field: SessionInvocationDefaultField.ToolSelections, label: 'Tool selections' },
	{ field: SessionInvocationDefaultField.Skills, label: 'Skills' },
	{ field: SessionInvocationDefaultField.ActiveSkills, label: 'Active Skills' },
	{ field: SessionInvocationDefaultField.MCP, label: 'MCP selections' },
];

export function WorkflowDestinationInvocationModal({
	isOpen,
	destination,
	contributions,
	value,
	agents,
	models,
	onClose,
	onSave,
}: WorkflowDestinationInvocationModalProps) {
	const [configuration, setConfiguration] = useState<SessionInvocationDefaultsOverride>(() =>
		structuredClone(value ?? {})
	);
	const [toolOptions, setToolOptions] = useState<DestinationToolOption[]>([]);
	const [skillOptions, setSkillOptions] = useState<DestinationSkillOption[]>([]);
	const [mcpOptions, setMCPOptions] = useState<DestinationMCPOption[]>([]);
	const [workspaceOptions, setWorkspaceOptions] = useState<DestinationWorkspaceOption[]>([]);
	const [selectedToolForArguments, setSelectedToolForArguments] = useState<DestinationToolOption>();
	const [advancedModelOpen, setAdvancedModelOpen] = useState(false);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		// oxlint-disable-next-line react/set-state-in-effect
		setConfiguration(structuredClone(value ?? {}));

		let active = true;

		void Promise.allSettled([
			toolManagementAPI.listComposerSelectableTools(),
			skillManagementAPI.listComposerSkillCatalog(),
			mcpManagementAPI.listComposerMCPDeclarations(),
			workspaceManagementAPI.listComposerWorkspaceDirectories(),
		]).then(([tools, skills, mcp, workspaces]) => {
			if (!active) {
				return;
			}

			if (tools.status === 'fulfilled') {
				setToolOptions(
					tools.value.flatMap(tool =>
						tool.target.artifact
							? [
									{
										selection: {
											rootID: tool.target.artifact.rootID,
											artifactID: tool.target.artifact.artifactID,
											expectedRevision: tool.toolDefinition.artifact.revision,
											expectedDigest: tool.toolDefinition.definitionDigest,
										},
										displayName: tool.toolDefinition.displayName || 'Tool',
										description: tool.toolDefinition.description,
										autoExecute:
											tool.toolDefinition.implementation.kind === ToolImplType.Go && tool.toolDefinition.autoExecute,
										userArgSchema: tool.toolDefinition.userArgSchema,
									},
								]
							: []
					)
				);
			}

			if (skills.status === 'fulfilled') {
				setSkillOptions(
					skills.value.map(skill => ({
						selection: {
							rootID: skill.ref.rootID,
							artifactID: skill.ref.artifactID,
							expectedRevision: skill.revision,
							...(skill.definitionDigest ? { expectedDigest: skill.definitionDigest } : {}),
						},
						displayName: skill.displayName || 'Skill',
					}))
				);
			}

			if (mcp.status === 'fulfilled') {
				setMCPOptions(
					mcp.value.flatMap(declaration =>
						declaration.servers.map(server => ({
							selection: {
								rootID: server.ref.rootID,
								artifactID: server.ref.artifactID,
								expectedRevision: server.artifact.revision,
								...(server.artifact.resolvedDefinition ? { expectedDigest: server.artifact.resolvedDefinition } : {}),
							},
							displayName: server.displayName || 'MCP server',
						}))
					)
				);
			}

			if (workspaces.status === 'fulfilled') {
				setWorkspaceOptions(
					workspaces.value.flatMap(directory =>
						directory.workspaces.map(workspace => ({
							selection: {
								rootID: workspace.workspace.artifact.rootID,
								artifactID: workspace.workspace.artifact.id,
								expectedRevision: workspace.workspace.artifact.revision,
								...(workspace.workspace.artifact.resolvedDefinition
									? { expectedDigest: workspace.workspace.artifact.resolvedDefinition }
									: {}),
							},
							displayName:
								workspace.workspace.artifact.displayName || workspace.workspace.artifact.logicalName || 'Workspace',
						}))
					)
				);
			}
		});

		return () => {
			active = false;
		};
	}, [isOpen, value]);

	const selectedModel = useMemo(
		() =>
			models.find(model => {
				return (
					model.model?.rootID === configuration.model?.rootID &&
					model.model?.artifactID === configuration.model?.artifactID
				);
			}),
		[configuration.model?.artifactID, configuration.model?.rootID, models]
	);

	const selectedInstructionText = configuration.systemInstructions?.[0]?.content ?? '';

	if (!isOpen) {
		return null;
	}

	const setExplicit = (field: SessionInvocationDefaultField, next: Partial<SessionInvocationDefaultsOverride>) => {
		setConfiguration(current => ({
			...removeClear(current, field),
			...next,
		}));
	};

	const toggleTool = (option: DestinationToolOption, selected: boolean) => {
		setConfiguration(current => {
			const currentTools = current.toolSelections ?? [];
			const key = artifactSelectionKey(option.selection);
			const existing = currentTools.find(tool => artifactSelectionKey(tool.artifact) === key);
			const toolSelections: SessionToolSelection[] = selected
				? existing
					? currentTools
					: [
							...currentTools,
							{
								artifact: option.selection,
								autoExecute: option.autoExecute,
							},
						]
				: currentTools.filter(tool => artifactSelectionKey(tool.artifact) !== key);

			return {
				...removeClear(current, SessionInvocationDefaultField.ToolSelections),
				toolSelections,
			};
		});
	};

	const updateTool = (option: DestinationToolOption, update: (tool: SessionToolSelection) => SessionToolSelection) => {
		setConfiguration(current => ({
			...removeClear(current, SessionInvocationDefaultField.ToolSelections),
			toolSelections: (current.toolSelections ?? []).map(tool =>
				artifactSelectionKey(tool.artifact) === artifactSelectionKey(option.selection) ? update(tool) : tool
			),
		}));
	};

	const toggleSkill = (option: DestinationSkillOption, selected: boolean, active = false) => {
		setConfiguration(current => {
			const key = artifactSelectionKey(option.selection);
			const field = active ? SessionInvocationDefaultField.ActiveSkills : SessionInvocationDefaultField.Skills;
			const values = active ? (current.activeSkills ?? []) : (current.skills ?? []);
			const next = selected
				? values.some(candidate => artifactSelectionKey(candidate) === key)
					? values
					: [...values, option.selection]
				: values.filter(candidate => artifactSelectionKey(candidate) !== key);

			return active
				? {
						...removeClear(current, field),
						activeSkills: next,
					}
				: {
						...removeClear(current, field),
						skills: next,
					};
		});
	};

	const toggleMCP = (option: DestinationMCPOption, selected: boolean) => {
		setConfiguration(current => {
			const key = artifactSelectionKey(option.selection);
			const existing = current.mcp ?? [];
			const mcp = selected
				? existing.some(candidate => artifactSelectionKey(candidate.server) === key)
					? existing
					: [
							...existing,
							{
								server: option.selection,
								toolExposure: MCPToolExposure.All,
								includeServerInstructions: true,
							},
						]
				: existing.filter(candidate => artifactSelectionKey(candidate.server) !== key);

			return {
				...removeClear(current, SessionInvocationDefaultField.MCP),
				mcp,
			};
		});
	};

	const toggleContributionExclusion = (contribution: WorkflowPreparationContribution) => {
		const policyKey = collectionPolicyKeyForContribution(contribution);
		const selection = contribution.selection;

		if (!policyKey || !selection) {
			return;
		}

		const key = artifactSelectionKey(selection);

		setConfiguration(current => {
			const policy = collectionPolicyAt(current.collectionPolicies, policyKey) ?? {};
			const removed = policy.removed ?? [];
			const nextRemoved = removed.includes(key) ? removed.filter(candidate => candidate !== key) : [...removed, key];

			return withCollectionPolicy(current, policyKey, {
				...policy,
				mode: policy.mode ?? SessionCollectionOverrideMode.Inherit,
				removed: nextRemoved,
			});
		});
	};

	return (
		<>
			<ModalDialog isOpen onClose={onClose}>
				<div className="modal-box bg-base-200 flex max-h-[88vh] max-w-4xl flex-col overflow-hidden rounded-2xl p-0">
					<ModalHeader
						title="Destination settings"
						description={`${destination.displayName || 'Workflow destination'} · changes apply only to this destination in the next execution.`}
						onClose={onClose}
					/>

					<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
						<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<div>
								<h2 className="text-sm font-medium">Model and Agent</h2>
								<p className="text-base-content/70 mt-1 text-xs">
									These selections are destination-scoped. The backend resolves precedence and target compatibility.
								</p>
							</div>

							<label className="block">
								<span className="text-xs font-medium">Model override</span>
								<select
									data-disable-chat-shortcuts="true"
									className="select mt-1 w-full rounded-xl"
									value={artifactSelectionKey(configuration.model)}
									onChange={event => {
										const model = models.find(
											candidate =>
												artifactSelectionKey(
													candidate.model
														? {
																rootID: candidate.model.rootID,
																artifactID: candidate.model.artifactID,
															}
														: undefined
												) === event.currentTarget.value
										);

										if (!model?.model) {
											setConfiguration(current => {
												const { model: _model, ...rest } = removeClear(current, SessionInvocationDefaultField.Model);
												return rest;
											});
											return;
										}

										setExplicit(SessionInvocationDefaultField.Model, {
											model: {
												rootID: model.model.rootID,
												artifactID: model.model.artifactID,
												...(model.modelArtifactRevision === undefined
													? {}
													: { expectedRevision: model.modelArtifactRevision }),
												...(model.modelDefinitionDigest ? { expectedDigest: model.modelDefinitionDigest } : {}),
											},
										});
									}}
								>
									<option value="">Use inherited Model</option>
									{models.flatMap(model =>
										model.model
											? [
													<option
														key={`${model.model.rootID}:${model.model.artifactID}`}
														value={`${model.model.rootID}:${model.model.artifactID}`}
													>
														{model.modelDisplayName || 'Model'} · {model.providerDisplayName || 'Provider'}
													</option>,
												]
											: []
									)}
								</select>
							</label>

							<div className="flex flex-wrap gap-2">
								{selectedModel ? (
									<button
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											setAdvancedModelOpen(true);
										}}
									>
										<FiSliders size={13} />
										Model parameters
									</button>
								) : null}
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									onClick={() => {
										setConfiguration(current => clearField(current, SessionInvocationDefaultField.Model));
									}}
								>
									Clear inherited Model
								</button>
							</div>

							<label className="block">
								<span className="text-xs font-medium">Agent contribution</span>
								<select
									data-disable-chat-shortcuts="true"
									className="select mt-1 w-full rounded-xl"
									value={artifactSelectionKey(configuration.agent)}
									onChange={event => {
										const agent = agents.find(
											candidate => artifactSelectionKey(candidate.ref) === event.currentTarget.value
										);

										if (!agent) {
											setConfiguration(current => {
												const { agent: _agent, ...rest } = removeClear(current, SessionInvocationDefaultField.Agent);
												return rest;
											});
											return;
										}

										setExplicit(SessionInvocationDefaultField.Agent, {
											agent: {
												rootID: agent.ref.rootID,
												artifactID: agent.ref.artifactID,
												expectedRevision: agent.agent.revision,
												...(agent.agent.definitionDigest ? { expectedDigest: agent.agent.definitionDigest } : {}),
											},
										});
									}}
								>
									<option value="">Use inherited Agent contribution</option>
									{agents.map(agent => (
										<option key={agent.key} value={artifactSelectionKey(agent.ref)} disabled={!agent.isSelectable}>
											{agent.displayName || 'Agent'}
											{agent.isSelectable ? '' : ' (unavailable)'}
										</option>
									))}
								</select>
							</label>
						</section>

						<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<div>
								<h2 className="text-sm font-medium">Instructions</h2>
								<p className="text-base-content/70 mt-1 text-xs">
									This explicit destination instruction supplements inherited instruction sources.
								</p>
							</div>

							<textarea
								data-disable-chat-shortcuts="true"
								className="textarea min-h-28 w-full rounded-xl"
								value={selectedInstructionText}
								onChange={event => {
									const content = event.currentTarget.value;

									if (!content.trim()) {
										setConfiguration(current => {
											const { systemInstructions: _instructions, ...rest } = removeClear(
												current,
												SessionInvocationDefaultField.SystemInstructions
											);
											return rest;
										});
										return;
									}

									const instruction: SessionInstruction = {
										id: 'destination-inline-instruction',
										label: 'Destination instructions',
										content,
									};

									setExplicit(SessionInvocationDefaultField.SystemInstructions, {
										systemInstructions: [instruction],
									});
								}}
								placeholder="Optional instructions for this destination"
							/>

							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								onClick={() => {
									setConfiguration(current => clearField(current, SessionInvocationDefaultField.SystemInstructions));
								}}
							>
								Clear inherited instructions
							</button>
						</section>

						<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<h2 className="text-sm font-medium">Tools</h2>
							<div className="max-h-60 space-y-2 overflow-y-auto">
								{toolOptions.map(option => {
									const selected = (configuration.toolSelections ?? []).find(
										tool => artifactSelectionKey(tool.artifact) === artifactSelectionKey(option.selection)
									);

									return (
										<div
											key={artifactSelectionKey(option.selection)}
											className="border-base-content/10 flex flex-wrap items-center gap-2 rounded-lg border p-2"
										>
											<label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
												<input
													type="checkbox"
													className="checkbox checkbox-xs"
													checked={selected !== undefined}
													onChange={event => {
														toggleTool(option, event.currentTarget.checked);
													}}
												/>
												<span className="min-w-0">
													<span className="block truncate font-medium">{option.displayName}</span>
													{option.description ? (
														<span className="text-base-content/60 block truncate">{option.description}</span>
													) : null}
												</span>
											</label>

											{selected ? (
												<>
													<label className="flex items-center gap-1 text-xs">
														<input
															type="checkbox"
															className="checkbox checkbox-xs"
															checked={selected.autoExecute === true}
															onChange={event => {
																updateTool(option, tool => ({
																	...tool,
																	autoExecute: event.currentTarget.checked,
																}));
															}}
														/>
														Auto
													</label>
													{option.userArgSchema !== undefined ? (
														<button
															type="button"
															className="btn btn-ghost btn-xs rounded-lg"
															onClick={() => {
																setSelectedToolForArguments(option);
															}}
														>
															<FiCode size={12} />
															Options
														</button>
													) : null}
												</>
											) : null}
										</div>
									);
								})}
							</div>
						</section>

						<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<h2 className="text-sm font-medium">Skills</h2>
							<div className="max-h-52 space-y-1 overflow-y-auto">
								{skillOptions.map(option => {
									const selected = (configuration.skills ?? []).some(
										skill => artifactSelectionKey(skill) === artifactSelectionKey(option.selection)
									);
									const active = (configuration.activeSkills ?? []).some(
										skill => artifactSelectionKey(skill) === artifactSelectionKey(option.selection)
									);

									return (
										<div
											key={artifactSelectionKey(option.selection)}
											className="flex flex-wrap items-center gap-3 rounded-lg px-2 py-1"
										>
											<label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
												<input
													type="checkbox"
													className="checkbox checkbox-xs"
													checked={selected}
													onChange={event => {
														toggleSkill(option, event.currentTarget.checked);
													}}
												/>
												<span className="truncate">{option.displayName}</span>
											</label>
											<label className="flex items-center gap-1 text-xs">
												<input
													type="checkbox"
													className="checkbox checkbox-xs"
													checked={active}
													disabled={!selected}
													onChange={event => {
														toggleSkill(option, event.currentTarget.checked, true);
													}}
												/>
												Active
											</label>
										</div>
									);
								})}
							</div>
						</section>

						<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<h2 className="text-sm font-medium">MCP and Workspace</h2>

							<div>
								<div className="mb-2 text-xs font-medium">MCP servers</div>
								<div className="max-h-44 space-y-1 overflow-y-auto">
									{mcpOptions.map(option => {
										const selected = (configuration.mcp ?? []).some(
											server => artifactSelectionKey(server.server) === artifactSelectionKey(option.selection)
										);

										return (
											<label
												key={artifactSelectionKey(option.selection)}
												className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs"
											>
												<input
													type="checkbox"
													className="checkbox checkbox-xs"
													checked={selected}
													onChange={event => {
														toggleMCP(option, event.currentTarget.checked);
													}}
												/>
												<span className="truncate">{option.displayName}</span>
											</label>
										);
									})}
								</div>
							</div>

							<label className="block">
								<span className="text-xs font-medium">Workspace</span>
								<select
									data-disable-chat-shortcuts="true"
									className="select mt-1 w-full rounded-xl"
									value={artifactSelectionKey(configuration.workspace)}
									onChange={event => {
										const workspace = workspaceOptions.find(
											option => artifactSelectionKey(option.selection) === event.currentTarget.value
										);

										if (!workspace) {
											setConfiguration(current => {
												const { workspace: _workspace, ...rest } = removeClear(
													current,
													SessionInvocationDefaultField.Workspace
												);
												return rest;
											});
											return;
										}

										setExplicit(SessionInvocationDefaultField.Workspace, {
											workspace: workspace.selection,
										});
									}}
								>
									<option value="">Use inherited Workspace</option>
									{workspaceOptions.map(option => (
										<option key={artifactSelectionKey(option.selection)} value={artifactSelectionKey(option.selection)}>
											{option.displayName}
										</option>
									))}
								</select>
							</label>
						</section>

						<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<div>
								<h2 className="text-sm font-medium">Inheritance and exclusions</h2>
								<p className="text-base-content/70 mt-1 text-xs">
									Clear explicitly removes one inherited value. Collection policy and exclusions remain scoped to this
									destination.
								</p>
							</div>

							<div className="grid gap-2 sm:grid-cols-2">
								{CLEARABLE_FIELDS.map(item => {
									const selected = configuration.clear?.includes(item.field) ?? false;

									return (
										<label key={item.field} className="flex items-center gap-2 text-xs">
											<input
												type="checkbox"
												className="checkbox checkbox-xs"
												checked={selected}
												onChange={event => {
													setConfiguration(current =>
														event.currentTarget.checked
															? clearField(current, item.field)
															: removeClear(current, item.field)
													);
												}}
											/>
											Clear {item.label}
										</label>
									);
								})}
							</div>

							<div className="grid gap-3 sm:grid-cols-2">
								{COLLECTION_POLICIES.map(item => {
									const policy = collectionPolicyAt(configuration.collectionPolicies, item.key);

									return (
										<label key={item.key} className="block">
											<span className="text-xs font-medium">{item.label} policy</span>
											<select
												data-disable-chat-shortcuts="true"
												className="select select-sm mt-1 w-full rounded-xl"
												value={policy?.mode ?? SessionCollectionOverrideMode.Inherit}
												onChange={event => {
													setConfiguration(current =>
														withCollectionPolicy(current, item.key, {
															...collectionPolicyAt(current.collectionPolicies, item.key),
															mode: collectionModeFromValue(event.currentTarget.value),
														})
													);
												}}
											>
												<option value={SessionCollectionOverrideMode.Inherit}>Inherit</option>
												<option value={SessionCollectionOverrideMode.Add}>Combine</option>
												<option value={SessionCollectionOverrideMode.Replace}>Replace</option>
												<option value={SessionCollectionOverrideMode.Remove}>Exclude</option>
											</select>
										</label>
									);
								})}
							</div>

							{contributions
								.filter(contribution => {
									return contribution.selection && collectionPolicyKeyForContribution(contribution);
								})
								.map(contribution => {
									const policyKey = collectionPolicyKeyForContribution(contribution);
									const selection = contribution.selection;

									if (!policyKey || !selection) {
										return null;
									}

									const excluded =
										collectionPolicyAt(configuration.collectionPolicies, policyKey)?.removed?.includes(
											artifactSelectionKey(selection)
										) ?? false;

									return (
										<label
											key={`${workflowDestinationKey(destination.destination)}:${contribution.kind}:${artifactSelectionKey(selection)}`}
											className="flex items-center gap-2 text-xs"
										>
											<input
												type="checkbox"
												className="checkbox checkbox-xs"
												checked={excluded}
												onChange={() => {
													toggleContributionExclusion(contribution);
												}}
											/>
											Exclude inherited {contribution.displayName || contribution.kind}
										</label>
									);
								})}
						</section>
					</div>

					<ModalActions>
						<button
							type="button"
							className="btn btn-ghost rounded-xl"
							onClick={() => {
								onSave(undefined);
							}}
						>
							Reset destination settings
						</button>
						<button
							type="button"
							className="btn btn-primary rounded-xl"
							onClick={() => {
								onSave(configuration);
								onClose();
							}}
						>
							Apply destination settings
						</button>
					</ModalActions>
				</div>
				<ModalBackdrop enabled />
			</ModalDialog>

			{selectedToolForArguments ? (
				<ToolUserArgsModal
					isOpen
					toolLabel={selectedToolForArguments.displayName}
					schema={selectedToolForArguments.userArgSchema}
					existingInstance={
						(configuration.toolSelections ?? []).find(
							tool => artifactSelectionKey(tool.artifact) === artifactSelectionKey(selectedToolForArguments.selection)
						)?.userArguments as string | undefined
					}
					onClose={() => {
						setSelectedToolForArguments(undefined);
					}}
					onSave={raw => {
						updateTool(selectedToolForArguments, tool => ({
							...tool,
							userArguments: JSON.parse(raw),
						}));
						setSelectedToolForArguments(undefined);
					}}
				/>
			) : null}

			{selectedModel ? (
				<AdvancedParamsModal
					isOpen={advancedModelOpen}
					onClose={() => {
						setAdvancedModelOpen(false);
					}}
					currentModel={selectedModel}
					onSave={model => {
						setConfiguration(current => ({
							...current,
							...sessionInvocationModelOverrideFromComposer(model, true),
						}));
						setAdvancedModelOpen(false);
					}}
				/>
			) : null}
		</>
	);
}
