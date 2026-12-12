import { useEffect, useMemo, useState } from 'react';
import { FiFolderPlus, FiPlus, FiX } from 'react-icons/fi';

import type {
	MCPArgumentDefinition,
	MCPPromptRef,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimeServerID,
	MCPToolCapability,
} from '@/spec/mcp';
import type {
	ArtifactOverride,
	SessionInstruction,
	SessionInvocationDefaultsOverride,
	WorkspaceSelectionOverrides,
} from '@/spec/session/base';
import type { SessionArtifactSelection } from '@/spec/session/base_core';
import type {
	MCPServerOverride,
	MCPServerSelection,
	SessionMCPPromptSelection,
	SessionMCPResourceSelection,
	SessionMCPResourceTemplateSelection,
	SessionMCPToolSelection,
} from '@/spec/session/base_mcp';
import type {
	WorkspaceMCPServer,
	WorkspacePromptContribution,
	WorkspaceRuntimePlan,
	WorkspaceSkill,
} from '@/spec/workspace';
import { ArtifactState } from '@/spec/artifact';
import { MCPApprovalRule, MCPExecutionMode } from '@/spec/mcp';
import { SessionInvocationDefaultField } from '@/spec/session/base';
import { SessionCollectionOverrideMode } from '@/spec/session/base_core';
import { MCPToolExposure } from '@/spec/session/base_mcp';

import { omitManyKeys } from '@/lib/obj_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import { mcpManagementAPI, workspaceManagementAPI } from '@/apis/baseapi';

const MCP_DISCOVERY_PAGE_SIZE = 100;

interface DestinationMCPServerOption {
	selection: SessionArtifactSelection;
	displayName: string;
	runtimeServerID?: MCPRuntimeServerID;
	enabled: boolean;
}

interface DestinationWorkspaceOption {
	selection: SessionArtifactSelection;
	displayName: string;
	enabled: boolean;
}

interface DestinationMCPDiscovery {
	loading: boolean;
	tools: MCPToolCapability[];
	resources: MCPResourceRef[];
	resourceTemplates: MCPResourceTemplateRef[];
	prompts: MCPPromptRef[];
}

interface WorkflowDestinationInstructionsControlsProps {
	configuration: SessionInvocationDefaultsOverride;
	onChange: (configuration: SessionInvocationDefaultsOverride) => void;
}

interface WorkflowDestinationContextControlsProps {
	configuration: SessionInvocationDefaultsOverride;
	onChange: (configuration: SessionInvocationDefaultsOverride) => void;
}

function artifactSelectionKey(selection: SessionArtifactSelection | undefined): string {
	return selection ? `${selection.rootID}:${selection.artifactID}` : '';
}

function removeClear(
	value: SessionInvocationDefaultsOverride,
	field: SessionInvocationDefaultField
): SessionInvocationDefaultsOverride {
	const clear = value.clear?.filter(candidate => candidate !== field) ?? [];

	if (clear.length > 0) {
		return {
			...value,
			clear,
		};
	}

	const { clear: _clear, ...rest } = value;
	return rest;
}

function withExplicitField(
	value: SessionInvocationDefaultsOverride,
	field: SessionInvocationDefaultField,
	patch: Partial<SessionInvocationDefaultsOverride>
): SessionInvocationDefaultsOverride {
	return {
		...removeClear(value, field),
		...patch,
	};
}

function updateArgumentValues(
	values: Record<string, string> | undefined,
	name: string,
	value: string
): Record<string, string> | undefined {
	let next = {
		...values,
		[name]: value,
	};

	if (value.trim()) {
		return next;
	}

	next = omitManyKeys(next, [name]);
	return Object.keys(next).length > 0 ? next : undefined;
}

function mcpArgumentDefinitions(
	definitions: Record<string, MCPArgumentDefinition> | undefined
): MCPArgumentDefinition[] {
	return Object.entries(definitions ?? {})
		.map(([name, definition]) => ({
			...definition,
			name: definition.name || name,
		}))
		.toSorted((left, right) => left.name.localeCompare(right.name));
}

function approvalRuleLabel(value: MCPApprovalRule): string {
	switch (value) {
		case MCPApprovalRule.Allow:
			return 'Allow';
		case MCPApprovalRule.Deny:
			return 'Deny';
		default:
			return 'Ask';
	}
}

function executionModeLabel(value: MCPExecutionMode): string {
	return value === MCPExecutionMode.Auto ? 'Automatic' : 'Manual';
}

