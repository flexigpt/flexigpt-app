import type { WorkspaceSourceFormat } from '@/appsdk/spec/workspaces/workspace';
import { WorkspaceSourceFormat as WorkspaceSourceFormatValue } from '@/appsdk/spec/workspaces/workspace';

export function workspaceSourceExtension(format: WorkspaceSourceFormat): string {
	return format === WorkspaceSourceFormatValue.WorkspaceSourceFormatJSON ? 'json' : 'yaml';
}
