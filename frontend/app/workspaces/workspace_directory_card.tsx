import { LuEye, LuTrash2 } from 'react-icons/lu';

import { StatusBadge } from '@/appsdk/app/components/patterns/status_badge';

import { SourceHealthStatusBadge } from '@/appsdk/artifacts/components/source_health_notice';

import type { WorkspaceDirectoryListItem } from '@/appsdk/workspaces/spec/workspace';

import { ManagementPluginCard } from '@/managementsdk/artifacts/components/plugin_card';

interface WorkspaceDirectoryCardProps {
	directory: WorkspaceDirectoryListItem;
	isLoading: boolean;
	error?: string;
	isDefaultWorkspace?: boolean;
	isDefaultWorkspaceUnavailable?: boolean;
	onManage: () => void;
	onRequestRemove: () => void;
}

export function WorkspaceDirectoryCard({
	directory,
	isLoading,
	error,
	isDefaultWorkspace = false,
	isDefaultWorkspaceUnavailable = false,
	onManage,
	onRequestRemove,
}: WorkspaceDirectoryCardProps) {
	return (
		<ManagementPluginCard
			title={directory.rootDisplayName}
			description="Repository Workspace"
			status={
				<>
					<StatusBadge tone={directory.enabled ? 'success' : 'warning'}>
						{directory.enabled ? 'Enabled' : 'Paused'}
					</StatusBadge>
					<StatusBadge>Repository</StatusBadge>
					<SourceHealthStatusBadge health={directory.directoryHealth} prefix="Directory" />
					<SourceHealthStatusBadge health={directory.policyHealth} prefix="Policy" />
					{isDefaultWorkspace ? <StatusBadge tone="info">Default Workspace</StatusBadge> : null}
					{isDefaultWorkspaceUnavailable ? (
						<StatusBadge tone="warning">Default Workspace unavailable</StatusBadge>
					) : null}
				</>
			}
			actions={
				<>
					<button type="button" className="btn btn-sm btn-primary rounded-xl" disabled={isLoading} onClick={onManage}>
						<LuEye size={15} />
						<span>{isLoading ? 'Opening...' : 'Manage'}</span>
					</button>
					<button
						type="button"
						className="btn btn-sm btn-ghost text-error rounded-xl"
						disabled={isLoading}
						onClick={onRequestRemove}
					>
						<LuTrash2 size={15} />
						<span>Remove</span>
					</button>
				</>
			}
		>
			<div className="text-base-content/60 mt-2 text-xs">
				Open Manage to see the exact instruction files, reference files, Skills, and MCP servers included from this
				repository.
			</div>

			{error ? <div className="alert alert-warning mt-3 rounded-2xl text-sm">{error}</div> : null}
		</ManagementPluginCard>
	);
}
