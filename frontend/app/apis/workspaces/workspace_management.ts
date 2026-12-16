import { mapWithConcurrency } from '@/lib/async_utils';
import { createSharedAsyncCatalog } from '@/lib/shared_async_catalog';

import type { ModelManagementAPI, ModelManagementItem } from '@/apis/models/model_management';

import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/artifact';
import type { IToolTargetResolver } from '@/appsdk/tools/old_tool_app_interface';
import type { ResolvedToolView } from '@/appsdk/tools/tool';
import type {
	IWorkspaceManagementAPI,
	IWorkspaceRuntimeAPI,
	IWorkspaceStoreAPI,
} from '@/appsdk/workspaces/old_workspace_app_interface';
import type {
	WorkspaceArtifactView,
	WorkspaceDefaultPolicyView,
	WorkspaceDirectoryRef,
	WorkspaceDirectoryView,
	WorkspaceMCPServerLoadPlan,
	WorkspacePage,
	WorkspacePageRequest,
	WorkspacePromptPlan,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
	WorkspaceSkillLoadPlan,
	WorkspaceSourceExport,
} from '@/appsdk/workspaces/workspace';

const COMPOSER_WORKSPACE_PAGE_SIZE = 100;
const COMPOSER_WORKSPACE_READ_CONCURRENCY = 4;
const MAX_COMPOSER_WORKSPACE_PAGE_HOPS = 10_000;

export class WorkspaceManagementAPI implements IWorkspaceManagementAPI {
	public readonly store: IWorkspaceStoreAPI;
	public readonly runtime: IWorkspaceRuntimeAPI;
	private readonly tools: IToolTargetResolver;
	private readonly models: ModelManagementAPI;

	constructor(
		store: IWorkspaceStoreAPI,
		runtime: IWorkspaceRuntimeAPI,
		tools: IToolTargetResolver,
		models: ModelManagementAPI
	) {
		this.store = store;
		this.runtime = runtime;
		this.tools = tools;
		this.models = models;
	}

	private readonly composerWorkspaceDirectoriesCatalog = createSharedAsyncCatalog<WorkspaceDirectoryView[]>(() =>
		this.listComposerWorkspaceDirectoriesUncached()
	);

	/**
	 * Shared hydrated declaration catalog for Composer workspace selection.
	 * Runtime plans remain uncached and are resolved only after selection.
	 */
	listComposerWorkspaceDirectories(force = false): Promise<WorkspaceDirectoryView[]> {
		return this.composerWorkspaceDirectoriesCatalog.load(force);
	}

	invalidateComposerWorkspaceCatalog(): void {
		this.composerWorkspaceDirectoriesCatalog.invalidate();
	}

	private async listComposerWorkspaceDirectoriesUncached(): Promise<WorkspaceDirectoryView[]> {
		const summaries = [];
		const cursors = new Set<string>();
		let cursor: string | undefined;

		for (let hop = 0; hop < MAX_COMPOSER_WORKSPACE_PAGE_HOPS; hop += 1) {
			const page = await this.store.listWorkspaceDirectories({
				cursor,
				limit: COMPOSER_WORKSPACE_PAGE_SIZE,
			});
			summaries.push(...(page.items ?? []));

			if (!page.nextCursor) {
				const directories = await mapWithConcurrency(summaries, COMPOSER_WORKSPACE_READ_CONCURRENCY, summary =>
					this.store.getWorkspaceDirectory(summary.ref)
				);

				return directories.toSorted((left, right) =>
					left.root.displayName.localeCompare(right.root.displayName, undefined, {
						sensitivity: 'base',
					})
				);
			}
			if (cursors.has(page.nextCursor)) {
				throw new Error('Workspace directory pagination returned a repeated cursor.');
			}
			cursors.add(page.nextCursor);
			cursor = page.nextCursor;
		}

		throw new Error(`Workspace directory pagination exceeded ${MAX_COMPOSER_WORKSPACE_PAGE_HOPS} pages.`);
	}

	getWorkspaceDefaultPolicy(): Promise<WorkspaceDefaultPolicyView> {
		return this.store.getWorkspaceDefaultPolicy();
	}

	getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
		return this.store.getWorkspaceDirectory(directory);
	}

	listWorkspaceDirectories(request: WorkspacePageRequest): Promise<WorkspacePage> {
		return this.store.listWorkspaceDirectories(request);
	}

	listWorkspaceDirectoryArtifacts(directory: WorkspaceDirectoryRef): Promise<WorkspaceArtifactView[]> {
		return this.store.listWorkspaceDirectoryArtifacts(directory);
	}

	async refreshWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
		const refreshed = await this.store.refreshWorkspaceDirectory(directory);
		this.invalidateComposerWorkspaceCatalog();
		return refreshed;
	}

	async registerWorkspaceDirectory(path: string): Promise<WorkspaceDirectoryView> {
		const directory = await this.store.registerWorkspaceDirectory(path);
		this.invalidateComposerWorkspaceCatalog();
		return directory;
	}

	async removeWorkspaceDirectory(directory: WorkspaceDirectoryRef, expectedRevision: number): Promise<void> {
		await this.store.removeWorkspaceDirectory(directory, expectedRevision);
		this.invalidateComposerWorkspaceCatalog();
	}

	async setWorkspaceDirectoryArtifactEnabled(
		directory: WorkspaceDirectoryRef,
		artifact: ArtifactRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceArtifactView> {
		const updated = await this.store.setWorkspaceDirectoryArtifactEnabled(
			directory,
			artifact,
			expectedRevision,
			enabled
		);
		this.invalidateComposerWorkspaceCatalog();
		return updated;
	}

	async setWorkspaceDirectoryEnabled(
		directory: WorkspaceDirectoryRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceDirectoryView> {
		const updated = await this.store.setWorkspaceDirectoryEnabled(directory, expectedRevision, enabled);
		this.invalidateComposerWorkspaceCatalog();
		return updated;
	}

	composeWorkspacePrompt(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspacePromptPlan> {
		return this.runtime.composeWorkspacePrompt(workspace, artifacts);
	}

	loadWorkspaceMCPServers(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceMCPServerLoadPlan> {
		return this.runtime.loadWorkspaceMCPServers(workspace, artifacts);
	}

	loadWorkspaceSkills(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceSkillLoadPlan> {
		return this.runtime.loadWorkspaceSkills(workspace, artifacts);
	}

	resolveWorkspaceRuntimePlan(
		workspace: ArtifactRef,
		selection: WorkspaceRuntimeSelection
	): Promise<WorkspaceRuntimePlan> {
		return this.runtime.resolveWorkspaceRuntimePlan(workspace, selection);
	}

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView> {
		return this.tools.resolveToolTarget(target);
	}

	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem> {
		return this.models.resolveMappedModelTarget(target);
	}

	clearDefaultWorkspace(): Promise<void> {
		return this.store.clearDefaultWorkspace();
	}

	exportWorkspaceSource(directory: WorkspaceDirectoryRef, workspace: ArtifactRef): Promise<WorkspaceSourceExport> {
		return this.store.exportWorkspaceSource(directory, workspace);
	}

	getDefaultWorkspace(): Promise<ArtifactRef | null> {
		return this.store.getDefaultWorkspace();
	}

	setDefaultWorkspace(ref: ArtifactRef): Promise<void> {
		return this.store.setDefaultWorkspace(ref);
	}
}
