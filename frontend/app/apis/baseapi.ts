import { setChatTraceBackendLogger } from '@/lib/chat_trace';
import { IS_WAILS_PLATFORM } from '@/lib/features';
import { setFrontendErrorLogger } from '@/lib/frontend_error_reporter';

import type { IBackendAPI } from '@/apis/backend/backend_interface';
import { AgentManagementAPI } from '@/apis/agents/agent_management';
import { WailsAgentStoreAPI } from '@/apis/agents/agent_store';
import { WailsBackendAPI } from '@/apis/backend/backend';
import { WailsAttachmentsDropAPI } from '@/apis/contexts/attachmentsdrop';
import { WailsTextStoreAPI } from '@/apis/contexts/text_store';
import { WailsLogger } from '@/apis/logs/logger';
import { WailsMCPAggregateAPI } from '@/apis/mcps/mcp_aggregate';
import { MCPManagementAPI } from '@/apis/mcps/mcp_management';
import { WailsMCPRuntimeAPI } from '@/apis/mcps/mcp_runtime';
import { WailsMCPStoreAPI } from '@/apis/mcps/mcp_store';
import { WailsModelAggregateAPI } from '@/apis/models/model_aggregate';
import { ModelManagementAPI } from '@/apis/models/model_management';
import { WailsModelStoreAPI } from '@/apis/models/model_store';
import { WorkflowSessionManagementAPI } from '@/apis/sessions/workflowsession_management';
import { WailsWorkflowSessionAPI } from '@/apis/sessions/workflowsession_runtime';
import { WailsSettingStoreAPI } from '@/apis/settings/settingstore';
import { WailsSkillAggregateAPI } from '@/apis/skills/skill_aggregate';
import { SkillManagementAPI } from '@/apis/skills/skill_management';
import { WailsSkillStoreAPI } from '@/apis/skills/skill_store';
import { ToolManagementAPI } from '@/apis/tools/tool_management';
import { WailsToolStoreAPI } from '@/apis/tools/tool_store';
import { WorkspaceManagementAPI } from '@/apis/workspaces/workspace_management';
import { WailsWorkspaceRuntimeAPI } from '@/apis/workspaces/workspace_runtime';
import { WailsWorkspaceStoreAPI } from '@/apis/workspaces/workspace_store';

import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

import type { IAttachmentAPI, IAttachmentsDropAPI, ITextStoreAPI } from '@/appsdk/contexts/old_context_app_interface';
import type { ILogger } from '@/appsdk/logs/log_app_interface';
import type { IWorkflowSessionTransportAPI } from '@/appsdk/sessions/old_session_app_interface';
import { AppAPI, setAppAPI } from '@/appsdk/appapi';

import { WailsAttachmentAPI } from './contexts/attachment';

interface FrontendAPIs {
	backendLogAPI: ILogger;
	attachmentsDropAPI: IAttachmentsDropAPI;
	attachmentAPI: IAttachmentAPI;
	backendAPI: IBackendAPI;
	settingstoreAPI: ISettingStoreAPI;
	modelManagementAPI: ModelManagementAPI;
	toolManagementAPI: ToolManagementAPI;
	skillManagementAPI: SkillManagementAPI;
	mcpManagementAPI: MCPManagementAPI;
	workspaceManagementAPI: WorkspaceManagementAPI;
	agentManagementAPI: AgentManagementAPI;
	workflowSessionManagementAPI: WorkflowSessionManagementAPI;
	textStoreAPI: ITextStoreAPI;
}

