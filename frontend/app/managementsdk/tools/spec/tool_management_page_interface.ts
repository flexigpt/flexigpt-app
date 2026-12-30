import type { PluginListItem } from '@/appsdk/artifacts/spec/plugin';

import type { ToolListItem } from '@/appsdk/tools/spec/tool';

/**
 * Tool data shown under one management Plugin row.
 */
export interface ToolPluginData {
	plugin: PluginListItem;
	tools: ToolListItem[];
	toolsLoaded: boolean;
	isLoadingTools: boolean;
	toolLoadError?: string;
}

/**
 * Provides page data and lazy Tool loading for Tool management pages.
 */
export interface IToolManagementPageAPI {
	/**
	 * Refreshes selectable Tool catalog data used by management controls.
	 */
	refreshToolCatalog(): Promise<void>;

	/**
	 * Loads initial Tool Plugin rows for a management page.
	 */
	loadManagementPageData(signal: AbortSignal): Promise<ToolPluginData[]>;

	/**
	 * Loads Tools for one expanded Plugin row.
	 */
	loadPluginTools(
		plugin: PluginListItem,
		signal: AbortSignal
	): Promise<Pick<ToolPluginData, 'tools' | 'toolsLoaded' | 'toolLoadError'>>;
}
