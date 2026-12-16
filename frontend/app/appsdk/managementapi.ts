// oxlint-disable import/no-mutable-exports
import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

import type { IAgentManagementAPI } from '@/appsdk/agents/agent_management_interface';
import type { IMCPManagementAPI } from '@/appsdk/mcps/mcp_management_interface';
import type { IModelManagementAPI } from '@/appsdk/models/model_management_interface';
import type { ISkillManagementAPI } from '@/appsdk/skills/skill_management_interface';
import type { IToolManagementAPI } from '@/appsdk/tools/tool_management_interface';
import type { IWorkspaceManagementAPI } from '@/appsdk/workspaces/workspace_management_interface';

export interface ManagementAPIDependencies {
	settings: ISettingStoreAPI;

	agents: IAgentManagementAPI;
	models: IModelManagementAPI;
	tools: IToolManagementAPI;
	skills: ISkillManagementAPI;
	mcp: IMCPManagementAPI;
	workspaces: IWorkspaceManagementAPI;
}

/**
 * Management-facing SDK composition.
 *
 * Management pages receive this object or a narrower domain-specific subset.
 */
export class ManagementAPI {
	readonly settings: ISettingStoreAPI;

	readonly agents: IAgentManagementAPI;
	readonly models: IModelManagementAPI;
	readonly tools: IToolManagementAPI;
	readonly skills: ISkillManagementAPI;
	readonly mcp: IMCPManagementAPI;
	readonly workspaces: IWorkspaceManagementAPI;

	constructor(dependencies: ManagementAPIDependencies) {
		this.settings = dependencies.settings;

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
					throw new Error(`${name} was used before setManagementAPI() initialized the Management SDK.`);
				};
			},
		}
	) as T;
}

let currentManagementAPI: ManagementAPI | undefined;

export let settingStoreManagementAPI = uninitializedAPI<ISettingStoreAPI>('settingStoreManagementAPI');
export let agentManagementAPI = uninitializedAPI<IAgentManagementAPI>('agentManagementAPI');
export let modelManagementAPI = uninitializedAPI<IModelManagementAPI>('modelManagementAPI');
export let toolManagementAPI = uninitializedAPI<IToolManagementAPI>('toolManagementAPI');
export let skillManagementAPI = uninitializedAPI<ISkillManagementAPI>('skillManagementAPI');
export let mcpManagementAPI = uninitializedAPI<IMCPManagementAPI>('mcpManagementAPI');
export let workspaceManagementAPI = uninitializedAPI<IWorkspaceManagementAPI>('workspaceManagementAPI');

/**
 * Installs one complete management SDK composition.
 */
export function setManagementAPI(api: ManagementAPI): void {
	currentManagementAPI = api;

	settingStoreManagementAPI = api.settings;

	agentManagementAPI = api.agents;
	modelManagementAPI = api.models;
	toolManagementAPI = api.tools;
	skillManagementAPI = api.skills;
	mcpManagementAPI = api.mcp;
	workspaceManagementAPI = api.workspaces;
}

export function getManagementAPI(): ManagementAPI {
	if (!currentManagementAPI) {
		throw new Error('Management SDK was used before setManagementAPI() initialized it.');
	}

	return currentManagementAPI;
}
