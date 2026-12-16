import { setChatTraceBackendLogger } from '@/lib/chat_trace';
import { IS_WAILS_PLATFORM } from '@/lib/features';
import { setFrontendErrorLogger } from '@/lib/frontend_error_reporter';

import { AgentManagementPageProjection } from '@/apis/agent_management_page';
import { MCPManagementPageProjection } from '@/apis/mcp_management_page';
import { ModelManagementPageProjection } from '@/apis/model_management_page';
import { SkillManagementPageProjection } from '@/apis/skill_management_page';
import { ToolManagementPageProjection } from '@/apis/tool_management_page';
import { WailsAttachmentAPI } from '@/apis/wailsapi/attachment';
import { WailsAttachmentsDropAPI } from '@/apis/wailsapi/attachmentsdrop';
import { WailsBackendAPI } from '@/apis/wailsapi/backend';
import { WailsLogger } from '@/apis/wailsapi/logger';
import {
	listWorkflowTargetCandidatesFromAppAPIs,
	WailsAgentAppAPI,
	WailsMCPAppAPI,
	WailsModelAppAPI,
	WailsSkillAppAPI,
	WailsToolAppAPI,
	WailsWorkflowSessionAppAPI,
	WailsWorkspaceAppAPI,
} from '@/apis/wailsapi/sdk_app';
import {
	WailsAgentManagementAPI,
	WailsMCPManagementAPI,
	WailsModelManagementAPI,
	WailsSkillManagementAPI,
	WailsToolManagementAPI,
	WailsWorkspaceManagementAPI,
} from '@/apis/wailsapi/sdk_management';
import { WailsSettingStoreAPI } from '@/apis/wailsapi/settingstore';
import { WailsTextStoreAPI } from '@/apis/wailsapi/text_store';
import { WailsWorkflowSessionAPI } from '@/apis/wailsapi/workflowsession_runtime';
import { WorkspaceManagementPageProjection } from '@/apis/workspace_management_page';

import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

import type { ILogger } from '@/appsdk/logs/log_app_interface';
import type { IWorkflowSessionTransportAPI } from '@/appsdk/sessions/old_session_app_interface';
import { AppAPI, setAppAPI } from '@/appsdk/appapi';
import { ManagementAPI, setManagementAPI } from '@/appsdk/managementapi';
import { ManagementPageAPI, setManagementPageAPI } from '@/appsdk/managementpageapi';

interface FrontendAPIs {
	backendLogAPI: ILogger;
	attachmentsDropAPI: WailsAttachmentsDropAPI;
	attachmentAPI: WailsAttachmentAPI;
	backendAPI: WailsBackendAPI;
	settingstoreAPI: ISettingStoreAPI;
	modelManagementAPI: WailsModelManagementAPI;
	toolManagementAPI: WailsToolManagementAPI;
	skillManagementAPI: WailsSkillManagementAPI;
	mcpManagementAPI: WailsMCPManagementAPI;
	workspaceManagementAPI: WailsWorkspaceManagementAPI;
	agentManagementAPI: WailsAgentManagementAPI;
	workflowSessionManagementAPI: WailsWorkflowSessionAppAPI;
	textStoreAPI: WailsTextStoreAPI;

	appAPI: AppAPI;
	managementAPI: ManagementAPI;
	managementPageAPI: ManagementPageAPI;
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

	const modelManagementAPI = new WailsModelManagementAPI();
	const toolManagementAPI = new WailsToolManagementAPI();
	const agentManagementAPI = new WailsAgentManagementAPI();

	const modelAppAPI = new WailsModelAppAPI(modelManagementAPI, workflowSessionTransport);
	const toolAppAPI = new WailsToolAppAPI(toolManagementAPI);
	const agentAppAPI = new WailsAgentAppAPI(agentManagementAPI);

	const skillManagementAPI = new WailsSkillManagementAPI(
		toolManagementAPI,
		modelManagementAPI,
		workflowSessionTransport
	);
	const skillAppAPI = new WailsSkillAppAPI(skillManagementAPI);

	const mcpManagementAPI = new WailsMCPManagementAPI(toolManagementAPI, modelManagementAPI);
	const mcpAppAPI = new WailsMCPAppAPI(mcpManagementAPI);

	const workspaceManagementAPI = new WailsWorkspaceManagementAPI(toolManagementAPI, modelManagementAPI);
	const workspaceAppAPI = new WailsWorkspaceAppAPI(workspaceManagementAPI);

	const workflowSessionManagementAPI = new WailsWorkflowSessionAppAPI(workflowSessionTransport, () =>
		listWorkflowTargetCandidatesFromAppAPIs({
			agents: agentAppAPI,
			models: modelAppAPI,
			tools: toolAppAPI,
			mcp: mcpAppAPI,
			listWorkflowOptions: () => workflowSessionTransport.listWorkflowOptions(),
		})
	);

	const textStoreAPI = new WailsTextStoreAPI();

	const appAPI = new AppAPI({
		backend: backendAPI,
		logger: backendLogAPI,
		agents: agentAppAPI,
		models: modelAppAPI,
		tools: toolAppAPI,
		skills: skillAppAPI,
		mcp: mcpAppAPI,
		workspaces: workspaceAppAPI,
		text: textStoreAPI,
		attachments: attachmentAPI,
		attachmentDrops: attachmentsDropAPI,
		sessions: workflowSessionManagementAPI,
	});

	const managementAPI = new ManagementAPI({
		settings: settingstoreAPI,
		agents: agentManagementAPI,
		models: modelManagementAPI,
		tools: toolManagementAPI,
		skills: skillManagementAPI,
		mcp: mcpManagementAPI,
		workspaces: workspaceManagementAPI,
	});

	const managementPageAPI = new ManagementPageAPI({
		agents: new AgentManagementPageProjection(managementAPI.agents, appAPI.agents),
		models: new ModelManagementPageProjection(managementAPI.models, appAPI.models),
		tools: new ToolManagementPageProjection(managementAPI.tools, appAPI.tools),
		skills: new SkillManagementPageProjection(managementAPI.skills, appAPI.skills),
		mcp: new MCPManagementPageProjection(managementAPI.mcp),
		workspaces: new WorkspaceManagementPageProjection(managementAPI.workspaces),
	});

	setAppAPI(appAPI);
	setManagementAPI(managementAPI);
	setManagementPageAPI(managementPageAPI);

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
		appAPI,
		managementAPI,
		managementPageAPI,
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

/** @public */
export const appAPI = frontendAPIs.appAPI;
/** @public */
export const managementAPI = frontendAPIs.managementAPI;
/** @public */
export const managementPageAPI = frontendAPIs.managementPageAPI;
