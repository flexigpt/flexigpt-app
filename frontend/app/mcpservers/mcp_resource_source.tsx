import type { MCPReadResourceResponseBody, MCPResourceRef, MCPRuntimeServerID } from '@/appsdk/mcps/spec/mcp';
import { mcpAppAPI } from '@/appsdk/app/spec/appapi';

import { ManagementArtifactSource } from '@/managementsdk/app/components/managementui/management_artifact_source';

export type MCPResourceSourceFormat = 'json' | 'yaml';

function decodeMCPBlob(value: number[] | undefined): string | undefined {
	if (!value) {
		return undefined;
	}
	try {
		return new TextDecoder().decode(Uint8Array.from(value));
	} catch {
		return undefined;
	}
}

function sourceFileName(resource: MCPResourceRef, format: MCPResourceSourceFormat): string {
	const candidate = resource.name || resource.displayName || resource.uri;
	const stem =
		candidate
			.trim()
			.toLowerCase()
			.replaceAll(/[^a-z0-9._-]+/g, '-')
			.replaceAll(/^-+|-+$/g, '')
			.slice(0, 96) || 'resource';

	return `${stem}.${format === 'yaml' ? 'yaml' : 'json'}`;
}

function getMCPResourceSourceFormat(mimeType: string | undefined): MCPResourceSourceFormat | undefined {
	const normalized = mimeType?.split(';', 1)[0]?.trim().toLowerCase();

	if (!normalized) {
		return undefined;
	}

	if (normalized === 'application/json' || normalized === 'text/json' || normalized.endsWith('+json')) {
		return 'json';
	}

	if (
		normalized === 'application/yaml' ||
		normalized === 'application/x-yaml' ||
		normalized === 'text/yaml' ||
		normalized === 'text/x-yaml' ||
		normalized.endsWith('+yaml')
	) {
		return 'yaml';
	}

	return undefined;
}

function extractMCPResourceText(response: MCPReadResourceResponseBody): string {
	const textParts: string[] = [];

	for (const content of response.contents ?? []) {
		if (typeof content.text === 'string') {
			textParts.push(content.text);
			continue;
		}

		const resource = content.resource;
		if (typeof resource?.text === 'string') {
			textParts.push(resource.text);
			continue;
		}

		const decoded = decodeMCPBlob(resource?.blob);
		if (decoded !== undefined) {
			textParts.push(decoded);
		}
	}

	if (textParts.length === 0) {
		throw new Error('This MCP resource did not return text content.');
	}

	return textParts.join('\n\n');
}

interface MCPResourceSourceProps {
	server?: MCPRuntimeServerID;
	resource: MCPResourceRef;
}

export function MCPResourceSource({ server, resource }: MCPResourceSourceProps) {
	const format = getMCPResourceSourceFormat(resource.mimeType);

	if (!server || !format) {
		return null;
	}

	return (
		<ManagementArtifactSource
			label={`resource ${format.toUpperCase()}`}
			load={async () => {
				const response = await mcpAppAPI.readMCPResource(server, resource.uri);

				return {
					data: response,
					text: extractMCPResourceText(response),
					fileName: sourceFileName(resource, format),
					extension: format === 'yaml' ? 'yaml' : 'json',
				};
			}}
			note="This is the resource source returned by the MCP server."
		/>
	);
}
