import { mapWithConcurrency } from '@/appsdk/app/lib/async_utils';

import type { ArtifactRef, CapabilityTarget } from '@/appsdk/artifacts/spec/artifact';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { ResolvedToolView } from '@/appsdk/tools/spec/tool';
import type { IToolAppAPI } from '@/appsdk/tools/spec/tool_app_interface';

import type {
	WorkspaceArtifactView,
	WorkspaceDefaultPolicyView,
	WorkspaceDirectoryRef,
	WorkspaceDirectoryRelocationRequest,
	WorkspaceDirectoryRestoreRequest,
	WorkspaceDirectoryView,
	WorkspaceMCPServerLoadPlan,
	WorkspacePage,
	WorkspacePageRequest,
	WorkspacePromptPlan,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
	WorkspaceSkillLoadPlan,
	WorkspaceSourceExport,
} from '@/appsdk/workspaces/spec/workspace';
import type { IWorkspaceAppAPI } from '@/appsdk/workspaces/spec/workspace_app_interface';
import type { AppWorkspaceRefreshRequest, AppWorkspaceRefreshResult } from '@/appsdk/workspaces/spec/workspace_refresh';
import type { IWorkspaceContentRefreshAppAPI } from '@/appsdk/workspaces/spec/workspace_refresh_app_interface';
import { publishWorkspaceCatalogChange } from '@/appsdk/workspaces/lib/workspace_catalog_events';

import type { IModelManagementAPI, ModelManagementItem } from '@/managementsdk/models/spec/model_management_interface';

import type { IWorkspaceManagementAPI } from '@/managementsdk/workspaces/spec/workspace_management_interface';
import type {
	IWorkspaceManagementPageAPI,
	WorkspaceDirectoryManagementPageData,
	WorkspaceManagementPageData,
} from '@/managementsdk/workspaces/spec/workspace_management_page_interface';

import { createSharedAsyncCatalog } from '@/apis/apiutils/shared_async_catalog';
import * as workspaceRuntime from '@/apis/workspaces/workspace_runtime';
import * as workspaceStore from '@/apis/workspaces/workspace_store';

const COMPOSER_WORKSPACE_PAGE_SIZE = 100;
const COMPOSER_WORKSPACE_READ_CONCURRENCY = 4;
const MAX_COMPOSER_WORKSPACE_PAGE_HOPS = 10_000;

export class WorkspaceManagementAPI implements IWorkspaceAppAPI, IWorkspaceManagementAPI, IWorkspaceManagementPageAPI {
	private readonly tools: IToolAppAPI;
	private readonly models: IModelManagementAPI | undefined;

	constructor(tools: IToolAppAPI, models: IModelManagementAPI | undefined) {
		this.tools = tools;
		this.models = models;
	}

	readonly contentRefresh: IWorkspaceContentRefreshAppAPI = {
		refresh: request => this.refreshWorkspaceContent(request),
	};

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

	private notifyWorkspaceCatalogChanged(rootID: string, resetSelections = false): void {
		this.invalidateComposerWorkspaceCatalog();
		publishWorkspaceCatalogChange({ rootID, resetSelections });
	}

