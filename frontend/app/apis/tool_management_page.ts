import { throwIfAborted } from '@/lib/async_utils';
import { getErrorMessage } from '@/lib/error_utils';

import type { IToolAppAPI } from '@/appsdk/tools/tool_app_interface';
import type { IToolManagementAPI } from '@/appsdk/tools/tool_management_interface';
import type { IToolManagementPageAPI, ToolPluginData } from '@/appsdk/tools/tool_management_page_interface';

/**
 * Builds Tool management page projections from the domain APIs.
 */
export class ToolManagementPageProjection implements IToolManagementPageAPI {
	constructor(
		private readonly management: IToolManagementAPI,
		private readonly app: IToolAppAPI
	) {}

	async refreshToolCatalog(): Promise<void> {
		await this.app.listComposerSelectableTools(true);
	}

	async loadManagementPageData(signal: AbortSignal): Promise<ToolPluginData[]> {
		const plugins = await this.management.listToolPlugins();
		throwIfAborted(signal);

		return plugins
			.map(plugin => ({
				plugin,
				tools: [],
				toolsLoaded: false,
				isLoadingTools: false,
			}))
			.toSorted((left, right) =>
				(left.plugin.displayName || left.plugin.name).localeCompare(
					right.plugin.displayName || right.plugin.name,
					undefined,
					{
						sensitivity: 'base',
					}
				)
			);
	}

	async loadPluginTools(
		plugin: ToolPluginData['plugin'],
		signal: AbortSignal
	): Promise<Pick<ToolPluginData, 'tools' | 'toolsLoaded' | 'toolLoadError'>> {
		try {
			const tools = await this.management.listPluginTools(plugin.ref);
			throwIfAborted(signal);

			return {
				tools,
				toolsLoaded: true,
			};
		} catch (error) {
			throwIfAborted(signal);

			return {
				tools: [],
				toolsLoaded: false,
				toolLoadError: getErrorMessage(error, 'Tools could not be loaded for this Plugin.'),
			};
		}
	}
}