function mcpToolSelectionFromCapability(tool: MCPToolCapability): SessionMCPToolSelection {
	return {
		toolName: tool.toolName,
		expectedDigest: tool.digest,
		approvalRule: tool.approvalRule,
		executionMode: tool.executionMode,
	};
}

function workspaceArtifactOverridesWithSelection(
	overrides: ArtifactOverride[] | undefined,
	selection: SessionArtifactSelection,
	selected: boolean
): ArtifactOverride[] {
	const key = artifactSelectionKey(selection);
	const remaining = (overrides ?? []).filter(override => override.key !== key);

	if (selected) {
		return remaining;
	}

	return [
		...remaining,
		{
			key,
			mode: SessionCollectionOverrideMode.Remove,
		},
	];
}

function workspaceMCPOverridesWithSelection(
	overrides: MCPServerOverride[] | undefined,
	selection: SessionArtifactSelection,
	selected: boolean
): MCPServerOverride[] {
	const key = artifactSelectionKey(selection);
	const remaining = (overrides ?? []).filter(override => override.key !== key);

	if (selected) {
		return remaining;
	}

	return [
		...remaining,
		{
			key,
			mode: SessionCollectionOverrideMode.Remove,
		},
	];
}

function workspaceArtifactIsSelected(
	overrides: ArtifactOverride[] | undefined,
	selection: SessionArtifactSelection
): boolean {
	const key = artifactSelectionKey(selection);
	return !overrides?.some(override => override.key === key && override.mode === SessionCollectionOverrideMode.Remove);
}

function workspaceMCPIsSelected(
	overrides: MCPServerOverride[] | undefined,
	selection: SessionArtifactSelection
): boolean {
	const key = artifactSelectionKey(selection);
	return !overrides?.some(override => override.key === key && override.mode === SessionCollectionOverrideMode.Remove);
}

async function collectMCPDiscoveryPages<T>(
	load: (pageToken?: string) => Promise<{
		items: T[];
		nextPageToken?: string;
	}>
): Promise<T[]> {
	const items: T[] = [];
	let pageToken: string | undefined;

	do {
		const page = await load(pageToken);
		items.push(...(page.items ?? []));
		pageToken = page.nextPageToken;
	} while (pageToken);

	return items;
}

function DestinationMCPArgumentFields({
	definitions,
	values,
	onChange,
}: {
	definitions?: Record<string, MCPArgumentDefinition>;
	values?: Record<string, string>;
	onChange: (name: string, value: string) => void;
}) {
	const argumentsList = mcpArgumentDefinitions(definitions);

	if (argumentsList.length === 0) {
		return null;
	}

	return (
		<div className="border-base-content/10 bg-base-200/60 ml-6 space-y-2 rounded-lg border p-2">
			<div className="text-base-content/70 text-[11px] font-medium">Arguments</div>
			{argumentsList.map(argument => (
				<label key={argument.name} className="block">
					<span className="text-xs">
						{argument.name}
						{argument.required ? ' required' : ''}
					</span>
					{argument.description ? (
						<span className="text-base-content/60 ml-1 text-[11px]">{argument.description}</span>
					) : null}
					<input
						data-disable-chat-shortcuts="true"
						className="input input-xs mt-1 w-full rounded-lg"
						value={values?.[argument.name] ?? ''}
						onChange={event => {
							onChange(argument.name, event.currentTarget.value);
						}}
					/>
				</label>
			))}
		</div>
	);
}

function WorkspaceContentRow({
	label,
	selected,
	onChange,
}: {
	label: string;
	selected: boolean;
	onChange: (selected: boolean) => void;
}) {
	return (
		<label className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-xs">
			<input
				type="checkbox"
				className="checkbox checkbox-xs"
				checked={selected}
				onChange={event => {
					onChange(event.currentTarget.checked);
				}}
			/>
			<span className="min-w-0 flex-1 truncate">{label}</span>
		</label>
	);
}

