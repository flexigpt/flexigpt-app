// oxlint-disable import/no-mutable-exports
import type { ILogger } from '@/appsdk/logs/spec/log_app_interface';

import type { IAgentAppAPI } from '@/appsdk/agents/spec/agent_app_interface';

import type {
	IAttachmentAppAPI,
	IAttachmentsDropAppAPI,
	ITextAppAPI,
} from '@/appsdk/contexts/spec/context_app_interface';

import type { IMCPAppAPI } from '@/appsdk/mcps/spec/mcp_app_interface';

import type { IModelAppAPI } from '@/appsdk/models/spec/model_app_interface';

import type { IDirectToolAppAPI } from '@/appsdk/sessions/spec/direct_tool_app_interface';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/spec/session_app_interface';
import type { IMCPAppSessionAPI } from '@/appsdk/sessions/spec/session_mcp_app_interface';
import type { IWorkflowAppAPI } from '@/appsdk/sessions/spec/workflow_app_interface';

import type { ISkillAppAPI } from '@/appsdk/skills/spec/skill_app_interface';

import type { IToolAppAPI } from '@/appsdk/tools/spec/tool_app_interface';

import type { IWorkspaceAppAPI } from '@/appsdk/workspaces/spec/workspace_app_interface';

import type { IHostAppAPI } from '@/appsdk/host/spec/host_app_interface';
import type { IHostEnvironmentAppAPI } from '@/appsdk/host/spec/host_environment';
import { EMPTY_HOST_ENVIRONMENT } from '@/appsdk/host/spec/host_environment';

import type { IUserDataAppAPI } from '@/appsdk/users/spec/user_app_interface';

export interface AppAPIDependencies {
	logger: ILogger;

	agents: IAgentAppAPI;
	models: IModelAppAPI;
	tools: IToolAppAPI;
	skills: ISkillAppAPI;
	mcp: IMCPAppAPI;
	workspaces: IWorkspaceAppAPI;

	text: ITextAppAPI;
	attachments: IAttachmentAppAPI;
	attachmentDrops: IAttachmentsDropAppAPI;
	host: IHostAppAPI;
	hostEnvironment?: IHostEnvironmentAppAPI;
	users: IUserDataAppAPI;

	sessions: IWorkflowSessionAppAPI;
}

/**
 * Application-facing SDK composition.
 *
 * Consumer applications receive either this object or a narrower object
 * composed from its domain APIs.
 */
export class AppAPI {
	readonly logger: ILogger;

	readonly agents: IAgentAppAPI;
	readonly models: IModelAppAPI;
	readonly tools: IToolAppAPI;
	readonly skills: ISkillAppAPI;
	readonly mcp: IMCPAppAPI;
	readonly workspaces: IWorkspaceAppAPI;

	readonly text: ITextAppAPI;
	readonly attachments: IAttachmentAppAPI;
	readonly attachmentDrops: IAttachmentsDropAppAPI;
	readonly host: IHostAppAPI;
	readonly hostEnvironment: IHostEnvironmentAppAPI;
	readonly users: IUserDataAppAPI;

	readonly sessions: IWorkflowSessionAppAPI;
	readonly workflows: IWorkflowAppAPI;
	readonly mcpSessionApps: IMCPAppSessionAPI;
	readonly directTools: IDirectToolAppAPI;

	constructor(dependencies: AppAPIDependencies) {
		this.logger = dependencies.logger;

		this.agents = dependencies.agents;
		this.models = dependencies.models;
		this.tools = dependencies.tools;
		this.skills = dependencies.skills;
		this.mcp = dependencies.mcp;
		this.workspaces = dependencies.workspaces;

		this.text = dependencies.text;
		this.attachments = dependencies.attachments;
		this.attachmentDrops = dependencies.attachmentDrops;
		this.host = dependencies.host;
		this.hostEnvironment = dependencies.hostEnvironment ?? EMPTY_HOST_ENVIRONMENT;
		this.users = dependencies.users;

		this.sessions = dependencies.sessions;
		this.workflows = dependencies.sessions;
		this.mcpSessionApps = dependencies.sessions;
		this.directTools = dependencies.sessions;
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
					throw new Error(`${name} was used before setAppAPI() initialized the App SDK.`);
				};
			},
		}
	) as T;
}

export let agentAppAPI = uninitializedAPI<IAgentAppAPI>('agentAppAPI');
export let modelAppAPI = uninitializedAPI<IModelAppAPI>('modelAppAPI');
export let toolAppAPI = uninitializedAPI<IToolAppAPI>('toolAppAPI');
export let skillAppAPI = uninitializedAPI<ISkillAppAPI>('skillAppAPI');
export let mcpAppAPI = uninitializedAPI<IMCPAppAPI>('mcpAppAPI');
export let workspaceAppAPI = uninitializedAPI<IWorkspaceAppAPI>('workspaceAppAPI');

export let textAppAPI = uninitializedAPI<ITextAppAPI>('textAppAPI');
export let attachmentAppAPI = uninitializedAPI<IAttachmentAppAPI>('attachmentAppAPI');
export let attachmentsDropAppAPI = uninitializedAPI<IAttachmentsDropAppAPI>('attachmentsDropAppAPI');

export let hostAppAPI = uninitializedAPI<IHostAppAPI>('hostAppAPI');
export let hostEnvironmentAppAPI: IHostEnvironmentAppAPI = EMPTY_HOST_ENVIRONMENT;
/** @public */
export let userDataAppAPI = uninitializedAPI<IUserDataAppAPI>('userDataAppAPI');
export let workflowSessionAppAPI = uninitializedAPI<IWorkflowSessionAppAPI>('workflowSessionAppAPI');
export let workflowAppAPI = uninitializedAPI<IWorkflowAppAPI>('workflowAppAPI');
/** @public */
export let mcpSessionAppAPI = uninitializedAPI<IMCPAppSessionAPI>('mcpSessionAppAPI');
/** @public */
export let directToolAppAPI = uninitializedAPI<IDirectToolAppAPI>('directToolAppAPI');

export let appLogger = uninitializedAPI<ILogger>('appLogger');

/**
 * Installs one complete application SDK composition.
 *
 * Repeated initialization is supported for tests and controlled application
 * reconfiguration.
 */
export function setAppAPI(api: AppAPI): void {
	agentAppAPI = api.agents;
	modelAppAPI = api.models;
	toolAppAPI = api.tools;
	skillAppAPI = api.skills;
	mcpAppAPI = api.mcp;
	workspaceAppAPI = api.workspaces;

	textAppAPI = api.text;
	attachmentAppAPI = api.attachments;
	attachmentsDropAppAPI = api.attachmentDrops;
	hostAppAPI = api.host;
	hostEnvironmentAppAPI = api.hostEnvironment;
	userDataAppAPI = api.users;

	workflowSessionAppAPI = api.sessions;
	workflowAppAPI = api.workflows;
	mcpSessionAppAPI = api.mcpSessionApps;
	directToolAppAPI = api.directTools;

	appLogger = api.logger;
}
