// oxlint-disable max-classes-per-file
import { AgentManagementAPI } from '@/apis/agent_management';
import { MCPManagementAPI } from '@/apis/mcp_management';
import { ModelManagementAPI } from '@/apis/model_management';
import { SkillManagementAPI } from '@/apis/skill_management';
import { ToolManagementAPI } from '@/apis/tool_management';
import { WailsAgentStoreAPI } from '@/apis/wailsapi/agent_store';
import { WailsMCPAggregateAPI } from '@/apis/wailsapi/mcp_aggregate';
import { WailsMCPRuntimeAPI } from '@/apis/wailsapi/mcp_runtime';
import { WailsMCPStoreAPI } from '@/apis/wailsapi/mcp_store';
import { WailsModelAggregateAPI } from '@/apis/wailsapi/model_aggregate';
import { WailsModelStoreAPI } from '@/apis/wailsapi/model_store';
import { WailsSkillAggregateAPI } from '@/apis/wailsapi/skill_aggregate';
import { WailsSkillStoreAPI } from '@/apis/wailsapi/skill_store';
import { WailsToolStoreAPI } from '@/apis/wailsapi/tool_store';
import { WailsWorkspaceRuntimeAPI } from '@/apis/wailsapi/workspace_runtime';
import { WailsWorkspaceStoreAPI } from '@/apis/wailsapi/workspace_store';
import { WorkspaceManagementAPI } from '@/apis/workspace_management';

import type { IAgentManagementAPI } from '@/appsdk/agents/agent_management_interface';
import type { IMCPManagementAPI } from '@/appsdk/mcps/mcp_management_interface';
import type { IModelManagementAPI } from '@/appsdk/models/model_management_interface';
import type { IWorkflowSessionHelperAPI } from '@/appsdk/sessions/old_session_app_interface';
import type { ISkillManagementAPI } from '@/appsdk/skills/skill_management_interface';
import type { IToolManagementAPI } from '@/appsdk/tools/tool_management_interface';
import type { IWorkspaceManagementAPI } from '@/appsdk/workspaces/workspace_management_interface';

/**
 * Wails-backed Agent management implementation.
 */
export class WailsAgentManagementAPI extends AgentManagementAPI implements IAgentManagementAPI {
	constructor() {
		super(new WailsAgentStoreAPI());
	}
}

/**
 * Wails-backed Model and Provider management implementation.
 */
export class WailsModelManagementAPI extends ModelManagementAPI implements IModelManagementAPI {
	constructor() {
		super(new WailsModelStoreAPI(), new WailsModelAggregateAPI());
	}
}

/**
 * Wails-backed Tool management implementation.
 */
export class WailsToolManagementAPI extends ToolManagementAPI implements IToolManagementAPI {
	constructor() {
		super(new WailsToolStoreAPI());
	}
}

/**
 * Wails-backed Skill management implementation.
 */
export class WailsSkillManagementAPI extends SkillManagementAPI implements ISkillManagementAPI {
	constructor(
		tools: WailsToolManagementAPI,
		models: WailsModelManagementAPI,
		sessions: Pick<IWorkflowSessionHelperAPI, 'previewInstructionSkill' | 'prepareUserMessageSkillTemplate'>
	) {
		super(new WailsSkillStoreAPI(), new WailsSkillAggregateAPI(), tools, models, sessions);
	}
}

/**
 * Wails-backed MCP management implementation.
 */
export class WailsMCPManagementAPI extends MCPManagementAPI implements IMCPManagementAPI {
	constructor(tools: WailsToolManagementAPI, models: WailsModelManagementAPI) {
		super(new WailsMCPStoreAPI(), new WailsMCPAggregateAPI(), new WailsMCPRuntimeAPI(), tools, models);
	}
}

/**
 * Wails-backed Workspace management implementation.
 */
export class WailsWorkspaceManagementAPI extends WorkspaceManagementAPI implements IWorkspaceManagementAPI {
	constructor(tools: WailsToolManagementAPI, models: WailsModelManagementAPI) {
		super(new WailsWorkspaceStoreAPI(), new WailsWorkspaceRuntimeAPI(), tools, models);
	}
}
