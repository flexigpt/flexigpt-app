import type { MCPContent, MCPResourceContents } from '@/appsdk/mcps/spec/mcp';

function bytesToBase64(bytes: readonly number[]): string {
	let binary = '';
	for (let offset = 0; offset < bytes.length; offset += 0x8000) {
		binary += String.fromCharCode(...bytes.slice(offset, offset + 0x8000));
	}
	return btoa(binary);
}

/**
 * The App SDK uses byte arrays. MCP JSON-RPC uses base64 strings for binary
 * content. Preserve all other server-authored fields.
 */
export function mcpResourceContentsToProtocol(value: MCPResourceContents): Record<string, unknown> {
	const { blob, ...rest } = value;
	return {
		...rest,
		...(blob === undefined ? {} : { blob: bytesToBase64(blob) }),
	};
}

export function mcpContentToProtocol(value: MCPContent): Record<string, unknown> {
	const { data, resource, ...rest } = value;
	return {
		...rest,
		...(data === undefined ? {} : { data: bytesToBase64(data) }),
		...(resource === undefined ? {} : { resource: mcpResourceContentsToProtocol(resource) }),
	};
}
