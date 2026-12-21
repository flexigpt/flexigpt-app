import { setChatTraceBackendLogger } from '@/lib/chat_trace';
import { IS_WAILS_PLATFORM } from '@/lib/features';
import { setFrontendErrorLogger } from '@/lib/frontend_error_reporter';

import { AgentManagementAPI } from '@/apis/agents/agent_management';
import { AppRuntimeProvider } from '@/apis/app/app_runtime';
import { diffUtilities } from '@/apis/app/diff_utils';
import { identityUtilities } from '@/apis/app/identity_utils';
import { jsonUtilities } from '@/apis/app/json_utils';
import { markdownUtilities } from '@/apis/app/markdown_utils';
import * as attachmentBridge from '@/apis/contexts/attachment';
import * as attachmentsDropBridge from '@/apis/contexts/attachmentsdrop';
import * as textBridge from '@/apis/contexts/text_store';
import { HostAppAPI } from '@/apis/host/host_bridge';
import * as loggerBridge from '@/apis/logs/logger';
import { MCPManagementAPI } from '@/apis/mcps/mcp_management';
import { ModelManagementAPI } from '@/apis/models/model_management';
import { CommandRecoveryService } from '@/apis/sessions/command_recovery';
import { createRecoveringSessionAPI } from '@/apis/sessions/recovering_session_api';
import { SessionActionAPI } from '@/apis/sessions/session_action_api';
import { SessionActionRegistry } from '@/apis/sessions/session_action_registry';
import { SessionAuthoringAPI } from '@/apis/sessions/session_authoring_api';
import { createAppSessionServices } from '@/apis/sessions/session_services';
import { SessionViewAPI } from '@/apis/sessions/session_view_api';
import { WorkflowSessionManagementAPI } from '@/apis/sessions/workflowsession_management';
import { SkillManagementAPI } from '@/apis/skills/skill_management';
import { ToolManagementAPI } from '@/apis/tools/tool_management';
import { WorkspaceManagementAPI } from '@/apis/workspaces/workspace_management';

import type { AppRuntimeServices } from '@/appsdk/app/app_runtime_interface';
import type { IAttachmentAppAPI, IAttachmentsDropAppAPI, ITextAppAPI } from '@/appsdk/contexts/context_app_interface';
import type { ILogger } from '@/appsdk/logs/log_app_interface';
import { AppAPI, setAppAPI } from '@/appsdk/app/appapi';
import { AppCommandOperation } from '@/appsdk/commands/command';
import { ManagementAPI, setManagementAPI } from '@/managementsdk/app/managementapi';
import { ManagementPageAPI, setManagementPageAPI } from '@/managementsdk/app/managementpageapi';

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
setChatTraceBackendLogger(backendLogAPI);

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

const runtimeID = identityUtilities.newLocalID();
const commandRecovery = new CommandRecoveryService(runtimeID, Object.values(AppCommandOperation));
const actionRegistry = new SessionActionRegistry(runtimeID);
const recoveringSessionAPI = createRecoveringSessionAPI(workflowSessionManagementAPI, commandRecovery);
const sessionViewAPI = new SessionViewAPI(workflowSessionManagementAPI, actionRegistry);
const sessionActionAPI = new SessionActionAPI(workflowSessionManagementAPI, actionRegistry, commandRecovery);
const sessionAuthoringAPI = new SessionAuthoringAPI();
const appSessionServices = createAppSessionServices({
	session: recoveringSessionAPI,
	views: sessionViewAPI,
	actions: sessionActionAPI,
	authoring: sessionAuthoringAPI,
	commands: commandRecovery,
});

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
	sessions: recoveringSessionAPI,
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

export const appRuntimeServices: AppRuntimeServices = {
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
	sessions: appSessionServices,
	host: hostAPI,
	utilities: {
		identity: identityUtilities,
		json: jsonUtilities,
		markdown: markdownUtilities,
		diff: diffUtilities,
	},
};

const appRuntimeProvider = new AppRuntimeProvider();
export const appRuntimeBinding = appRuntimeProvider.initialize({
	context: {
		applicationID: 'flexigpt',
		runtimeID,
	},
	services: appRuntimeServices,
	releaseLocalResources: async () => {
		sessionViewAPI.dispose();
		commandRecovery.dispose();
		actionRegistry.dispose();
	},
});
export const appRuntime = appRuntimeBinding.runtime;
