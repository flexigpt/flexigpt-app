import { isJSONObject } from '@/lib/jsonschema_utils';

import type { MCPContent } from '@/appsdk/spec/mcps/mcp';
import type { UIToolOutput } from '@/appsdk/spec/tools/ui_tool';

export function getMCPAppToolResultContent(output: UIToolOutput): MCPContent[] | undefined {
	if (Array.isArray(output.mcpApp?.content)) {
		return output.mcpApp.content;
	}

	return undefined;
}

export function getMCPAppToolResultStructuredContent(output: UIToolOutput): Record<string, unknown> | undefined {
	return isJSONObject(output.mcpApp?.structuredContent) ? output.mcpApp.structuredContent : undefined;
}
