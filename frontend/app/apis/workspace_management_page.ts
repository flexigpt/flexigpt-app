import { mapWithConcurrency } from '@/lib/async_utils';

import type { WorkspaceDirectoryListItem } from '@/appsdk/workspaces/workspace';
import type { IWorkspaceManagementAPI } from '@/appsdk/workspaces/workspace_management_interface';
import type {
	IWorkspaceManagementPageAPI,
	WorkspaceDirectoryManagementPageData,
	WorkspaceManagementPageData,
} from '@/appsdk/workspaces/workspace_management_page_interface';

const PAGE_LIMIT = 100;
const MAX_PAGE_HOPS = 10_000;

/**
 * Builds Workspace management page projections from the domain management
 * API.
 */
export class WorkspaceManagementPageProjection implements IWorkspaceManagementPageAPI {
	constructor(private readonly management: IWorkspaceManagementAPI) {}

	async loadManagementPage(): Promise<WorkspaceManagementPageData> {
		const [defaultPolicy, directories] = await Promise.all([
			this.management.getWorkspaceDefaultPolicy(),
			this.loadDirectories(),
		]);

		return {
			defaultPolicy,
			directories,
		};
	}

	async loadDirectoryManagementPage(
		directory: Parameters<IWorkspaceManagementPageAPI['loadDirectoryManagementPage']>[0]
	): Promise<WorkspaceDirectoryManagementPageData> {
		const [directoryView, artifacts] = await Promise.all([
			this.management.getWorkspaceDirectory(directory),
			this.management.listWorkspaceDirectoryArtifacts(directory),
		]);

		return {
			directory: directoryView,
			artifacts,
		};
	}

	private async loadDirectories() {
		const summaries: WorkspaceDirectoryListItem[] = [];
		const seenCursors = new Set<string>();
		let cursor: string | undefined;

		for (let hop = 0; hop < MAX_PAGE_HOPS; hop += 1) {
			const page = await this.management.listWorkspaceDirectories({
				cursor,
				limit: PAGE_LIMIT,
			});
			summaries.push(...page.items);

			if (!page.nextCursor) {
				const directories = await mapWithConcurrency(summaries, 4, summary =>
					this.management.getWorkspaceDirectory(summary.ref)
				);

				return directories.toSorted((left, right) =>
					left.root.displayName.localeCompare(right.root.displayName, undefined, {
						sensitivity: 'base',
					})
				);
			}

			if (seenCursors.has(page.nextCursor)) {
				throw new Error('Workspace directory pagination returned a repeated cursor.');
			}

			seenCursors.add(page.nextCursor);
			cursor = page.nextCursor;
		}

		throw new Error(`Workspace directory pagination exceeded ${MAX_PAGE_HOPS} pages.`);
	}
}