export function WorkflowDestinationInstructionsControls({
	configuration,
	onChange,
}: WorkflowDestinationInstructionsControlsProps) {
	const instructions = configuration.systemInstructions ?? [];

	const updateInstructions = (next: SessionInstruction[]) => {
		onChange(
			withExplicitField(configuration, SessionInvocationDefaultField.SystemInstructions, {
				systemInstructions: next,
			})
		);
	};

	return (
		<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
			<div>
				<h2 className="text-sm font-medium">Instructions</h2>
				<p className="text-base-content/70 mt-1 text-xs">
					These explicit instructions apply only to this destination in the next execution.
				</p>
			</div>

			{instructions.map((instruction, index) => (
				<div key={instruction.id} className="border-base-content/10 space-y-2 rounded-lg border p-2">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-medium">{instruction.label || `Instruction ${index + 1}`}</span>
						<button
							type="button"
							className="btn btn-ghost btn-xs text-error rounded-lg"
							onClick={() => {
								updateInstructions(instructions.filter(candidate => candidate.id !== instruction.id));
							}}
						>
							<FiX size={12} />
							Remove
						</button>
					</div>
					<textarea
						data-disable-chat-shortcuts="true"
						className="textarea min-h-24 w-full rounded-xl"
						value={instruction.content}
						onChange={event => {
							updateInstructions(
								instructions.map(candidate =>
									candidate.id === instruction.id
										? {
												...candidate,
												content: event.currentTarget.value,
											}
										: candidate
								)
							);
						}}
						placeholder="Destination-specific instructions"
					/>
				</div>
			))}

			<div className="flex flex-wrap gap-2">
				<button
					type="button"
					className="btn btn-ghost btn-xs rounded-lg"
					onClick={() => {
						updateInstructions([
							...instructions,
							{
								id: getUUIDv7(),
								label: `Destination instruction ${instructions.length + 1}`,
								content: '',
							},
						]);
					}}
				>
					<FiPlus size={12} />
					Add instruction
				</button>
				<button
					type="button"
					className="btn btn-ghost btn-xs rounded-lg"
					onClick={() => {
						onChange({
							...configuration,
							clear: [...new Set([...(configuration.clear ?? []), SessionInvocationDefaultField.SystemInstructions])],
							systemInstructions: undefined,
						});
					}}
				>
					Clear inherited instructions
				</button>
			</div>
		</section>
	);
}

