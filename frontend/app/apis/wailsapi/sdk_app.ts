// oxlint-disable max-classes-per-file
import type {
	WailsAgentManagementAPI,
	WailsMCPManagementAPI,
	WailsSkillManagementAPI,
	WailsToolManagementAPI,
	WailsWorkspaceManagementAPI,
} from '@/apis/wailsapi/sdk_management';
import { ModelAppAPI } from '@/apis/model_app';
import { WorkflowSessionManagementAPI } from '@/apis/workflowsession_management';

import type { IAgentAppAPI } from '@/appsdk/agents/agent_app_interface';
import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { IMCPAppAPI } from '@/appsdk/mcps/mcp_app_interface';
import type { IModelAppAPI } from '@/appsdk/models/model_app_interface';
import type { SessionArtifactSelection } from '@/appsdk/sessions/base_core';
import type { IWorkflowSessionTransportAPI } from '@/appsdk/sessions/old_session_app_interface';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type { IWorkflowAppAPI } from '@/appsdk/sessions/workflow_app_interface';
import type { ISkillAppAPI } from '@/appsdk/skills/skill_app_interface';
import type { IToolAppAPI } from '@/appsdk/tools/tool_app_interface';
import type { IWorkspaceAppAPI } from '@/appsdk/workspaces/workspace_app_interface';

/**
 * Wails-backed Agent application implementation.
 */
export class WailsAgentAppAPI implements IAgentAppAPI {
	constructor(private readonly source: WailsAgentManagementAPI) {}

	listAgentCatalogOptions(force?: boolean) {
		return this.source.listAgentCatalogOptions(force);
	}

	preloadAgentCatalog(force?: boolean) {
		return this.source.preloadAgentCatalog(force);
	}

	getAgent(agent: ArtifactRef) {
		return this.source.getAgent(agent);
	}

	resolveAgent(agent: ArtifactRef) {
		return this.source.resolveAgent(agent);
	}

	resolveAgentCapabilities(agent: ArtifactRef) {
		return this.source.resolveAgentCapabilities(agent);
	}

	getDefaultAgent() {
		return this.source.getDefaultAgent();
	}
}

/**
 * Wails-backed Model application implementation.
 */
export class WailsModelAppAPI extends ModelAppAPI implements IModelAppAPI {}

/**
 * Wails-backed Tool application implementation.
 */
export class WailsToolAppAPI implements IToolAppAPI {
	constructor(private readonly source: WailsToolManagementAPI) {}

	listComposerSelectableTools(force?: boolean) {
		return this.source.listComposerSelectableTools(force);
	}

	listSelectableTools(signal?: AbortSignal) {
		return this.source.listSelectableTools(signal);
	}

	mapToolTarget(...args: Parameters<IToolAppAPI['mapToolTarget']>) {
		return this.source.mapToolTarget(...args);
	}

	resolveToolTarget(...args: Parameters<IToolAppAPI['resolveToolTarget']>) {
		return this.source.resolveToolTarget(...args);
	}

	getToolTarget(...args: Parameters<IToolAppAPI['getToolTarget']>) {
		return this.source.getToolTarget(...args);
	}

	hydrateToolSelection(...args: Parameters<IToolAppAPI['hydrateToolSelection']>) {
		return this.source.hydrateToolSelection(...args);
	}

	hydrateToolSelections(...args: Parameters<IToolAppAPI['hydrateToolSelections']>) {
		return this.source.hydrateToolSelections(...args);
	}

	toolListItemFromView(...args: Parameters<IToolAppAPI['toolListItemFromView']>) {
		return this.source.toolListItemFromView(...args);
	}
}

/**
 * Wails-backed Skill application implementation.
 */
export class WailsSkillAppAPI implements ISkillAppAPI {
	constructor(private readonly source: WailsSkillManagementAPI) {}

	listComposerSkillCatalog(force?: boolean) {
		return this.source.listComposerSkillCatalog(force);
	}

	resolveArtifactSkill(...args: Parameters<ISkillAppAPI['resolveArtifactSkill']>) {
		return this.source.resolveArtifactSkill(...args);
	}

	resolveArtifactSkills(...args: Parameters<ISkillAppAPI['resolveArtifactSkills']>) {
		return this.source.resolveArtifactSkills(...args);
	}

