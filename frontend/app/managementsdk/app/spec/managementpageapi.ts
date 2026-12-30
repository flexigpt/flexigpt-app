// oxlint-disable import/no-mutable-exports
import type { IAgentManagementPageAPI } from '@/managementsdk/agents/spec/agent_management_page_interface';

import type { IMCPManagementPageAPI } from '@/managementsdk/mcps/spec/mcp_management_page_interface';

import type { IModelManagementPageAPI } from '@/managementsdk/models/spec/model_management_page_interface';

import type { ISkillManagementPageAPI } from '@/managementsdk/skills/spec/skill_management_page_interface';

import type { IToolManagementPageAPI } from '@/managementsdk/tools/spec/tool_management_page_interface';

import type { IWorkspaceManagementPageAPI } from '@/managementsdk/workspaces/spec/workspace_management_page_interface';

export interface ManagementPageAPIDependencies {
	agents: IAgentManagementPageAPI;
	models: IModelManagementPageAPI;
	tools: IToolManagementPageAPI;
	skills: ISkillManagementPageAPI;
	mcp: IMCPManagementPageAPI;
	workspaces: IWorkspaceManagementPageAPI;
}

/**
 * Management-page projection composition.
 *
 * These APIs assemble data for management pages from the domain management
 * and application APIs. They do not call Wails transport APIs directly.
 */
export class ManagementPageAPI {
	readonly agents: IAgentManagementPageAPI;
	readonly models: IModelManagementPageAPI;
	readonly tools: IToolManagementPageAPI;
	readonly skills: ISkillManagementPageAPI;
	readonly mcp: IMCPManagementPageAPI;
	readonly workspaces: IWorkspaceManagementPageAPI;

	constructor(dependencies: ManagementPageAPIDependencies) {
		this.agents = dependencies.agents;
		this.models = dependencies.models;
		this.tools = dependencies.tools;
		this.skills = dependencies.skills;
		this.mcp = dependencies.mcp;
		this.workspaces = dependencies.workspaces;
	}
}

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
function uninitializedAPI<T extends object>(name: string): T {
	return new Proxy(
		{},
		{
			get(_target, property) {
				if (property === 'then') {
					return undefined;
				}

				return () => {
					throw new Error(`${name} was used before setManagementPageAPI() initialized page projections.`);
				};
			},
		}
	) as T;
}

let currentManagementPageAPI: ManagementPageAPI | undefined;

export let agentManagementPageAPI = uninitializedAPI<IAgentManagementPageAPI>('agentManagementPageAPI');
export let modelManagementPageAPI = uninitializedAPI<IModelManagementPageAPI>('modelManagementPageAPI');
export let toolManagementPageAPI = uninitializedAPI<IToolManagementPageAPI>('toolManagementPageAPI');
export let skillManagementPageAPI = uninitializedAPI<ISkillManagementPageAPI>('skillManagementPageAPI');
/** @public */
export let mcpManagementPageAPI = uninitializedAPI<IMCPManagementPageAPI>('mcpManagementPageAPI');
/** @public */
export let workspaceManagementPageAPI = uninitializedAPI<IWorkspaceManagementPageAPI>('workspaceManagementPageAPI');

/**
 * Installs page projection APIs for management routes.
 */
export function setManagementPageAPI(api: ManagementPageAPI): void {
	currentManagementPageAPI = api;

	agentManagementPageAPI = api.agents;
	modelManagementPageAPI = api.models;
	toolManagementPageAPI = api.tools;
	skillManagementPageAPI = api.skills;
	mcpManagementPageAPI = api.mcp;
	workspaceManagementPageAPI = api.workspaces;
}

/** @public */
export function getManagementPageAPI(): ManagementPageAPI {
	if (!currentManagementPageAPI) {
		throw new Error('Management page APIs were used before setManagementPageAPI() initialized them.');
	}

	return currentManagementPageAPI;
}
