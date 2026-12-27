import type { RoleEnum } from '@/appsdk/models/spec/inference';

import type { MCPAppInstance } from '@/chats/mcpapps/mcp_app_types';

export const MCP_APP_UI_MESSAGE_EVENT = 'flexigpt:mcp-app-ui-message';

export interface MCPAppUIMessage {
	role: RoleEnum.User;
	text: string;
}

export interface MCPAppUIMessageEventDetail {
	instance: MCPAppInstance;
	message: MCPAppUIMessage;
	accept?: (application: Promise<boolean>) => void;
}

export function dispatchMCPAppUIMessage(instance: MCPAppInstance, message: MCPAppUIMessage): Promise<boolean> {
	let application: Promise<boolean> | undefined;
	window.dispatchEvent(
		new CustomEvent<MCPAppUIMessageEventDetail>(MCP_APP_UI_MESSAGE_EVENT, {
			detail: {
				instance,
				message,
				accept: (result: Promise<boolean>) => {
					application ??= result;
				},
			},
		})
	);
	return application ?? Promise.resolve(false);
}
