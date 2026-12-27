import type { WorkspaceSourceFormat } from '@/appsdk/workspaces/spec/workspace';
import { WorkspaceSourceFormat as WorkspaceSourceFormatValue } from '@/appsdk/workspaces/spec/workspace';

export function workspaceSourceExtension(format: WorkspaceSourceFormat): string {
	return format === WorkspaceSourceFormatValue.WorkspaceSourceFormatJSON ? 'json' : 'yaml';
}
