import { AppAPI, setAppAPI } from '@/appsdk/app/spec/appapi';

import type { ILogger } from '@/appsdk/logs/spec/log_app_interface';

import type {
	IAttachmentAppAPI,
	IAttachmentsDropAppAPI,
	ITextAppAPI,
} from '@/appsdk/contexts/spec/context_app_interface';

import { ManagementAPI, setManagementAPI } from '@/managementsdk/app/spec/managementapi';
import { ManagementPageAPI, setManagementPageAPI } from '@/managementsdk/app/spec/managementpageapi';

import { AgentManagementAPI } from '@/apis/agents/agent_management';
import * as attachmentBridge from '@/apis/contexts/attachment';
import * as attachmentsDropBridge from '@/apis/contexts/attachmentsdrop';
import * as textBridge from '@/apis/contexts/text_store';
import { HostAppAPI } from '@/apis/host/host_bridge';
import * as loggerBridge from '@/apis/logs/logger';
import { MCPManagementAPI } from '@/apis/mcps/mcp_management';
import { ModelManagementAPI } from '@/apis/models/model_management';
import { WorkflowSessionManagementAPI } from '@/apis/sessions/workflowsession_management';
import { SkillManagementAPI } from '@/apis/skills/skill_management';
import { ToolManagementAPI } from '@/apis/tools/tool_management';
import { UserDataAppAPI } from '@/apis/users/user_data_bridge';
import { WorkspaceManagementAPI } from '@/apis/workspaces/workspace_management';

import { setFrontendErrorLogger } from '@/hostenv/apperror/frontend_error_reporter';
import { hostDarkModeSource } from '@/hostenv/settings/host_theme';

const IS_WAILS_PLATFORM = import.meta.env.VITE_PLATFORM === 'wails';

if (!IS_WAILS_PLATFORM) {
	throw new Error('Unsupported platform');
}

const backendLogAPI: ILogger = {
	log: loggerBridge.log,
	error: loggerBridge.error,
	info: loggerBridge.info,
	debug: loggerBridge.debug,
	warn: loggerBridge.warn,
};
setFrontendErrorLogger(backendLogAPI);

const attachmentAPI: IAttachmentAppAPI = {
	openURLAsAttachment: attachmentBridge.openURLAsAttachment,
	saveFile: attachmentBridge.saveFile,
	openMultipleFilesAsAttachments: attachmentBridge.openMultipleFilesAsAttachments,
	openDirectoryAsAttachments: attachmentBridge.openDirectoryAsAttachments,
	getPathsAsAttachments: attachmentBridge.getPathsAsAttachments,
};

const attachmentsDropAPI: IAttachmentsDropAppAPI = {
	registerDropTarget: attachmentsDropBridge.registerDropTarget,
};

const textStoreAPI: ITextAppAPI = {
	materializeText: textBridge.materializeText,
};

const hostAPI = new HostAppAPI();
const userDataAPI = new UserDataAppAPI();

const modelManagementAPI = new ModelManagementAPI();
const toolManagementAPI = new ToolManagementAPI();
const mcpManagementAPI = new MCPManagementAPI(toolManagementAPI, modelManagementAPI);
const agentManagementAPI = new AgentManagementAPI();
const workspaceManagementAPI = new WorkspaceManagementAPI(toolManagementAPI, modelManagementAPI);

const workflowSessionManagementAPI = new WorkflowSessionManagementAPI(
	agentManagementAPI,
	mcpManagementAPI,
	modelManagementAPI,
	toolManagementAPI
);

const skillManagementAPI = new SkillManagementAPI(toolManagementAPI, modelManagementAPI, workflowSessionManagementAPI);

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
	host: hostAPI,
	hostEnvironment: Object.freeze({ isDark: hostDarkModeSource }),
	users: userDataAPI,
	sessions: workflowSessionManagementAPI,
});
setAppAPI(appAPI);

const managementAPI = new ManagementAPI({
	agents: agentManagementAPI,
	models: modelManagementAPI,
	tools: toolManagementAPI,
	skills: skillManagementAPI,
	mcp: mcpManagementAPI,
	workspaces: workspaceManagementAPI,
});
setManagementAPI(managementAPI);

const managementPageAPI = new ManagementPageAPI({
	agents: agentManagementAPI,
	models: modelManagementAPI,
	tools: toolManagementAPI,
	skills: skillManagementAPI,
	mcp: mcpManagementAPI,
	workspaces: workspaceManagementAPI,
});
setManagementPageAPI(managementPageAPI);