	listArtifactSkillRefs(...args: Parameters<ISkillAppAPI['listArtifactSkillRefs']>) {
		return this.source.listArtifactSkillRefs(...args);
	}

	describeArtifactSkill(...args: Parameters<ISkillAppAPI['describeArtifactSkill']>) {
		return this.source.describeArtifactSkill(...args);
	}

	getArtifactSkillDetails(...args: Parameters<ISkillAppAPI['getArtifactSkillDetails']>) {
		return this.source.getArtifactSkillDetails(...args);
	}

	getArtifactSkillsPrompt(...args: Parameters<ISkillAppAPI['getArtifactSkillsPrompt']>) {
		return this.source.getArtifactSkillsPrompt(...args);
	}

	previewInstructionSkill(...args: Parameters<ISkillAppAPI['previewInstructionSkill']>) {
		return this.source.previewInstructionSkill(...args);
	}

	prepareUserMessageSkillTemplate(...args: Parameters<ISkillAppAPI['prepareUserMessageSkillTemplate']>) {
		return this.source.prepareUserMessageSkillTemplate(...args);
	}

	prepareInstructionSkillSources(...args: Parameters<ISkillAppAPI['prepareInstructionSkillSources']>) {
		return this.source.prepareInstructionSkillSources(...args);
	}

	prepareInstructionSource(...args: Parameters<ISkillAppAPI['prepareInstructionSource']>) {
		return this.source.prepareInstructionSource(...args);
	}
}

/**
 * Wails-backed MCP application implementation.
 */
export class WailsMCPAppAPI implements IMCPAppAPI {
	constructor(private readonly source: WailsMCPManagementAPI) {}

	listComposerMCPDeclarations(force?: boolean) {
		return this.source.listComposerMCPDeclarations(force);
	}

	getMCPServerForRuntimeServer(...args: Parameters<IMCPAppAPI['getMCPServerForRuntimeServer']>) {
		return this.source.getMCPServerForRuntimeServer(...args);
	}

	getMCPServersForRuntimeServers(...args: Parameters<IMCPAppAPI['getMCPServersForRuntimeServers']>) {
		return this.source.getMCPServersForRuntimeServers(...args);
	}

	resolveMCPRuntimeServerIDs(...args: Parameters<IMCPAppAPI['resolveMCPRuntimeServerIDs']>) {
		return this.source.resolveMCPRuntimeServerIDs(...args);
	}

	findComposerServerByRuntimeID(...args: Parameters<IMCPAppAPI['findComposerServerByRuntimeID']>) {
		return this.source.findComposerServerByRuntimeID(...args);
	}

	connectMCPServer(...args: Parameters<IMCPAppAPI['connectMCPServer']>) {
		return this.source.connectMCPServer(...args);
	}

	disconnectMCPServer(...args: Parameters<IMCPAppAPI['disconnectMCPServer']>) {
		return this.source.disconnectMCPServer(...args);
	}

	refreshMCPServer(...args: Parameters<IMCPAppAPI['refreshMCPServer']>) {
		return this.source.refreshMCPServer(...args);
	}

	cancelMCPServerAuthorization(...args: Parameters<IMCPAppAPI['cancelMCPServerAuthorization']>) {
		return this.source.cancelMCPServerAuthorization(...args);
	}

	listMCPServerTools(...args: Parameters<IMCPAppAPI['listMCPServerTools']>) {
		return this.source.listMCPServerTools(...args);
	}

	listMCPServerResources(...args: Parameters<IMCPAppAPI['listMCPServerResources']>) {
		return this.source.listMCPServerResources(...args);
	}

	listMCPServerResourceTemplates(...args: Parameters<IMCPAppAPI['listMCPServerResourceTemplates']>) {
		return this.source.listMCPServerResourceTemplates(...args);
	}

	listMCPServerPrompts(...args: Parameters<IMCPAppAPI['listMCPServerPrompts']>) {
		return this.source.listMCPServerPrompts(...args);
	}

	readMCPResource(...args: Parameters<IMCPAppAPI['readMCPResource']>) {
		return this.source.readMCPResource(...args);
	}

	getMCPPrompt(...args: Parameters<IMCPAppAPI['getMCPPrompt']>) {
		return this.source.getMCPPrompt(...args);
	}

