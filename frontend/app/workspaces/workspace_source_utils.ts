import type { WorkspaceSourceFormat } from '@/appsdk/workspaces/workspace';
import { WorkspaceSourceFormat as WorkspaceSourceFormatValue } from '@/appsdk/workspaces/workspace';

export function workspaceSourceExtension(format: WorkspaceSourceFormat): string {
	return format === WorkspaceSourceFormatValue.WorkspaceSourceFormatJSON ? 'json' : 'yaml';
}
