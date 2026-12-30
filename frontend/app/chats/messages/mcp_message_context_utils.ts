import { isJSONObject } from '@/appsdk/app/lib/jsonschema_utils';

import type { MCPContent } from '@/appsdk/mcps/spec/mcp';

import type { UIToolOutput } from '@/appsdk/tools/spec/ui_tool';

export function getMCPAppToolResultContent(output: UIToolOutput): MCPContent[] | undefined {
	if (Array.isArray(output.mcpApp?.content)) {
		return output.mcpApp.content;
	}

	return undefined;
}

export function getMCPAppToolResultStructuredContent(output: UIToolOutput): Record<string, unknown> | undefined {
	return isJSONObject(output.mcpApp?.structuredContent) ? output.mcpApp.structuredContent : undefined;
}
