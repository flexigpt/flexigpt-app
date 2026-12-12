import type { RoleEnum } from '@/spec/inference';
import type { UIMCPAppModelContextUpdate } from '@/spec/session/ui_mcp';

import type { MCPAppInstance } from '@/chats/mcpapps/mcp_app_types';

export const MCP_APP_UI_MESSAGE_EVENT = 'flexigpt:mcp-app-ui-message';
export const MCP_APP_MODEL_CONTEXT_UPDATE_EVENT = 'flexigpt:mcp-app-model-context-update';

export interface MCPAppUIMessage {
	role: RoleEnum.User;
	text: string;
}

export interface MCPAppUIMessageEventDetail {
	instance: MCPAppInstance;
	message: MCPAppUIMessage;
}

export interface MCPAppModelContextUpdateEventDetail {
	instance: MCPAppInstance;
	update: UIMCPAppModelContextUpdate;
}

export type MCPAppModelContextUpdatePayload = Omit<
	UIMCPAppModelContextUpdate,
	'instanceID' | 'resourceUri' | 'server' | 'updatedAt'
>;

export function dispatchMCPAppUIMessage(instance: MCPAppInstance, message: MCPAppUIMessage) {
	window.dispatchEvent(
		new CustomEvent<MCPAppUIMessageEventDetail>(MCP_APP_UI_MESSAGE_EVENT, {
			detail: {
				instance,
				message,
			},
		})
	);
}
