import { setChatTraceBackendLogger } from '@/lib/chat_trace';
import { IS_WAILS_PLATFORM } from '@/lib/features';
import { setFrontendErrorLogger } from '@/lib/frontend_error_reporter';

import type { IBackendAPI } from '@/apis/backend_interface';
import { AgentManagementAPI } from '@/apis/agent_management';
import { MCPManagementAPI } from '@/apis/mcp_management';
import { ModelManagementAPI } from '@/apis/model_management';
import { SkillManagementAPI } from '@/apis/skill_management';
import { ToolManagementAPI } from '@/apis/tool_management';
import { WailsAgentStoreAPI } from '@/apis/wailsapi/agent_store';
import { WailsAttachmentAPI } from '@/apis/wailsapi/attachment';
import { WailsAttachmentsDropAPI } from '@/apis/wailsapi/attachmentsdrop';
import { WailsBackendAPI } from '@/apis/wailsapi/backend';
import { WailsLogger } from '@/apis/wailsapi/logger';
import { WailsMCPAggregateAPI } from '@/apis/wailsapi/mcp_aggregate';
import { WailsMCPRuntimeAPI } from '@/apis/wailsapi/mcp_runtime';
import { WailsMCPStoreAPI } from '@/apis/wailsapi/mcp_store';
import { WailsModelAggregateAPI } from '@/apis/wailsapi/model_aggregate';
import { WailsModelStoreAPI } from '@/apis/wailsapi/model_store';
import { WailsSettingStoreAPI } from '@/apis/wailsapi/settingstore';
import { WailsSkillAggregateAPI } from '@/apis/wailsapi/skill_aggregate';
import { WailsSkillStoreAPI } from '@/apis/wailsapi/skill_store';
import { WailsTextStoreAPI } from '@/apis/wailsapi/text_store';
import { WailsToolStoreAPI } from '@/apis/wailsapi/tool_store';
import { WailsWorkflowSessionAPI } from '@/apis/wailsapi/workflowsession_runtime';
import { WailsWorkspaceRuntimeAPI } from '@/apis/wailsapi/workspace_runtime';
import { WailsWorkspaceStoreAPI } from '@/apis/wailsapi/workspace_store';
import { WorkflowSessionManagementAPI } from '@/apis/workflowsession_management';
import { WorkspaceManagementAPI } from '@/apis/workspace_management';

import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

import type { IAttachmentAPI, IAttachmentsDropAPI, ITextStoreAPI } from '@/appsdk/contexts/old_context_app_interface';
import type { ILogger } from '@/appsdk/logs/log_app_interface';
import type { IWorkflowSessionTransportAPI } from '@/appsdk/sessions/old_session_app_interface';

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

	const settingstoreAPI = new WailsSettingStoreAPI();

	const backendAPI = new WailsBackendAPI();
	const backendLogAPI = new WailsLogger();

	const attachmentAPI = new WailsAttachmentAPI();
	const attachmentsDropAPI = new WailsAttachmentsDropAPI();

	const workflowSessionTransport: IWorkflowSessionTransportAPI = new WailsWorkflowSessionAPI();
	const workflowSessionManagementAPI = new WorkflowSessionManagementAPI(workflowSessionTransport);

	const modelStoreAPI = new WailsModelStoreAPI();
	const modelAggregateAPI = new WailsModelAggregateAPI();
	const modelManagementAPI = new ModelManagementAPI(modelStoreAPI, modelAggregateAPI);

	const toolStoreAPI = new WailsToolStoreAPI();
	const toolManagementAPI = new ToolManagementAPI(toolStoreAPI);

	const skillStoreAPI = new WailsSkillStoreAPI();
	const skillAggregateAPI = new WailsSkillAggregateAPI();
	const skillManagementAPI = new SkillManagementAPI(
		skillStoreAPI,
		skillAggregateAPI,
		toolManagementAPI,
		modelManagementAPI,
		workflowSessionManagementAPI
	);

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
