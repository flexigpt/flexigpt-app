// appsdk/app/app_runtime_interface.ts

import type { IAgentAppAPI } from '@/appsdk/agents/agent_app_interface';
import type { IAttachmentAppAPI, IAttachmentsDropAppAPI, ITextAppAPI } from '@/appsdk/contexts/context_app_interface';
import type { IHostAppAPI } from '@/appsdk/host/host_app_interface';
import type { ILogger } from '@/appsdk/logs/log_app_interface';
import type { IMCPAppAPI } from '@/appsdk/mcps/mcp_app_interface';
import type { IModelAppAPI } from '@/appsdk/models/model_app_interface';
import type { AppSessionServices } from '@/appsdk/sessions/session_services_interface';
import type { ISkillAppAPI } from '@/appsdk/skills/skill_app_interface';
import type { IToolAppAPI } from '@/appsdk/tools/tool_app_interface';
import type { IDiffUtilities } from '@/appsdk/utils/diff/diff_utils_interface';
import type { IIdentityUtilities } from '@/appsdk/utils/identity/identity_utils_interface';
import type { IJSONUtilities } from '@/appsdk/utils/json/json_utils_interface';
import type { IMarkdownUtilities } from '@/appsdk/utils/markdown/markdown_utils_interface';
import type { IWorkspaceAppAPI } from '@/appsdk/workspaces/workspace_app_interface';

/**
 * Client binding identity.
 *
 * These values identify local ownership and diagnostics.
 * They do not create backend authorization or app-data isolation.
 */
export interface AppRuntimeContext {
	readonly applicationID: string;
	readonly runtimeID: string;
}

/**
 * Concrete utility composition.
 * The utils directory itself contains no umbrella implementation.
 */
export interface AppUtilities {
	readonly identity: IIdentityUtilities;
	readonly json: IJSONUtilities;
	readonly markdown?: IMarkdownUtilities;
	readonly diff?: IDiffUtilities;
}

/** Application-facing services supplied by the provider and shell composition. */
export interface AppRuntimeServices {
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

	readonly sessions: AppSessionServices;
	readonly host: IHostAppAPI;
	readonly utilities: AppUtilities;
}

/**
 * One initialized application runtime.
 *
 * Apps receive this object or a narrower app-owned dependency interface.
 * No new mutable global service exports are required.
 */
export interface IAppRuntime {
	readonly context: AppRuntimeContext;
	readonly services: AppRuntimeServices;
}