	completeMCPArgument(...args: Parameters<IMCPAppAPI['completeMCPArgument']>) {
		return this.source.completeMCPArgument(...args);
	}

	resolveToolTarget(...args: Parameters<IMCPAppAPI['resolveToolTarget']>) {
		return this.source.resolveToolTarget(...args);
	}
}

/**
 * Wails-backed Workspace application implementation.
 */
export class WailsWorkspaceAppAPI implements IWorkspaceAppAPI {
	constructor(private readonly source: WailsWorkspaceManagementAPI) {}

	listComposerWorkspaceDirectories(force?: boolean) {
		return this.source.listComposerWorkspaceDirectories(force);
	}

	getWorkspaceDirectory(...args: Parameters<IWorkspaceAppAPI['getWorkspaceDirectory']>) {
		return this.source.getWorkspaceDirectory(...args);
	}

	getDefaultWorkspace() {
		return this.source.getDefaultWorkspace();
	}

	composeWorkspacePrompt(...args: Parameters<IWorkspaceAppAPI['composeWorkspacePrompt']>) {
		return this.source.composeWorkspacePrompt(...args);
	}

	loadWorkspaceMCPServers(...args: Parameters<IWorkspaceAppAPI['loadWorkspaceMCPServers']>) {
		return this.source.loadWorkspaceMCPServers(...args);
	}

	loadWorkspaceSkills(...args: Parameters<IWorkspaceAppAPI['loadWorkspaceSkills']>) {
		return this.source.loadWorkspaceSkills(...args);
	}

	resolveWorkspaceRuntimePlan(...args: Parameters<IWorkspaceAppAPI['resolveWorkspaceRuntimePlan']>) {
		return this.source.resolveWorkspaceRuntimePlan(...args);
	}
}

/**
 * Wails-backed Workflow Session application implementation.
 *
 * The target candidate reader is supplied by composition because the current
 * backend endpoint accepts browser-supplied candidates.
 */
export class WailsWorkflowSessionAppAPI extends WorkflowSessionManagementAPI implements IWorkflowSessionAppAPI {
	private targetCandidatesRead: Promise<SessionArtifactSelection[]> | undefined;

	constructor(
		transport: IWorkflowSessionTransportAPI,
		private readonly targetCandidatesProvider: () => Promise<SessionArtifactSelection[]>
	) {
		super(transport);
	}

	listWorkflowTargetCandidates(): Promise<SessionArtifactSelection[]> {
		if (this.targetCandidatesRead) {
			return this.targetCandidatesRead;
		}

		const read = this.targetCandidatesProvider().finally(() => {
			if (this.targetCandidatesRead === read) {
				this.targetCandidatesRead = undefined;
			}
		});

		this.targetCandidatesRead = read;
		return read;
	}
}

/**
 * Builds the current browser-supplied Workflow target candidate list from
 * application-visible catalogs.
 */
export async function listWorkflowTargetCandidatesFromAppAPIs(args: {
	agents: IAgentAppAPI;
	models: IModelAppAPI;
	tools: IToolAppAPI;
	mcp: IMCPAppAPI;
	listWorkflowOptions: IWorkflowAppAPI['listWorkflowOptions'];
}): Promise<SessionArtifactSelection[]> {
	const [agents, models, mcpDeclarations, tools, workflows] = await Promise.all([
		args.agents.listAgentCatalogOptions(),
		args.models.getCatalog(),
		args.mcp.listComposerMCPDeclarations(),
		args.tools.listComposerSelectableTools(),
		args.listWorkflowOptions(),
	]);

	const candidates = [
		...agents.map(option => option.ref),
		...models.options.flatMap(option => (option.model ? [option.model] : [])),
		...mcpDeclarations.flatMap(declaration => declaration.servers.map(server => server.ref)),
		...tools.flatMap(tool => (tool.target.artifact ? [tool.target.artifact] : [])),
		...workflows.map(workflow => workflow.workflow),
	];

	const unique = new Map<string, SessionArtifactSelection>();

	for (const candidate of candidates) {
		unique.set(`${candidate.rootID}\u0000${candidate.artifactID}`, {
			rootID: candidate.rootID,
			artifactID: candidate.artifactID,
		});
	}

	return [...unique.values()];
}
