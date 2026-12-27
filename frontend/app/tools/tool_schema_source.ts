import type { ToolJSONSchema, ToolView } from '@/appsdk/tools/spec/tool';

export type ToolSchemaKind = 'input' | 'output';

export function getToolSchema(tool: ToolView, kind: ToolSchemaKind): ToolJSONSchema | undefined {
	return kind === 'input' ? tool.inputSchema : tool.outputSchema;
}

export function toolSchemaFileName(tool: Pick<ToolView, 'name'>, kind: ToolSchemaKind): string {
	const stem =
		tool.name
			.trim()
			.toLowerCase()
			.replaceAll(/[^a-z0-9._-]+/g, '-')
			.replaceAll(/^-+|-+$/g, '')
			.slice(0, 96) || 'tool';

	return `${stem}.${kind}.schema.json`;
}