function createFrontendAPIs(): FrontendAPIs {
	if (!IS_WAILS_PLATFORM) {
		throw new Error('Unsupported platform');
	}

	const backendAPI = new WailsBackendAPI();
	const backendLogAPI = new WailsLogger();

	const attachmentAPI = new WailsAttachmentAPI();
	const attachmentsDropAPI = new WailsAttachmentsDropAPI();

	const settingstoreAPI = new WailsSettingStoreAPI();

	const modelStoreAPI = new WailsModelStoreAPI();
	const modelAggregateAPI = new WailsModelAggregateAPI();
	const modelManagementAPI = new ModelManagementAPI(modelStoreAPI, modelAggregateAPI);

	const toolStoreAPI = new WailsToolStoreAPI();
	const toolManagementAPI = new ToolManagementAPI(toolStoreAPI);

	const skillStoreAPI = new WailsSkillStoreAPI();
	const skillAggregateAPI = new WailsSkillAggregateAPI();

	const mcpStoreAPI = new WailsMCPStoreAPI();
	const mcpRuntimeAPI = new WailsMCPRuntimeAPI();
	const mcpAggregateAPI = new WailsMCPAggregateAPI();
	const mcpManagementAPI = new MCPManagementAPI(
		mcpStoreAPI,
		mcpAggregateAPI,
		mcpRuntimeAPI,
		toolManagementAPI,
		modelManagementAPI
	);

	const agentStoreAPI = new WailsAgentStoreAPI();
	const textStoreAPI = new WailsTextStoreAPI();
	const agentManagementAPI = new AgentManagementAPI(agentStoreAPI);

	const workspaceStoreAPI = new WailsWorkspaceStoreAPI();
	const workspaceRuntimeAPI = new WailsWorkspaceRuntimeAPI();
	const workspaceManagementAPI = new WorkspaceManagementAPI(
		workspaceStoreAPI,
		workspaceRuntimeAPI,
		toolManagementAPI,
		modelManagementAPI
	);

	const workflowSessionTransport: IWorkflowSessionTransportAPI = new WailsWorkflowSessionAPI();
	const workflowSessionManagementAPI = new WorkflowSessionManagementAPI(
		workflowSessionTransport,
		agentManagementAPI,
		mcpManagementAPI,
		modelManagementAPI,
		toolManagementAPI
	);

	const skillManagementAPI = new SkillManagementAPI(
		skillStoreAPI,
		skillAggregateAPI,
		toolManagementAPI,
		modelManagementAPI,
		workflowSessionManagementAPI
	);

	return {
		backendLogAPI,
		attachmentAPI,
		attachmentsDropAPI,
		backendAPI,
		settingstoreAPI,
		modelManagementAPI,
		toolManagementAPI,
		skillManagementAPI,
		mcpManagementAPI,
		workspaceManagementAPI,
		agentManagementAPI,
		workflowSessionManagementAPI,
		textStoreAPI,
	};
}

const frontendAPIs = createFrontendAPIs();

export const backendLogAPI = frontendAPIs.backendLogAPI;
setFrontendErrorLogger(backendLogAPI);
setChatTraceBackendLogger(frontendAPIs.backendLogAPI);

export const attachmentAPI = frontendAPIs.attachmentAPI;
export const attachmentsDropAPI = frontendAPIs.attachmentsDropAPI;
export const backendAPI = frontendAPIs.backendAPI;
export const settingstoreAPI = frontendAPIs.settingstoreAPI;
export const modelManagementAPI = frontendAPIs.modelManagementAPI;
export const toolManagementAPI = frontendAPIs.toolManagementAPI;
export const skillManagementAPI = frontendAPIs.skillManagementAPI;
export const mcpManagementAPI = frontendAPIs.mcpManagementAPI;
export const workspaceManagementAPI = frontendAPIs.workspaceManagementAPI;
export const agentManagementAPI = frontendAPIs.agentManagementAPI;
export const workflowSessionManagementAPI = frontendAPIs.workflowSessionManagementAPI;
export const textStoreAPI = frontendAPIs.textStoreAPI;

const appAPI = new AppAPI({
	logger: backendLogAPI,
	agents: agentManagementAPI,
	models: modelManagementAPI,
	tools: toolManagementAPI,
	skills: skillManagementAPI,
	mcp: mcpManagementAPI,
	workspaces: workspaceManagementAPI,
	text: textStoreAPI,
	attachments: attachmentAPI,
	attachmentDrops: attachmentsDropAPI,
	sessions: workflowSessionManagementAPI,
});
setAppAPI(appAPI);