export function WorkflowDestinationContextControls({
	configuration,
	onChange,
}: WorkflowDestinationContextControlsProps) {
	const [mcpOptions, setMCPOptions] = useState<DestinationMCPServerOption[]>([]);
	const [workspaceOptions, setWorkspaceOptions] = useState<DestinationWorkspaceOption[]>([]);
	const [mcpDiscoveryByServer, setMCPDiscoveryByServer] = useState<Record<string, DestinationMCPDiscovery>>({});
	const [workspacePlan, setWorkspacePlan] = useState<WorkspaceRuntimePlan>();
	const mcpSelectionKey = useMemo(() => JSON.stringify(configuration.mcp ?? []), [configuration.mcp]);
	const workspaceSelectionKey = artifactSelectionKey(configuration.workspace);

	useEffect(() => {
		let active = true;

		void Promise.allSettled([
			mcpManagementAPI.listComposerMCPDeclarations(),
			workspaceManagementAPI.listComposerWorkspaceDirectories(),
		]).then(([mcp, workspaces]) => {
			if (!active) {
				return;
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
							runtimeServerID: server.runtimeServerID,
							enabled: server.enabled,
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
							enabled:
								directory.enabled &&
								workspace.workspace.artifact.enabled &&
								workspace.workspace.artifact.state === ArtifactState.Available,
						}))
					)
				);
			}
		});

		return () => {
			active = false;
		};
	}, []);

	useEffect(() => {
		let active = true;

		for (const selection of configuration.mcp ?? []) {
			const option = mcpOptions.find(
				candidate => artifactSelectionKey(candidate.selection) === artifactSelectionKey(selection.server)
			);
			if (!option?.runtimeServerID) {
				continue;
			}

			const serverKey = artifactSelectionKey(selection.server);
			// oxlint-disable-next-line react/set-state-in-effect
			setMCPDiscoveryByServer(previous => ({
				...previous,
				[serverKey]: {
					...(previous[serverKey] ?? {
						tools: [],
						resources: [],
						resourceTemplates: [],
						prompts: [],
					}),
					loading: true,
				},
			}));

			void Promise.all([
				collectMCPDiscoveryPages(pageToken =>
					mcpManagementAPI.listMCPServerTools(option.runtimeServerID ?? '', MCP_DISCOVERY_PAGE_SIZE, pageToken)
				),
				collectMCPDiscoveryPages(pageToken =>
					mcpManagementAPI.listMCPServerResources(option.runtimeServerID ?? '', MCP_DISCOVERY_PAGE_SIZE, pageToken)
				),
				collectMCPDiscoveryPages(pageToken =>
					mcpManagementAPI.listMCPServerResourceTemplates(
						option.runtimeServerID ?? '',
						MCP_DISCOVERY_PAGE_SIZE,
						pageToken
					)
				),
				collectMCPDiscoveryPages(pageToken =>
					mcpManagementAPI.listMCPServerPrompts(option.runtimeServerID ?? '', MCP_DISCOVERY_PAGE_SIZE, pageToken)
				),
			])
				// oxlint-disable-next-line no-loop-func
				.then(([tools, resources, resourceTemplates, prompts]) => {
					if (!active) {
						return;
					}

					setMCPDiscoveryByServer(previous => ({
						...previous,
						[serverKey]: {
							loading: false,
							tools,
							resources,
							resourceTemplates,
							prompts,
						},
					}));
				})
				// oxlint-disable-next-line no-loop-func
				.catch(() => {
					if (!active) {
						return;
					}

					setMCPDiscoveryByServer(previous => ({
						...previous,
						[serverKey]: {
							...(previous[serverKey] ?? {
								tools: [],
								resources: [],
								resourceTemplates: [],
								prompts: [],
							}),
							loading: false,
						},
					}));
				});
		}

		return () => {
			active = false;
		};
	}, [configuration.mcp, mcpOptions, mcpSelectionKey]);

	useEffect(() => {
		let active = true;

		if (!configuration.workspace) {
			// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setWorkspacePlan(undefined);
			return () => {
				active = false;
			};
		}

		void workspaceManagementAPI
			.resolveWorkspaceRuntimePlan(configuration.workspace, {
				requireComplete: false,
			})
			.then(plan => {
				if (active) {
					setWorkspacePlan(plan);
				}
			})
			.catch(() => {
				if (active) {
					setWorkspacePlan(undefined);
				}
			});

		return () => {
			active = false;
		};
	}, [configuration.workspace, workspaceSelectionKey]);

	const updateMCPSelection = (
		server: SessionArtifactSelection,
		update: (selection: MCPServerSelection) => MCPServerSelection
	) => {
		onChange(
			withExplicitField(configuration, SessionInvocationDefaultField.MCP, {
				mcp: (configuration.mcp ?? []).map(selection =>
					artifactSelectionKey(selection.server) === artifactSelectionKey(server) ? update(selection) : selection
				),
			})
		);
	};

	const toggleMCPServer = (option: DestinationMCPServerOption, selected: boolean) => {
		const key = artifactSelectionKey(option.selection);
		const current = configuration.mcp ?? [];
		const mcp = selected
			? [
					...current,
					{
						server: option.selection,
						toolExposure: MCPToolExposure.All,
						includeServerInstructions: true,
					},
				]
			: current.filter(selection => artifactSelectionKey(selection.server) !== key);

		onChange(
			withExplicitField(configuration, SessionInvocationDefaultField.MCP, {
				mcp,
			})
		);
	};

	const toggleMCPTool = (
		server: SessionArtifactSelection,
		tool: MCPToolCapability,
		selected: boolean,
		allTools: MCPToolCapability[]
	) => {
		updateMCPSelection(server, current => {
			const selectedTools = current.selectedTools ?? [];
			const existing = selectedTools.find(selection => selection.toolName === tool.toolName);

			if (selected) {
				return {
					...current,
					toolExposure: current.toolExposure === MCPToolExposure.None ? MCPToolExposure.Selected : current.toolExposure,
					selectedTools: existing ? selectedTools : [...selectedTools, mcpToolSelectionFromCapability(tool)],
				};
			}

			if (current.toolExposure === MCPToolExposure.All) {
				return {
					...current,
					toolExposure: MCPToolExposure.Selected,
					selectedTools: allTools
						.filter(candidate => candidate.toolName !== tool.toolName)
						.map(m => {
							return mcpToolSelectionFromCapability(m);
						}),
				};
			}

			return {
				...current,
				selectedTools: selectedTools.filter(selection => selection.toolName !== tool.toolName),
			};
		});
	};

	const updateMCPTool = (
		server: SessionArtifactSelection,
		tool: MCPToolCapability,
		patch: Partial<SessionMCPToolSelection>
	) => {
		updateMCPSelection(server, current => {
			const selectedTools = current.selectedTools ?? [];
			const existing = selectedTools.find(selection => selection.toolName === tool.toolName);
			const next = {
				...(existing ?? mcpToolSelectionFromCapability(tool)),
				...patch,
			};

			return {
				...current,
				selectedTools: [...selectedTools.filter(selection => selection.toolName !== tool.toolName), next],
			};
		});
	};

	const toggleMCPResource = (server: SessionArtifactSelection, resource: MCPResourceRef, selected: boolean) => {
		updateMCPSelection(server, current => {
			const resources = current.resources ?? [];
			const next: SessionMCPResourceSelection = {
				uri: resource.uri,
				expectedDigest: resource.digest,
			};

			return {
				...current,
				resources: selected
					? [...resources.filter(candidate => candidate.uri !== resource.uri), next]
					: resources.filter(candidate => candidate.uri !== resource.uri),
			};
		});
	};

	const toggleMCPResourceTemplate = (
		server: SessionArtifactSelection,
		template: MCPResourceTemplateRef,
		selected: boolean
	) => {
		updateMCPSelection(server, current => {
			const templates = current.resourceTemplates ?? [];
			const next: SessionMCPResourceTemplateSelection = {
				uriTemplate: template.uriTemplate,
				expectedDigest: template.digest,
			};

			return {
				...current,
				resourceTemplates: selected
					? [...templates.filter(candidate => candidate.uriTemplate !== template.uriTemplate), next]
					: templates.filter(candidate => candidate.uriTemplate !== template.uriTemplate),
			};
		});
	};

	const setMCPResourceTemplateArgument = (
		server: SessionArtifactSelection,
		template: MCPResourceTemplateRef,
		name: string,
		value: string
	) => {
		updateMCPSelection(server, current => ({
			...current,
			resourceTemplates: (current.resourceTemplates ?? []).map(candidate =>
				candidate.uriTemplate === template.uriTemplate
					? {
							...candidate,
							arguments: updateArgumentValues(candidate.arguments, name, value),
						}
					: candidate
			),
		}));
	};

	const toggleMCPPrompt = (server: SessionArtifactSelection, prompt: MCPPromptRef, selected: boolean) => {
		updateMCPSelection(server, current => {
			const prompts = current.prompts ?? [];
			const next: SessionMCPPromptSelection = {
				promptName: prompt.promptName,
				expectedDigest: prompt.digest,
			};

			return {
				...current,
				prompts: selected
					? [...prompts.filter(candidate => candidate.promptName !== prompt.promptName), next]
					: prompts.filter(candidate => candidate.promptName !== prompt.promptName),
			};
		});
	};

	const setMCPPromptArgument = (
		server: SessionArtifactSelection,
		prompt: MCPPromptRef,
		name: string,
		value: string
	) => {
		updateMCPSelection(server, current => ({
			...current,
			prompts: (current.prompts ?? []).map(candidate =>
				candidate.promptName === prompt.promptName
					? {
							...candidate,
							arguments: updateArgumentValues(candidate.arguments, name, value),
						}
					: candidate
			),
		}));
	};

	const updateWorkspaceOverrides = (
		update: (overrides: WorkspaceSelectionOverrides) => WorkspaceSelectionOverrides
	) => {
		onChange(
			withExplicitField(configuration, SessionInvocationDefaultField.WorkspaceOverrides, {
				workspaceOverrides: update(configuration.workspaceOverrides ?? {}),
			})
		);
	};

	const toggleWorkspaceContext = (context: WorkspacePromptContribution, selected: boolean) => {
		updateWorkspaceOverrides(overrides => ({
			...overrides,
			context: workspaceArtifactOverridesWithSelection(
				overrides.context,
				{
					rootID: context.artifact.rootID,
					artifactID: context.artifact.artifactID,
					expectedRevision: context.artifactRevision,
					expectedDigest: context.definitionDigest,
				},
				selected
			),
		}));
	};

	const toggleWorkspaceSkill = (skill: WorkspaceSkill, selected: boolean) => {
		updateWorkspaceOverrides(overrides => ({
			...overrides,
			skills: workspaceArtifactOverridesWithSelection(
				overrides.skills,
				{
					rootID: skill.artifact.rootID,
					artifactID: skill.artifact.artifactID,
					expectedRevision: skill.artifactRevision,
					expectedDigest: skill.definitionDigest,
				},
				selected
			),
		}));
	};

	const toggleWorkspaceMCP = (server: WorkspaceMCPServer, selected: boolean) => {
		updateWorkspaceOverrides(overrides => ({
			...overrides,
			mcp: workspaceMCPOverridesWithSelection(
				overrides.mcp,
				{
					rootID: server.artifact.rootID,
					artifactID: server.artifact.artifactID,
					expectedRevision: server.artifactRevision,
					expectedDigest: server.definitionDigest,
				},
				selected
			),
		}));
	};

	const selectedMCPServers = configuration.mcp ?? [];

	return (
		<>
			<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
				<div>
					<h2 className="text-sm font-medium">MCP servers and policy</h2>
					<p className="text-base-content/70 mt-1 text-xs">
						Server selection, Tool policy, resources, templates, and prompts apply only to this destination.
					</p>
				</div>

				<div className="max-h-48 space-y-1 overflow-y-auto">
					{mcpOptions.map(option => {
						const selected = selectedMCPServers.some(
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
									disabled={!option.enabled && !selected}
									onChange={event => {
										toggleMCPServer(option, event.currentTarget.checked);
									}}
								/>
								<span className="min-w-0 flex-1 truncate">{option.displayName}</span>
								{!option.enabled ? <span className="badge badge-warning badge-xs">Unavailable</span> : null}
							</label>
						);
					})}
				</div>

				{selectedMCPServers.map(serverSelection => {
					const serverKey = artifactSelectionKey(serverSelection.server);
					const option = mcpOptions.find(candidate => artifactSelectionKey(candidate.selection) === serverKey);
					const discovery = mcpDiscoveryByServer[serverKey];
					const selectedTools = serverSelection.selectedTools ?? [];
					const selectedResources = serverSelection.resources ?? [];
					const selectedTemplates = serverSelection.resourceTemplates ?? [];
					const selectedPrompts = serverSelection.prompts ?? [];

					return (
						<details key={serverKey} className="border-base-content/10 rounded-xl border p-2">
							<summary className="cursor-pointer text-xs font-medium">
								{option?.displayName || 'Selected MCP server'} settings
							</summary>

							<div className="mt-3 space-y-3">
								<label className="flex items-center gap-2 text-xs">
									<input
										type="checkbox"
										className="checkbox checkbox-xs"
										checked={serverSelection.includeServerInstructions === true}
										onChange={event => {
											updateMCPSelection(serverSelection.server, current => ({
												...current,
												includeServerInstructions: event.currentTarget.checked,
											}));
										}}
									/>
									Include server instructions
								</label>

								<div className="flex flex-wrap gap-2">
									{[MCPToolExposure.None, MCPToolExposure.All, MCPToolExposure.Selected].map(exposure => (
										<button
											key={exposure}
											type="button"
											className={`btn btn-xs rounded-lg ${
												serverSelection.toolExposure === exposure ? 'btn-primary' : 'btn-ghost'
											}`}
											onClick={() => {
												updateMCPSelection(serverSelection.server, current => ({
													...current,
													toolExposure: exposure,
													selectedTools: exposure === MCPToolExposure.None ? [] : current.selectedTools,
												}));
											}}
										>
											{exposure === MCPToolExposure.None
												? 'No Tools'
												: exposure === MCPToolExposure.All
													? 'All Tools'
													: 'Selected Tools'}
										</button>
									))}
								</div>

								{discovery?.loading ? (
									<output className="text-base-content/60 block text-xs">Loading MCP capabilities…</output>
								) : null}

								{discovery ? (
									<>
										<div className="space-y-1">
											<div className="text-xs font-medium">Tools</div>
											{discovery.tools.map(tool => {
												const configured = selectedTools.find(candidate => candidate.toolName === tool.toolName);
												const selected =
													serverSelection.toolExposure === MCPToolExposure.All || configured !== undefined;

												return (
													<div key={tool.toolName} className="border-base-content/10 rounded-lg border p-2 text-xs">
														<label className="flex items-center gap-2">
															<input
																type="checkbox"
																className="checkbox checkbox-xs"
																checked={selected}
																disabled={!tool.enabled}
																onChange={event => {
																	toggleMCPTool(
																		serverSelection.server,
																		tool,
																		event.currentTarget.checked,
																		discovery.tools
																	);
																}}
															/>
															<span className="min-w-0 flex-1 truncate">{tool.displayName || 'MCP Tool'}</span>
														</label>

														{selected ? (
															<div className="mt-2 grid gap-2 sm:grid-cols-2">
																<label>
																	<span className="text-[11px]">Approval</span>
																	<select
																		data-disable-chat-shortcuts="true"
																		className="select select-xs mt-1 w-full rounded-lg"
																		value={configured?.approvalRule ?? tool.approvalRule}
																		onChange={event => {
																			const value = event.currentTarget.value;
																			const approvalRule =
																				value === MCPApprovalRule.Allow.toString()
																					? MCPApprovalRule.Allow
																					: value === MCPApprovalRule.Deny.toString()
																						? MCPApprovalRule.Deny
																						: MCPApprovalRule.Ask;
																			updateMCPTool(serverSelection.server, tool, { approvalRule });
																		}}
																	>
																		{[MCPApprovalRule.Ask, MCPApprovalRule.Allow, MCPApprovalRule.Deny].map(rule => (
																			<option key={rule} value={rule}>
																				{approvalRuleLabel(rule)}
																			</option>
																		))}
																	</select>
																</label>

																<label>
																	<span className="text-[11px]">Execution</span>
																	<select
																		data-disable-chat-shortcuts="true"
																		className="select select-xs mt-1 w-full rounded-lg"
																		value={configured?.executionMode ?? tool.executionMode}
																		onChange={event => {
																			const executionMode =
																				event.currentTarget.value === MCPExecutionMode.Auto.toString()
																					? MCPExecutionMode.Auto
																					: MCPExecutionMode.Manual;
																			updateMCPTool(serverSelection.server, tool, { executionMode });
																		}}
																	>
																		{[MCPExecutionMode.Manual, MCPExecutionMode.Auto].map(mode => (
																			<option key={mode} value={mode}>
																				{executionModeLabel(mode)}
																			</option>
																		))}
																	</select>
																</label>
															</div>
														) : null}
													</div>
												);
											})}
										</div>

										<div className="space-y-1">
											<div className="text-xs font-medium">Resources</div>
											{discovery.resources.map(resource => {
												const selected = selectedResources.some(candidate => candidate.uri === resource.uri);

												return (
													<WorkspaceContentRow
														key={resource.uri}
														label={resource.displayName || 'MCP resource'}
														selected={selected}
														onChange={next => {
															toggleMCPResource(serverSelection.server, resource, next);
														}}
													/>
												);
											})}
										</div>

										<div className="space-y-1">
											<div className="text-xs font-medium">Resource templates</div>
											{discovery.resourceTemplates.map(template => {
												const selected = selectedTemplates.find(
													candidate => candidate.uriTemplate === template.uriTemplate
												);

												return (
													<div key={template.uriTemplate} className="space-y-1">
														<WorkspaceContentRow
															label={template.displayName || 'MCP resource template'}
															selected={selected !== undefined}
															onChange={next => {
																toggleMCPResourceTemplate(serverSelection.server, template, next);
															}}
														/>
														{selected ? (
															<DestinationMCPArgumentFields
																definitions={template.arguments}
																values={selected.arguments}
																onChange={(name, value) => {
																	setMCPResourceTemplateArgument(serverSelection.server, template, name, value);
																}}
															/>
														) : null}
													</div>
												);
											})}
										</div>

										<div className="space-y-1">
											<div className="text-xs font-medium">Prompts</div>
											{discovery.prompts.map(prompt => {
												const selected = selectedPrompts.find(candidate => candidate.promptName === prompt.promptName);

												return (
													<div key={prompt.promptName} className="space-y-1">
														<WorkspaceContentRow
															label={prompt.displayName || 'MCP prompt'}
															selected={selected !== undefined}
															onChange={next => {
																toggleMCPPrompt(serverSelection.server, prompt, next);
															}}
														/>
														{selected ? (
															<DestinationMCPArgumentFields
																definitions={prompt.arguments}
																values={selected.arguments}
																onChange={(name, value) => {
																	setMCPPromptArgument(serverSelection.server, prompt, name, value);
																}}
															/>
														) : null}
													</div>
												);
											})}
										</div>
									</>
								) : (
									<p className="text-base-content/60 text-xs">
										Connect this MCP server to expose its Tools, resources, templates, and prompts.
									</p>
								)}
							</div>
						</details>
					);
				})}
			</section>

			<section className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
				<div>
					<h2 className="text-sm font-medium">Workspace and Workspace content</h2>
					<p className="text-base-content/70 mt-1 text-xs">
						Workspace content remains inherited until it is explicitly excluded for this destination.
					</p>
				</div>

				<label className="block">
					<span className="text-xs font-medium">Workspace</span>
					<select
						data-disable-chat-shortcuts="true"
						className="select mt-1 w-full rounded-xl"
						value={workspaceSelectionKey}
						onChange={event => {
							const workspace = workspaceOptions.find(
								candidate => artifactSelectionKey(candidate.selection) === event.currentTarget.value
							);

							if (!workspace) {
								const {
									workspace: _workspace,
									workspaceOverrides: _workspaceOverrides,
									...rest
								} = removeClear(configuration, SessionInvocationDefaultField.Workspace);
								onChange(rest);
								return;
							}

							const sameWorkspace =
								artifactSelectionKey(configuration.workspace) === artifactSelectionKey(workspace.selection);
							const next = withExplicitField(configuration, SessionInvocationDefaultField.Workspace, {
								workspace: workspace.selection,
							});

							if (sameWorkspace) {
								onChange(next);
								return;
							}

							const { workspaceOverrides: _workspaceOverrides, ...withoutPreviousWorkspaceOverrides } = next;
							onChange(withoutPreviousWorkspaceOverrides);
						}}
					>
						<option value="">Use inherited Workspace</option>
						{workspaceOptions.map(option => (
							<option
								key={artifactSelectionKey(option.selection)}
								value={artifactSelectionKey(option.selection)}
								disabled={!option.enabled}
							>
								{option.displayName}
								{option.enabled ? '' : ' (unavailable)'}
							</option>
						))}
					</select>
				</label>

				{configuration.workspace && !workspacePlan ? (
					<output className="text-base-content/60 block text-xs">Loading Workspace content…</output>
				) : null}

				{workspacePlan ? (
					<details className="border-base-content/10 rounded-xl border p-2">
						<summary className="cursor-pointer text-xs font-medium">
							<FiFolderPlus className="mr-1 inline" size={13} />
							Workspace content for this destination
						</summary>

						<div className="mt-3 space-y-3">
							<div className="space-y-1">
								<div className="text-xs font-medium">Instruction and reference content</div>
								{workspacePlan.prompt.contributions.map(context => {
									const selection: SessionArtifactSelection = {
										rootID: context.artifact.rootID,
										artifactID: context.artifact.artifactID,
										expectedRevision: context.artifactRevision,
										expectedDigest: context.definitionDigest,
									};

									return (
										<WorkspaceContentRow
											key={artifactSelectionKey(selection)}
											label={context.name || 'Workspace content'}
											selected={workspaceArtifactIsSelected(configuration.workspaceOverrides?.context, selection)}
											onChange={selected => {
												toggleWorkspaceContext(context, selected);
											}}
										/>
									);
								})}
							</div>

							<div className="space-y-1">
								<div className="text-xs font-medium">Workspace Skills</div>
								{workspacePlan.skills.skills.map(skill => {
									const selection: SessionArtifactSelection = {
										rootID: skill.artifact.rootID,
										artifactID: skill.artifact.artifactID,
										expectedRevision: skill.artifactRevision,
										expectedDigest: skill.definitionDigest,
									};

									return (
										<WorkspaceContentRow
											key={artifactSelectionKey(selection)}
											label={skill.displayName || skill.name || 'Workspace Skill'}
											selected={workspaceArtifactIsSelected(configuration.workspaceOverrides?.skills, selection)}
											onChange={selected => {
												toggleWorkspaceSkill(skill, selected);
											}}
										/>
									);
								})}
							</div>

							<div className="space-y-1">
								<div className="text-xs font-medium">Workspace MCP servers</div>
								{workspacePlan.mcpServers.servers.map(server => {
									const selection: SessionArtifactSelection = {
										rootID: server.artifact.rootID,
										artifactID: server.artifact.artifactID,
										expectedRevision: server.artifactRevision,
										expectedDigest: server.definitionDigest,
									};

									return (
										<WorkspaceContentRow
											key={artifactSelectionKey(selection)}
											label={server.displayName || server.name || 'Workspace MCP server'}
											selected={workspaceMCPIsSelected(configuration.workspaceOverrides?.mcp, selection)}
											onChange={selected => {
												toggleWorkspaceMCP(server, selected);
											}}
										/>
									);
								})}
							</div>
						</div>
					</details>
				) : null}

				<button
					type="button"
					className="btn btn-ghost btn-xs rounded-lg"
					onClick={() => {
						onChange({
							...configuration,
							clear: [...new Set([...(configuration.clear ?? []), SessionInvocationDefaultField.Workspace])],
							workspace: undefined,
						});
					}}
				>
					Clear inherited Workspace
				</button>
			</section>
		</>
	);
}