	private async listComposerWorkspaceDirectoriesUncached(): Promise<WorkspaceDirectoryView[]> {
		const summaries = [];
		const cursors = new Set<string>();
		let cursor: string | undefined;

		for (let hop = 0; hop < MAX_COMPOSER_WORKSPACE_PAGE_HOPS; hop += 1) {
			const page = await workspaceStore.listWorkspaceDirectories({
				cursor,
				limit: COMPOSER_WORKSPACE_PAGE_SIZE,
			});
			summaries.push(...(page.items ?? []));

			if (!page.nextCursor) {
				const directories = await mapWithConcurrency(summaries, COMPOSER_WORKSPACE_READ_CONCURRENCY, summary =>
					workspaceStore.getWorkspaceDirectory(summary.ref)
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
		return workspaceStore.getWorkspaceDefaultPolicy();
	}

	getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
		return workspaceStore.getWorkspaceDirectory(directory);
	}

	listWorkspaceDirectories(request: WorkspacePageRequest): Promise<WorkspacePage> {
		return workspaceStore.listWorkspaceDirectories(request);
	}

	listWorkspaceDirectoryArtifacts(directory: WorkspaceDirectoryRef): Promise<WorkspaceArtifactView[]> {
		return workspaceStore.listWorkspaceDirectoryArtifacts(directory);
	}

	async refreshWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView> {
		const refreshed = await workspaceStore.refreshWorkspaceDirectory(directory);
		this.notifyWorkspaceCatalogChanged(directory.rootID);
		return refreshed;
	}

	async registerWorkspaceDirectory(path: string): Promise<WorkspaceDirectoryView> {
		const directory = await workspaceStore.registerWorkspaceDirectory(path);
		this.notifyWorkspaceCatalogChanged(directory.ref.rootID);
		return directory;
	}

	async relocateWorkspaceDirectory(request: WorkspaceDirectoryRelocationRequest): Promise<WorkspaceDirectoryView> {
		const directory = await workspaceStore.relocateWorkspaceDirectory(request);
		this.notifyWorkspaceCatalogChanged(directory.ref.rootID);
		return directory;
	}

	async restoreWorkspaceDirectory(request: WorkspaceDirectoryRestoreRequest): Promise<WorkspaceDirectoryView> {
		const directory = await workspaceStore.restoreWorkspaceDirectory(request);
		this.notifyWorkspaceCatalogChanged(directory.ref.rootID, true);
		return directory;
	}

	async removeWorkspaceDirectory(directory: WorkspaceDirectoryRef, expectedRevision: number): Promise<void> {
		await workspaceStore.removeWorkspaceDirectory(directory, expectedRevision);
		this.notifyWorkspaceCatalogChanged(directory.rootID, true);
	}

	async setWorkspaceDirectoryArtifactEnabled(
		directory: WorkspaceDirectoryRef,
		artifact: ArtifactRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceArtifactView> {
		const updated = await workspaceStore.setWorkspaceDirectoryArtifactEnabled(
			directory,
			artifact,
			expectedRevision,
			enabled
		);
		this.notifyWorkspaceCatalogChanged(directory.rootID);
		return updated;
	}

	async setWorkspaceDirectoryEnabled(
		directory: WorkspaceDirectoryRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceDirectoryView> {
		const updated = await workspaceStore.setWorkspaceDirectoryEnabled(directory, expectedRevision, enabled);
		this.notifyWorkspaceCatalogChanged(directory.rootID);
		return updated;
	}

	composeWorkspacePrompt(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspacePromptPlan> {
		return workspaceRuntime.composeWorkspacePrompt(workspace, artifacts);
	}

	loadWorkspaceMCPServers(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceMCPServerLoadPlan> {
		return workspaceRuntime.loadWorkspaceMCPServers(workspace, artifacts);
	}

	loadWorkspaceSkills(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceSkillLoadPlan> {
		return workspaceRuntime.loadWorkspaceSkills(workspace, artifacts);
	}

	resolveWorkspaceRuntimePlan(
		workspace: ArtifactRef,
		selection: WorkspaceRuntimeSelection
	): Promise<WorkspaceRuntimePlan> {
		return workspaceRuntime.resolveWorkspaceRuntimePlan(workspace, selection);
	}

	private async refreshWorkspaceContent(request: AppWorkspaceRefreshRequest): Promise<AppWorkspaceRefreshResult> {
		const directories = await this.listComposerWorkspaceDirectories(true);
		const key = artifactRefKey(request.workspace);
		const directoryView = directories.find(directory =>
			directory.workspaces.some(
				workspaceEntry =>
					artifactRefKey({
						rootID: workspaceEntry.workspace.artifact.rootID,
						artifactID: workspaceEntry.workspace.artifact.id,
					}) === key
			)
		);
		if (!directoryView) {
			throw new Error('Workspace is not registered in an application-visible Workspace directory.');
		}

		const directory = await workspaceStore.refreshWorkspaceDirectory(directoryView.ref);
		this.invalidateComposerWorkspaceCatalog();
		const plan = await this.resolveWorkspaceRuntimePlan(request.workspace, request.selection);

		return { directory, plan };
	}

	async loadManagementPage(): Promise<WorkspaceManagementPageData> {
		const [defaultPolicy, directories] = await Promise.all([
			this.getWorkspaceDefaultPolicy(),
			this.listComposerWorkspaceDirectories(),
		]);

		return { defaultPolicy, directories };
	}

	async loadDirectoryManagementPage(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryManagementPageData> {
		const [view, artifacts] = await Promise.all([
			this.getWorkspaceDirectory(directory),
			this.listWorkspaceDirectoryArtifacts(directory),
		]);

		return { directory: view, artifacts };
	}

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView> {
		return this.tools.resolveToolTarget(target);
	}

	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem> {
		if (!this.models) {
			return Promise.reject(new Error('Model management is not available in this app-only Workspace schema.'));
		}
		return this.models.resolveMappedModelTarget(target);
	}

	clearDefaultWorkspace(): Promise<void> {
		return workspaceStore.clearDefaultWorkspace();
	}

	readWorkspaceSource(directory: WorkspaceDirectoryRef, workspace: ArtifactRef): Promise<WorkspaceSourceExport> {
		return workspaceStore.exportWorkspaceSource(directory, workspace);
	}

	exportWorkspaceSource(directory: WorkspaceDirectoryRef, workspace: ArtifactRef): Promise<WorkspaceSourceExport> {
		return this.readWorkspaceSource(directory, workspace);
	}

	getDefaultWorkspace(): Promise<ArtifactRef | null> {
		return workspaceStore.getDefaultWorkspace();
	}

	setDefaultWorkspace(ref: ArtifactRef): Promise<void> {
		return workspaceStore.setDefaultWorkspace(ref);
	}
}
