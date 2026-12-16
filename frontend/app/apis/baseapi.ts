import { setChatTraceBackendLogger } from '@/lib/chat_trace';
import { IS_WAILS_PLATFORM } from '@/lib/features';
import { setFrontendErrorLogger } from '@/lib/frontend_error_reporter';

import type { IBackendAPI } from '@/apis/backend/backend_interface';
import { AgentManagementAPI } from '@/apis/agents/agent_management';
import * as backendBridge from '@/apis/backend/backend';
import * as attachmentBridge from '@/apis/contexts/attachment';
import * as attachmentsDropBridge from '@/apis/contexts/attachmentsdrop';
import * as textBridge from '@/apis/contexts/text_store';
import * as loggerBridge from '@/apis/logs/logger';
import { MCPManagementAPI } from '@/apis/mcps/mcp_management';
import { ModelManagementAPI } from '@/apis/models/model_management';
import { WorkflowSessionManagementAPI } from '@/apis/sessions/workflowsession_management';
import * as settingStoreBridge from '@/apis/settings/settingstore';
import { SkillManagementAPI } from '@/apis/skills/skill_management';
import { ToolManagementAPI } from '@/apis/tools/tool_management';
import { WorkspaceManagementAPI } from '@/apis/workspaces/workspace_management';

import type { ISettingStoreAPI } from '@/components/settings/setting_store_interface';

import type {
	IAttachmentAppAPI,
	IAttachmentsDropAppAPI,
	IAttachmentsDropHostAPI,
	ITextAppAPI,
} from '@/appsdk/contexts/context_app_interface';
import type { ILogger } from '@/appsdk/logs/log_app_interface';
import { AppAPI, setAppAPI } from '@/appsdk/appapi';
import { ManagementAPI, setManagementAPI } from '@/appsdk/managementapi';
import { ManagementPageAPI, setManagementPageAPI } from '@/appsdk/managementpageapi';

if (!IS_WAILS_PLATFORM) {
	throw new Error('Unsupported platform');
}

export const backendLogAPI: ILogger = {
	log: loggerBridge.log,
	error: loggerBridge.error,
	info: loggerBridge.info,
	debug: loggerBridge.debug,
	warn: loggerBridge.warn,
};
setFrontendErrorLogger(backendLogAPI);
setChatTraceBackendLogger(backendLogAPI);

export const backendAPI: IBackendAPI = {
	appQuit: backendBridge.appQuit,
	appWindowMinimise: backendBridge.appWindowMinimise,
	appWindowToggleMaximise: backendBridge.appWindowToggleMaximise,
	isAppWindowMaximised: backendBridge.isAppWindowMaximised,
	getAppVersion: backendBridge.getAppVersion,
	ping: backendBridge.ping,
	pickDirectoryPath: backendBridge.pickDirectoryPath,
	pickFilePaths: backendBridge.pickFilePaths,
	openURL: backendBridge.openURL,
	applyUnifiedDiff: backendBridge.applyUnifiedDiff,
};

export const settingstoreAPI: ISettingStoreAPI = {
	setAppTheme: settingStoreBridge.setAppTheme,
	setDebugSettings: settingStoreBridge.setDebugSettings,
	getSettings: settingStoreBridge.getSettings,
};

export const attachmentAPI: IAttachmentAppAPI = {
	openURLAsAttachment: attachmentBridge.openURLAsAttachment,
	saveFile: attachmentBridge.saveFile,
	openMultipleFilesAsAttachments: attachmentBridge.openMultipleFilesAsAttachments,
	openDirectoryAsAttachments: attachmentBridge.openDirectoryAsAttachments,
	getPathsAsAttachments: attachmentBridge.getPathsAsAttachments,
};

export const attachmentsDropAPI: IAttachmentsDropAppAPI & IAttachmentsDropHostAPI = {
	startListener: attachmentsDropBridge.startListener,
	registerDropTarget: attachmentsDropBridge.registerDropTarget,
	setNoTargetHandler: attachmentsDropBridge.setNoTargetHandler,
};

export const textStoreAPI: ITextAppAPI = {
	materializeText: textBridge.materializeText,
};

export const modelManagementAPI = new ModelManagementAPI();
export const toolManagementAPI = new ToolManagementAPI();
export const mcpManagementAPI = new MCPManagementAPI(toolManagementAPI, modelManagementAPI);
export const agentManagementAPI = new AgentManagementAPI();
export const workspaceManagementAPI = new WorkspaceManagementAPI(toolManagementAPI, modelManagementAPI);
export const workflowSessionManagementAPI = new WorkflowSessionManagementAPI(
	agentManagementAPI,
	mcpManagementAPI,
	modelManagementAPI,
	toolManagementAPI
);
export const skillManagementAPI = new SkillManagementAPI(
	toolManagementAPI,
	modelManagementAPI,
	workflowSessionManagementAPI
);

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
