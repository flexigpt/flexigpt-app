import type { ArtifactRef, CapabilityTarget } from '@/appsdk/spec/artifacts/artifact';
import type { ResolvedToolView, ToolListItem, ToolView } from '@/appsdk/spec/tools/tool';
import type { UIToolCatalogEntry, UIToolSelection, UIToolStoreChoice } from '@/appsdk/spec/tools/ui_tool';

/**
 * Provides Tools that can be selected and used by an application.
 */
export interface IToolAppAPI {
	/**
	 * Loads selectable Tools for the application Composer.
	 */
	listComposerSelectableTools(force?: boolean): Promise<UIToolCatalogEntry[]>;

	/**
	 * Loads selectable Tools without using the Composer catalog cache.
	 */
	listSelectableTools(signal?: AbortSignal): Promise<UIToolCatalogEntry[]>;

	/**
	 * Maps an Artifact-backed Tool to its durable capability target.
	 */
	mapToolTarget(tool: ArtifactRef): Promise<CapabilityTarget>;

	/**
	 * Resolves a selected capability target to its Tool definition.
	 */
	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView>;

	/**
	 * Reads the Tool definition associated with a capability target.
	 */
	getToolTarget(target: CapabilityTarget): Promise<ToolView>;

	/**
	 * Restores persisted Tool selection metadata.
	 */
	hydrateToolSelection(selection: UIToolSelection): Promise<UIToolStoreChoice>;

	/**
	 * Restores multiple persisted Tool selections.
	 */
	hydrateToolSelections(selections: UIToolSelection[]): Promise<UIToolStoreChoice[]>;

	/**
	 * Projects a Tool view into a list item for compact application display.
	 */
	toolListItemFromView(tool: ToolView): ToolListItem;
}
