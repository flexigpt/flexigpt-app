// oxlint-disable import/no-mutable-exports
import type { IBackendAPI } from '@/apis/backend_interface';

import type { IAgentAppAPI } from '@/appsdk/agents/agent_app_interface';
import type {
	IAttachmentAppAPI,
	IAttachmentsDropAppAPI,
	IContextAppAPI,
	ITextAppAPI,
} from '@/appsdk/contexts/context_app_interface';
import type { ILogger } from '@/appsdk/logs/log_app_interface';
import type { IMCPAppAPI } from '@/appsdk/mcps/mcp_app_interface';
import type { IModelAppAPI } from '@/appsdk/models/model_app_interface';
import type { IDirectToolAppAPI } from '@/appsdk/sessions/direct_tool_app_interface';
import type { IBaseSessionAppAPI, IWorkflowSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type { IMCPAppSessionAPI } from '@/appsdk/sessions/session_mcp_app_interface';
import type { IWorkflowAppAPI } from '@/appsdk/sessions/workflow_app_interface';
import type { ISkillAppAPI } from '@/appsdk/skills/skill_app_interface';
import type { IToolAppAPI } from '@/appsdk/tools/tool_app_interface';
import type { IWorkspaceAppAPI } from '@/appsdk/workspaces/workspace_app_interface';

export interface AppAPIDependencies {
	backend: IBackendAPI;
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

	sessions: IWorkflowSessionAppAPI;
}

/**
 * Application-facing SDK composition.
 *
 * Consumer applications receive either this object or a narrower object
 * composed from its domain APIs.
 */
export class AppAPI {
	readonly backend: IBackendAPI;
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
	readonly context: IContextAppAPI;

	readonly sessions: IWorkflowSessionAppAPI;
	readonly baseSessions: IBaseSessionAppAPI;
	readonly workflows: IWorkflowAppAPI;
	readonly mcpSessionApps: IMCPAppSessionAPI;
	readonly directTools: IDirectToolAppAPI;

	constructor(dependencies: AppAPIDependencies) {
		this.backend = dependencies.backend;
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
		this.context = {
			text: dependencies.text,
			attachments: dependencies.attachments,
			drops: dependencies.attachmentDrops,
		};

		this.sessions = dependencies.sessions;
		this.baseSessions = dependencies.sessions;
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

let currentAppAPI: AppAPI | undefined;

export let agentAppAPI = uninitializedAPI<IAgentAppAPI>('agentAppAPI');
export let modelAppAPI = uninitializedAPI<IModelAppAPI>('modelAppAPI');
export let toolAppAPI = uninitializedAPI<IToolAppAPI>('toolAppAPI');
export let skillAppAPI = uninitializedAPI<ISkillAppAPI>('skillAppAPI');
export let mcpAppAPI = uninitializedAPI<IMCPAppAPI>('mcpAppAPI');
export let workspaceAppAPI = uninitializedAPI<IWorkspaceAppAPI>('workspaceAppAPI');

export let textAppAPI = uninitializedAPI<ITextAppAPI>('textAppAPI');
export let attachmentAppAPI = uninitializedAPI<IAttachmentAppAPI>('attachmentAppAPI');
export let attachmentsDropAppAPI = uninitializedAPI<IAttachmentsDropAppAPI>('attachmentsDropAppAPI');
export let contextAppAPI = uninitializedAPI<IContextAppAPI>('contextAppAPI');

export let workflowSessionAppAPI = uninitializedAPI<IWorkflowSessionAppAPI>('workflowSessionAppAPI');
export let baseSessionAppAPI = uninitializedAPI<IBaseSessionAppAPI>('baseSessionAppAPI');
export let workflowAppAPI = uninitializedAPI<IWorkflowAppAPI>('workflowAppAPI');
export let mcpSessionAppAPI = uninitializedAPI<IMCPAppSessionAPI>('mcpSessionAppAPI');
export let directToolAppAPI = uninitializedAPI<IDirectToolAppAPI>('directToolAppAPI');

export let backendAppAPI = uninitializedAPI<IBackendAPI>('backendAppAPI');
export let appLogger = uninitializedAPI<ILogger>('appLogger');

/**
 * Installs one complete application SDK composition.
 *
 * Repeated initialization is supported for tests and controlled application
 * reconfiguration.
 */
export function setAppAPI(api: AppAPI): void {
	currentAppAPI = api;

	agentAppAPI = api.agents;
	modelAppAPI = api.models;
	toolAppAPI = api.tools;
	skillAppAPI = api.skills;
	mcpAppAPI = api.mcp;
	workspaceAppAPI = api.workspaces;

	textAppAPI = api.text;
	attachmentAppAPI = api.attachments;
	attachmentsDropAppAPI = api.attachmentDrops;
	contextAppAPI = api.context;

	workflowSessionAppAPI = api.sessions;
	baseSessionAppAPI = api.baseSessions;
	workflowAppAPI = api.workflows;
	mcpSessionAppAPI = api.mcpSessionApps;
	directToolAppAPI = api.directTools;

	backendAppAPI = api.backend;
	appLogger = api.logger;
}

export function getAppAPI(): AppAPI {
	if (!currentAppAPI) {
		throw new Error('App SDK was used before setAppAPI() initialized it.');
	}

	return currentAppAPI;
}
