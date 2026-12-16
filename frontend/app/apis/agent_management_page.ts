import { throwIfAborted } from '@/lib/async_utils';
import { getErrorMessage } from '@/lib/error_utils';

import type { IAgentAppAPI } from '@/appsdk/agents/agent_app_interface';
import type { IAgentManagementAPI } from '@/appsdk/agents/agent_management_interface';
import type {
	AgentManagementPageData,
	AgentPluginData,
	IAgentManagementPageAPI,
} from '@/appsdk/agents/agent_management_page_interface';
import { artifactRefKey } from '@/appsdk/artifacts/artifact';
import { pluginListItemFromPluginView } from '@/appsdk/artifacts/plugin';

function comparePlugins(left: AgentPluginData, right: AgentPluginData): number {
	if (left.plugin.builtIn !== right.plugin.builtIn) {
		return left.plugin.builtIn ? -1 : 1;
	}

	return (left.plugin.displayName || left.plugin.name).localeCompare(
		right.plugin.displayName || right.plugin.name,
		undefined,
		{
			sensitivity: 'base',
		}
	);
}

/**
 * Builds Agent management page projections from the domain APIs.
 */
export class AgentManagementPageProjection implements IAgentManagementPageAPI {
	constructor(
		private readonly management: IAgentManagementAPI,
		private readonly app: IAgentAppAPI
	) {}

	async refreshAgentCatalog(): Promise<void> {
		await this.app.preloadAgentCatalog(true);
	}

	async loadManagementPageData(signal: AbortSignal): Promise<AgentManagementPageData> {
		const [plugins, importDestinations, defaultAgent, agentOptions] = await Promise.all([
			this.management.listAgentPluginsForManagement(),
			this.management.listAgentImportDestinations(),
			this.management.getDefaultAgent(),
			this.app.listAgentCatalogOptions(),
		]);
		throwIfAborted(signal);

		const pluginsByKey = new Map(plugins.map(plugin => [artifactRefKey(plugin.ref), plugin] as const));
		const missingDestinations = importDestinations.filter(
			destination => !pluginsByKey.has(artifactRefKey(destination.plugin))
		);

		if (missingDestinations.length > 0) {
			const hydrated = await Promise.all(
				missingDestinations.map(async destination => {
					const plugin = await this.management.getAgentPlugin(destination.plugin);
					return pluginListItemFromPluginView(plugin, false);
				})
			);
			throwIfAborted(signal);

			for (const plugin of hydrated) {
				pluginsByKey.set(artifactRefKey(plugin.ref), plugin);
			}
		}

		const destinationByPluginKey = new Map(
			importDestinations.map(destination => [artifactRefKey(destination.plugin), destination] as const)
		);

		return {
			plugins: [...pluginsByKey.values()]
				.map(plugin => ({
					plugin,
					agents: [],
					agentsLoaded: false,
					isLoadingAgents: false,
					importDestination: destinationByPluginKey.get(artifactRefKey(plugin.ref)),
				}))
				.toSorted(comparePlugins),
			importDestinations: [...importDestinations].toSorted((left, right) => {
				const root = (left.rootDisplayName || left.rootID).localeCompare(
					right.rootDisplayName || right.rootID,
					undefined,
					{
						sensitivity: 'base',
					}
				);

				return root !== 0
					? root
					: left.pluginDisplayName.localeCompare(right.pluginDisplayName, undefined, {
							sensitivity: 'base',
						});
			}),
			defaultAgent,
			agentOptions,
		};
	}

	async loadPluginAgents(
		plugin: AgentPluginData['plugin'],
		signal: AbortSignal
	): Promise<Pick<AgentPluginData, 'agents' | 'agentsLoaded' | 'agentLoadError'>> {
		try {
			const [membership, catalog] = await Promise.all([
				this.management.listAgentPluginMembers(plugin.ref),
				this.app.listAgentCatalogOptions(),
			]);
			throwIfAborted(signal);

			const selected = new Set<string>();

			for (const member of membership.members) {
				const direct = member.target?.artifact;
				if (member.entry.type === 'agent' && direct) {
					selected.add(artifactRefKey(direct));
				}

				for (const selectorMatch of member.selectorMatches ?? []) {
					const target = selectorMatch.target?.artifact;
					if (member.entry.type === 'agent' && target) {
						selected.add(artifactRefKey(target));
					}
				}
			}

			return {
				agents: catalog
					.filter(option => selected.has(artifactRefKey(option.ref)))
					.map(option => option.agent)
					.toSorted((left, right) =>
						(left.displayName || left.name).localeCompare(right.displayName || right.name, undefined, {
							sensitivity: 'base',
						})
					),
				agentsLoaded: true,
			};
		} catch (error) {
			throwIfAborted(signal);

			return {
				agents: [],
				agentsLoaded: false,
				agentLoadError: getErrorMessage(error, 'Agents could not be loaded for this Plugin.'),
			};
		}
	}
}
