import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { hostAppAPI, mcpAppAPI } from '@/appsdk/app/spec/appapi';
import { areComparableValuesEqual } from '@/appsdk/app/lib/compare_utils';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';
import { collectAllPages } from '@/appsdk/app/lib/pagination_util';

import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type {
	MCPAuthHealth,
	MCPPromptRef,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimePromptSelection,
	MCPRuntimeResourceTemplateSelection,
	MCPRuntimeServerID,
	MCPToolCapability,
} from '@/appsdk/mcps/spec/mcp';
import type {
	UIMCPConversationContext,
	UIMCPRuntimeServerView,
	UIMCPRuntimeToolSelection,
} from '@/appsdk/mcps/spec/ui_mcp';
import {
	MCPAuthHealthState,
	MCPAuthState,
	MCPHTTPAuthMode,
	MCPServerStatus,
	MCPServerType,
	MCPTransportType,
} from '@/appsdk/mcps/spec/mcp';
import { getAuthMode, isMCPToolVisibleToModel, isServerOperational } from '@/appsdk/mcps/lib/mcp_server_utils';
import type {
	MCPComposerServerOption,
	MCPComposerServerSelection,
	UseComposerMCPResult,
} from '@/appsdk/mcps/components/mcpcomposer/mcp_composer_types';
import {
	countMissingRequiredMCPArguments,
	mcpContextToSelectionMap,
	mcpPromptKey,
	mcpResourceKey,
	mcpResourceTemplateKey,
	mcpSelectionToContext,
	mcpServerKey,
	mcpToolKey,
} from '@/appsdk/mcps/components/mcpcomposer/mcp_composer_types';

import type { SessionArtifactSelection } from '@/appsdk/sessions/spec/base_core';
import { MCPToolExposure } from '@/appsdk/sessions/spec/base_mcp';

type MCPDiscoveryLoadResult = Pick<MCPComposerServerOption, 'tools' | 'resources' | 'resourceTemplates' | 'prompts'>;

const MCP_CONNECTION_POLL_MS = 500;
const MCP_CONNECTION_TIMEOUT_MS = 11 * 60 * 1000;
const MCP_DISCOVERY_PAGE_SIZE = 100;
const MCP_DISCOVERY_MAX_PAGES = 10_000;

interface NormalizedMCPDiscoveryList<T> {
	items: T[];
	error?: string;
}

// Configuration health is established by a verified detail read. Runtime
// observations replace only its live authorization fields.
function getMCPRuntimeAuthHealth(
	base: MCPAuthHealth | undefined,
	view: UIMCPRuntimeServerView
): MCPAuthHealth | undefined {
	if (!base) {
		return undefined;
	}
	const status = view.authorization;
	const states: Record<MCPAuthState, MCPAuthHealthState> = {
		[MCPAuthState.NotRequired]: MCPAuthHealthState.NotRequired,
		[MCPAuthState.Required]: MCPAuthHealthState.AuthorizationNeeded,
		[MCPAuthState.Authorized]: MCPAuthHealthState.Authorized,
		[MCPAuthState.Expired]: MCPAuthHealthState.Expired,
		[MCPAuthState.InsufficientScope]: MCPAuthHealthState.InsufficientScope,
		[MCPAuthState.Error]: MCPAuthHealthState.Error,
	};
	let state = status
		? states[status.state]
		: base.state === MCPAuthHealthState.AuthorizationPending
			? MCPAuthHealthState.AuthorizationNeeded
			: base.state;
	const expiresAt = status ? status.expiresAt : base.expiresAt;
	if (state === MCPAuthHealthState.Authorized && expiresAt && Date.parse(expiresAt) <= Date.now()) {
		state = MCPAuthHealthState.Expired;
	}
	const pending = view.pendingAuthorization;
	return {
		...base,
		...(status
			? {
					authMode: status.authMode,
					resource: status.resource,
					scopes: status.scopes,
					lastError: status.lastError,
				}
			: {}),
		expiresAt,
		state: pending ? MCPAuthHealthState.AuthorizationPending : state,
		authorizationPending: Boolean(pending),
		authorizationURL: pending?.authorizationURL,
		authorizationExpiresAt: pending?.expiresAt,
	};
}

function normalizeMCPDiscoveryList<T>(result: PromiseSettledResult<T[]>, label: string): NormalizedMCPDiscoveryList<T> {
	if (result.status === 'rejected') {
		return {
			items: [],
			error: getErrorMessage(result.reason, `Failed to load MCP ${label}.`),
		};
	}

	const value: unknown = result.value;

	if (value === null || value === undefined) {
		return { items: [] };
	}

	if (!Array.isArray(value)) {
		return {
			items: [],
			error: `MCP ${label} discovery returned an invalid response.`,
		};
	}

	return { items: value as T[] };
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise(resolve => {
		if (signal.aborted) {
			resolve();
			return;
		}
		const finish = () => {
			window.clearTimeout(timer);
			signal.removeEventListener('abort', finish);
			resolve();
		};
		const timer = window.setTimeout(finish, ms);
		signal.addEventListener('abort', finish, { once: true });
	});
}

export function optionKey(option: MCPComposerServerOption): string {
	return mcpServerKey(option.runtimeServerID);
}

function hasOptionPatchChanges(option: MCPComposerServerOption, patch: Partial<MCPComposerServerOption>): boolean {
	for (const [key, value] of Object.entries(patch) as Array<[keyof MCPComposerServerOption, unknown]>) {
		if (!areComparableValuesEqual(option[key] ?? null, value ?? null)) {
			return true;
		}
	}

	return false;
}

function optionFromServer(
	plugin: MCPComposerServerOption['plugin'],
	server: MCPComposerServerOption['server'],
	runtime: MCPComposerServerOption['runtime'],
	authHealth: MCPComposerServerOption['authHealth']
): MCPComposerServerOption | undefined {
	const runtimeServerID = server.runtimeServerID;
	if (!runtimeServerID) {
		return undefined;
	}

	return {
		plugin,
		server,
		runtimeServerID,
		transport:
			server.document?.mcpServer.type === MCPServerType.Stdio
				? MCPTransportType.Stdio
				: MCPTransportType.StreamableHTTP,
		runtime,
		authHealth,
		tools: [],
		resources: [],
		resourceTemplates: [],
		prompts: [],
		discoveryLoaded: false,
		discoveryLoading: false,
	};
}

function toolToSelection(tool: MCPToolCapability): UIMCPRuntimeToolSelection {
	return {
		server: tool.server,
		toolName: tool.toolName,
		providerToolName: tool.providerToolName,
		choiceID: tool.choiceID,
		digest: tool.digest,
		approvalRule: tool.approvalRule,
		executionMode: tool.executionMode,
		appResourceUri: tool.app?.resourceUri,
		visibility: tool.app?.visibility,
	};
}

function upsertByKey<T>(items: T[], keyFn: (item: T) => string, item: T): T[] {
	const key = keyFn(item);
	return items.some(existing => keyFn(existing) === key) ? items : [...items, item];
}

function removeByKey<T>(items: T[], keyFn: (item: T) => string, item: T): T[] {
	const key = keyFn(item);
	return items.filter(existing => keyFn(existing) !== key);
}

function withArgumentValue<T extends { argumentValues?: Record<string, string> }>(
	item: T,
	argumentName: string,
	value: string
): T {
	let nextValues = {
		...item.argumentValues,
		[argumentName]: value,
	};

	if (!value.trim()) {
		nextValues = omitManyKeys(nextValues, [argumentName]);
	}

	return {
		...item,
		argumentValues: Object.keys(nextValues).length > 0 ? nextValues : undefined,
	};
}

function modelSelectableTools(tools: MCPToolCapability[]): MCPToolCapability[] {
	return tools.filter(tool => {
		return tool.enabled && isMCPToolVisibleToModel(tool);
	});
}

function artifactSelectionForOption(option: MCPComposerServerOption): SessionArtifactSelection {
	return {
		rootID: option.server.ref.rootID,
		artifactID: option.server.ref.artifactID,
		expectedRevision: option.server.artifact.revision,
		...(option.server.artifact.resolvedDefinition ? { expectedDigest: option.server.artifact.resolvedDefinition } : {}),
	};
}

function readiness(option?: MCPComposerServerOption): string | undefined {
	if (!option || !option.plugin.enabled || !option.server.enabled || !isServerOperational(option.server)) {
		return 'A selected MCP server is unavailable.';
	}
	const health = option.authHealth;
	if (health?.authorizationPending) {
		return 'Finish MCP authorization.';
	}
	if (
		(health || getAuthMode(option.server) !== MCPHTTPAuthMode.None) &&
		health?.state !== MCPAuthHealthState.NotRequired &&
		health?.state !== MCPAuthHealthState.Authorized
	) {
		return 'Check authorization for the selected MCP server.';
	}
	if (option.runtime?.status === MCPServerStatus.Connecting) {
		return 'Connecting to MCP…';
	}
	if (option.runtime?.status !== MCPServerStatus.Ready) {
		return 'Connect the selected MCP server.';
	}
	if (option.discoveryError) {
		return 'MCP choices could not be loaded.';
	}
	if (!option.discoveryLoaded || option.discoveryLoading) {
		return 'Loading MCP choices…';
	}
	return undefined;
}

function selectedIssue(selection: MCPComposerServerSelection, option?: MCPComposerServerOption) {
	const issue = readiness(option);
	if (!option || issue) {
		return issue;
	}
	if (
		selection.toolExposure === MCPToolExposure.Selected &&
		selection.selectedTools.some(
			selected =>
				!option.tools.some(
					tool =>
						tool.toolName === selected.toolName &&
						tool.enabled &&
						!tool.stale &&
						isMCPToolVisibleToModel(tool) &&
						(!selected.digest || selected.digest === tool.digest)
				)
		)
	) {
		return 'Review the selected MCP Tools.';
	}
	if (
		selection.selectedResources.some(
			r => !option.resources.some(x => x.uri === r.uri && (!r.digest || x.digest === r.digest))
		) ||
		selection.selectedResourceTemplates.some(
			r => !option.resourceTemplates.some(x => x.uriTemplate === r.uriTemplate && (!r.digest || x.digest === r.digest))
		) ||
		selection.selectedPrompts.some(
			p => !option.prompts.some(x => x.promptName === p.promptName && (!p.digest || x.digest === p.digest))
		)
	) {
		return 'Review the selected MCP resources and prompts.';
	}
	return undefined;
}

export interface UseComposerMCPOptions {
	onError?: (event: string, cause: unknown) => void;
}

export function useComposerMCP(
	catalogRequested: boolean,
	workspaceServers?: ReadonlyArray<{ artifact: SessionArtifactSelection }>,
	{ onError }: UseComposerMCPOptions = {}
): UseComposerMCPResult {
	const workspaceKeys = useMemo(
		() => new Set((workspaceServers ?? []).map(s => artifactRefKey(s.artifact))),
		[workspaceServers]
	);
	const [options, setOptions] = useState<MCPComposerServerOption[]>([]);
	const [selectedByServerKey, setSelectedByServerKey] = useState<Record<string, MCPComposerServerSelection>>({});
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | undefined>();

	const mountedRef = useRef(true);
	const optionsRef = useRef<MCPComposerServerOption[]>([]);
	const selectedByServerKeyRef = useRef<Record<string, MCPComposerServerSelection>>({});
	const discoveryPromisesRef = useRef(new Map<string, Promise<MCPDiscoveryLoadResult | undefined>>());
	const connectionPromisesRef = useRef(new Map<string, Promise<void>>());
	const connectionControllersRef = useRef(new Map<string, AbortController>());
	const observedGenerationsRef = useRef(new Map<string, number>());
	const discoveryVersionsRef = useRef(new Map<string, number>());
	const statusRequestsRef = useRef(new Map<string, number>());
	const lifetimeRef = useRef(0);
	const catalogLoadedRef = useRef(false);
	const catalogPromiseRef = useRef<Promise<void> | undefined>(undefined);
	const selectionRevisionRef = useRef(0);
	const getSelectionRevision = useCallback(() => selectionRevisionRef.current, []);

	useEffect(() => {
		mountedRef.current = true;
		const connectionControllers = connectionControllersRef.current;
		const discoveryPromises = discoveryPromisesRef.current;
		const connectionPromises = connectionPromisesRef.current;

		return () => {
			mountedRef.current = false;
			lifetimeRef.current += 1;
			catalogPromiseRef.current = undefined;
			for (const controller of connectionControllers.values()) {
				controller.abort();
			}
			connectionControllers.clear();
			discoveryPromises.clear();
			connectionPromises.clear();
		};
	}, []);

	const commitSelectedByServerKey = useCallback(
		(
			updater: (previous: Record<string, MCPComposerServerSelection>) => Record<string, MCPComposerServerSelection>,
			recordsIntent = true
		) => {
			const next = updater(selectedByServerKeyRef.current);
			if (recordsIntent && next !== selectedByServerKeyRef.current) {
				selectionRevisionRef.current += 1;
			}
			selectedByServerKeyRef.current = next;
			setSelectedByServerKey(next);
		},
		[]
	);

	const patchOption = useCallback((server: MCPRuntimeServerID, patch: Partial<MCPComposerServerOption>) => {
		const key = mcpServerKey(server);
		if (!mountedRef.current) {
			return;
		}
		let changed = false;
		const next = optionsRef.current.map(option => {
			if (optionKey(option) !== key || !hasOptionPatchChanges(option, patch)) {
				return option;
			}
			changed = true;
			return { ...option, ...patch };
		});
		if (changed) {
			optionsRef.current = next;
			setOptions(next);
		}
	}, []);

	const loadDeclarationCatalog = useCallback((force = false): Promise<void> => {
		if (catalogPromiseRef.current) {
			return catalogPromiseRef.current;
		}
		if (!force && catalogLoadedRef.current) {
			return Promise.resolve();
		}
		const lifetime = lifetimeRef.current;
		const promise = (async () => {
			setLoading(true);
			setError(undefined);
			try {
				const declarations = await mcpAppAPI.listComposerMCPDeclarations(force);
				if (!mountedRef.current || lifetime !== lifetimeRef.current) {
					return;
				}
				const unique = new Map<string, MCPComposerServerOption>();
				for (const { plugin, servers } of declarations) {
					for (const server of servers) {
						const option = optionFromServer(plugin, server, server.runtime, server.authHealth);
						if (!option) {
							continue;
						}
						const existing = unique.get(optionKey(option));
						if (!existing || (!existing.plugin.enabled && option.plugin.enabled)) {
							unique.set(optionKey(option), option);
						}
					}
				}
				for (const key of discoveryVersionsRef.current.keys()) {
					discoveryVersionsRef.current.set(key, (discoveryVersionsRef.current.get(key) ?? 0) + 1);
				}
				discoveryPromisesRef.current.clear();
				optionsRef.current = [...unique.values()];
				catalogLoadedRef.current = true;
				setOptions(optionsRef.current);
			} catch (cause) {
				if (mountedRef.current && lifetime === lifetimeRef.current) {
					setError(getErrorMessage(cause, 'Failed to load MCP servers.'));
				}
			} finally {
				if (mountedRef.current && lifetime === lifetimeRef.current) {
					setLoading(false);
				}
			}
		})().finally(() => {
			if (catalogPromiseRef.current === promise) {
				catalogPromiseRef.current = undefined;
			}
		});
		catalogPromiseRef.current = promise;
		return promise;
	}, []);

	const refreshAll = useCallback(() => loadDeclarationCatalog(true), [loadDeclarationCatalog]);
	const hasSelections = Object.keys(selectedByServerKey).length > 0 || workspaceKeys.size > 0;

	useEffect(() => {
		if (catalogRequested || hasSelections) {
			void loadDeclarationCatalog();
		}
	}, [catalogRequested, hasSelections, loadDeclarationCatalog]);

	const loadDiscoveryForServer = useCallback(
		async (server: MCPRuntimeServerID, force = false): Promise<MCPDiscoveryLoadResult | undefined> => {
			const key = mcpServerKey(server);
			const current = optionsRef.current.find(option => optionKey(option) === key);

			if (!current || current.runtime?.status !== MCPServerStatus.Ready) {
				return undefined;
			}

			if (!force && current.discoveryLoaded) {
				return {
					tools: current.tools,
					resources: current.resources,
					resourceTemplates: current.resourceTemplates,
					prompts: current.prompts,
				};
			}

			const existing = discoveryPromisesRef.current.get(key);
			if (existing) {
				return existing;
			}

			if (!force && (current.discoveryLoading || current.discoveryError)) {
				return undefined;
			}

			patchOption(server, {
				discoveryLoading: true,
				discoveryError: undefined,
			});

			const lifetime = lifetimeRef.current;
			const version = discoveryVersionsRef.current.get(key) ?? 0;
			discoveryVersionsRef.current.set(key, version);
			const generation = current.runtime.generation;
			const digest = current.runtime.snapshotDigest;
			const isCurrent = () => {
				const latest = optionsRef.current.find(option => optionKey(option) === key);
				return (
					mountedRef.current &&
					lifetime === lifetimeRef.current &&
					version === discoveryVersionsRef.current.get(key) &&
					latest?.runtime?.status === MCPServerStatus.Ready &&
					latest?.runtime?.generation === generation &&
					latest.runtime.snapshotDigest === digest
				);
			};
			const promise = (async (): Promise<MCPDiscoveryLoadResult | undefined> => {
				const [toolsResult, resourcesResult, resourceTemplatesResult, promptsResult] = await Promise.allSettled([
					collectAllPages(
						pageToken => mcpAppAPI.listMCPServerTools(server, MCP_DISCOVERY_PAGE_SIZE, pageToken),
						MCP_DISCOVERY_MAX_PAGES
					),
					collectAllPages(
						pageToken => mcpAppAPI.listMCPServerResources(server, MCP_DISCOVERY_PAGE_SIZE, pageToken),
						MCP_DISCOVERY_MAX_PAGES
					),
					collectAllPages(
						pageToken => mcpAppAPI.listMCPServerResourceTemplates(server, MCP_DISCOVERY_PAGE_SIZE, pageToken),
						MCP_DISCOVERY_MAX_PAGES
					),
					collectAllPages(
						pageToken => mcpAppAPI.listMCPServerPrompts(server, MCP_DISCOVERY_PAGE_SIZE, pageToken),
						MCP_DISCOVERY_MAX_PAGES
					),
				]);

				const tools = normalizeMCPDiscoveryList<MCPToolCapability>(toolsResult, 'tools');
				const resources = normalizeMCPDiscoveryList<MCPResourceRef>(resourcesResult, 'resources');
				const templates = normalizeMCPDiscoveryList<MCPResourceTemplateRef>(
					resourceTemplatesResult,
					'resource templates'
				);
				const prompts = normalizeMCPDiscoveryList<MCPPromptRef>(promptsResult, 'prompts');

				const errors = [tools.error, resources.error, templates.error, prompts.error].filter(
					(message): message is string => typeof message === 'string' && message.length > 0
				);

				if (!isCurrent()) {
					return undefined;
				}

				patchOption(server, {
					tools: tools.items,
					resources: resources.items,
					resourceTemplates: templates.items,
					prompts: prompts.items,
					discoveryLoaded: errors.length === 0,
					discoveryLoading: false,
					discoveryError: errors[0],
				});

				const discoveredToolsByName = new Map(tools.items.map(tool => [tool.toolName, tool] as const));
				const discoveredResourcesByURI = new Map(resources.items.map(resource => [resource.uri, resource] as const));
				const discoveredTemplatesByURI = new Map(
					templates.items.map(template => [template.uriTemplate, template] as const)
				);
				const discoveredPromptsByName = new Map(prompts.items.map(prompt => [prompt.promptName, prompt] as const));

				commitSelectedByServerKey(previous => {
					const selection = previous[key];
					if (errors.length > 0 || !selection) {
						return previous;
					}

					const selectedTools =
						selection.toolExposure === MCPToolExposure.All
							? modelSelectableTools(tools.items).map(tool => toolToSelection(tool))
							: selection.toolExposure === MCPToolExposure.None
								? []
								: selection.selectedTools.map(selectedTool => {
										const discovered = discoveredToolsByName.get(selectedTool.toolName);
										if (!discovered) {
											return selectedTool;
										}

										const refreshed = toolToSelection(discovered);

										return {
											...refreshed,
											choiceID: selectedTool.choiceID ?? refreshed.choiceID,
											digest: selectedTool.digest ?? refreshed.digest,
											approvalRule: selectedTool.approvalRule ?? refreshed.approvalRule,
											executionMode: selectedTool.executionMode ?? refreshed.executionMode,
											appResourceUri: selectedTool.appResourceUri ?? refreshed.appResourceUri,
											visibility: selectedTool.visibility ?? refreshed.visibility,
										};
									});

					return {
						...previous,
						[key]: {
							...selection,
							selectedTools,
							selectedResources: selection.selectedResources.map(selectedResource => {
								const discovered = discoveredResourcesByURI.get(selectedResource.uri);

								return discovered
									? {
											...discovered,
											digest: selectedResource.digest ?? discovered.digest,
										}
									: selectedResource;
							}),
							selectedResourceTemplates: selection.selectedResourceTemplates.map(selectedTemplate => {
								const discovered = discoveredTemplatesByURI.get(selectedTemplate.uriTemplate);

								return discovered
									? {
											...discovered,
											digest: selectedTemplate.digest ?? discovered.digest,
											argumentValues: selectedTemplate.argumentValues,
										}
									: selectedTemplate;
							}),
							selectedPrompts: selection.selectedPrompts.map(selectedPrompt => {
								const discovered = discoveredPromptsByName.get(selectedPrompt.promptName);

								return discovered
									? {
											...discovered,
											digest: selectedPrompt.digest ?? discovered.digest,
											argumentValues: selectedPrompt.argumentValues,
										}
									: selectedPrompt;
							}),
						},
					};
				}, false);

				return errors.length === 0
					? {
							tools: tools.items,
							resources: resources.items,
							resourceTemplates: templates.items,
							prompts: prompts.items,
						}
					: undefined;
			})().catch((cause: unknown) => {
				if (!isCurrent()) {
					return undefined;
				}

				patchOption(server, {
					discoveryLoaded: false,
					discoveryLoading: false,
					discoveryError: getErrorMessage(cause, 'Failed to load MCP discovery.'),
				});

				return undefined;
			});

			discoveryPromisesRef.current.set(key, promise);

			try {
				return await promise;
			} finally {
				if (discoveryPromisesRef.current.get(key) === promise) {
					discoveryPromisesRef.current.delete(key);
				}
			}
		},
		[commitSelectedByServerKey, patchOption]
	);

	const ensureDiscoveryLoaded = useCallback(
		async (server: MCPRuntimeServerID) => {
			await loadDiscoveryForServer(server);
		},
		[loadDiscoveryForServer]
	);

	const selectedServerKeys = Object.values(selectedByServerKey)
		.map(selection => mcpServerKey(selection.server))
		.toSorted()
		.join('\n');

	useEffect(() => {
		for (const selection of Object.values(selectedByServerKeyRef.current)) {
			void ensureDiscoveryLoaded(selection.server);
		}
		for (const option of options) {
			if (workspaceKeys.has(artifactRefKey(option.server.ref))) {
				void ensureDiscoveryLoaded(option.runtimeServerID);
			}
		}
	}, [ensureDiscoveryLoaded, options, selectedServerKeys, workspaceKeys]);

	const applyRuntimeView = useCallback(
		(view: UIMCPRuntimeServerView) => {
			const key = mcpServerKey(view.runtimeServerID);
			const current = optionsRef.current.find(option => optionKey(option) === key);
			if (!current || view.runtime.generation < (current.runtime?.generation ?? 0)) {
				return;
			}
			const changed =
				current.runtime?.generation !== view.runtime.generation ||
				current.runtime?.status !== view.runtime.status ||
				current.runtime?.snapshotDigest !== view.runtime.snapshotDigest;
			if (changed) {
				discoveryVersionsRef.current.set(key, (discoveryVersionsRef.current.get(key) ?? 0) + 1);
				discoveryPromisesRef.current.delete(key);
			}
			patchOption(view.runtimeServerID, {
				runtime: view.runtime,
				authHealth: getMCPRuntimeAuthHealth(current.server.authHealth, view),
				...(changed
					? {
							tools: [],
							resources: [],
							resourceTemplates: [],
							prompts: [],
							discoveryLoaded: false,
							discoveryLoading: false,
							discoveryError: undefined,
						}
					: {}),
			});
		},
		[patchOption]
	);

	const refreshStatuses = useCallback(
		async (servers: MCPRuntimeServerID[]) => {
			const lifetime = lifetimeRef.current;
			const requests = new Map(
				servers.map(server => {
					const next = (statusRequestsRef.current.get(server) ?? 0) + 1;
					statusRequestsRef.current.set(server, next);
					return [server, next] as const;
				})
			);
			const views = await mcpAppAPI.getMCPServersForRuntimeServers(servers);
			if (!mountedRef.current || lifetime !== lifetimeRef.current) {
				return;
			}
			for (const view of views) {
				if (!requests.has(view.runtimeServerID)) {
					continue;
				}
				if (statusRequestsRef.current.get(view.runtimeServerID) === requests.get(view.runtimeServerID)) {
					applyRuntimeView(view);
				}
			}
			for (const server of servers) {
				if (
					statusRequestsRef.current.get(server) === requests.get(server) &&
					!views.some(v => v.runtimeServerID === server)
				) {
					patchOption(server, { runtime: undefined, discoveryLoaded: false, discoveryLoading: false });
				}
			}
		},
		[applyRuntimeView, patchOption]
	);

	const refreshServerStatus = useCallback(
		async (server: MCPRuntimeServerID) => {
			await refreshStatuses([server]);
			const option = optionsRef.current.find(value => optionKey(value) === mcpServerKey(server));
			return option ? { runtime: option.runtime, authHealth: option.authHealth } : undefined;
		},
		[refreshStatuses]
	);

	const refreshRuntimeStates = useCallback(async () => {
		await loadDeclarationCatalog();
		if (!mountedRef.current || !catalogLoadedRef.current || optionsRef.current.length === 0) {
			return;
		}
		await refreshStatuses(optionsRef.current.map(option => option.runtimeServerID)).catch(() => undefined);
	}, [loadDeclarationCatalog, refreshStatuses]);

	const refreshServer = useCallback(
		async (server: MCPRuntimeServerID) => {
			const key = mcpServerKey(server);
			discoveryVersionsRef.current.set(key, (discoveryVersionsRef.current.get(key) ?? 0) + 1);
			discoveryPromisesRef.current.delete(key);
			patchOption(server, {
				discoveryLoaded: false,
				discoveryLoading: true,
				discoveryError: undefined,
			});

			try {
				const runtime = await mcpAppAPI.refreshMCPServer(server);

				if (mountedRef.current) {
					patchOption(server, { runtime });
				}
			} catch (cause) {
				if (mountedRef.current) {
					patchOption(server, {
						discoveryLoading: false,
						discoveryError: getErrorMessage(cause, 'Failed to refresh MCP discovery.'),
					});
				}

				await refreshServerStatus(server).catch(() => undefined);
				return;
			}

			await refreshServerStatus(server).catch(() => undefined);
			await loadDiscoveryForServer(server, true).catch(() => undefined);
		},
		[loadDiscoveryForServer, patchOption, refreshServerStatus]
	);

	const connectServer = useCallback(
		(server: MCPRuntimeServerID, observeOnly = false): Promise<void> => {
			const key = mcpServerKey(server);
			const inFlight = connectionPromisesRef.current.get(key);

			if (inFlight) {
				return inFlight;
			}

			const controller = new AbortController();
			const { signal } = controller;
			connectionControllersRef.current.set(key, controller);
			const promise = (async () => {
				await refreshServerStatus(server);
				if (signal.aborted || !mountedRef.current) {
					return;
				}
				let runtime = optionsRef.current.find(option => optionKey(option) === key)?.runtime;
				if (runtime?.status === MCPServerStatus.Ready) {
					await loadDiscoveryForServer(server);
					return;
				}
				if (!runtime || runtime.status !== MCPServerStatus.Connecting) {
					if (observeOnly) {
						return;
					}
					runtime = await mcpAppAPI.connectMCPServer(server);
				}
				if (signal.aborted || !mountedRef.current) {
					return;
				}
				const generation = runtime.generation;
				observedGenerationsRef.current.set(key, generation);

				if (mountedRef.current) {
					patchOption(server, {
						runtime,
						discoveryLoaded: false,
						discoveryLoading: false,
						discoveryError: undefined,
					});
				}

				const deadline = Date.now() + MCP_CONNECTION_TIMEOUT_MS;

				while (mountedRef.current && !signal.aborted && runtime.status === MCPServerStatus.Connecting) {
					if (Date.now() >= deadline) {
						throw new Error('Timed out waiting for the MCP server to connect.');
					}

					await sleep(MCP_CONNECTION_POLL_MS, signal);
					if (signal.aborted || !mountedRef.current) {
						return;
					}
					const refreshed = await refreshServerStatus(server).catch(() => undefined);
					runtime = refreshed?.runtime ?? runtime;
					if (runtime.generation !== generation) {
						return;
					}
				}

				if (!mountedRef.current || signal.aborted) {
					return;
				}

				if (runtime.status === MCPServerStatus.Error) {
					throw new Error(runtime.lastError || 'The MCP server connection failed.');
				}

				if (runtime.status !== MCPServerStatus.Ready) {
					throw new Error('The MCP server disconnected before becoming ready.');
				}

				await refreshServerStatus(server).catch(() => undefined);
				await loadDiscoveryForServer(server, true);
			})().catch((cause: unknown) => {
				if (!signal.aborted && mountedRef.current) {
					onError?.('mcp.connect.failed', cause);
					patchOption(server, {
						discoveryLoading: false,
						discoveryError: getErrorMessage(cause, 'MCP connection failed. Reconnect or remove this server.'),
					});
				}
				throw cause;
			});

			connectionPromisesRef.current.set(key, promise);

			return promise.finally(() => {
				if (connectionPromisesRef.current.get(key) === promise) {
					connectionPromisesRef.current.delete(key);
				}
				if (connectionControllersRef.current.get(key) === controller) {
					connectionControllersRef.current.delete(key);
				}
			});
		},
		[loadDiscoveryForServer, onError, patchOption, refreshServerStatus]
	);

	useEffect(() => {
		for (const option of options) {
			const runtime = option.runtime;
			const key = optionKey(option);
			if (
				runtime?.status !== MCPServerStatus.Connecting ||
				connectionPromisesRef.current.has(key) ||
				observedGenerationsRef.current.get(key) === runtime.generation
			) {
				continue;
			}
			observedGenerationsRef.current.set(key, runtime.generation);
			void connectServer(option.runtimeServerID, true).catch(() => undefined);
		}
	}, [connectServer, options]);

	const disconnectServer = useCallback(
		async (server: MCPRuntimeServerID) => {
			connectionControllersRef.current.get(mcpServerKey(server))?.abort();
			statusRequestsRef.current.set(server, (statusRequestsRef.current.get(server) ?? 0) + 1);
			try {
				await mcpAppAPI.disconnectMCPServer(server);
				await refreshServerStatus(server);
			} catch (cause) {
				onError?.('mcp.disconnect.failed', cause);
				patchOption(server, { runtime: undefined, discoveryLoaded: false, discoveryError: 'Check the connection.' });
			}
		},
		[onError, patchOption, refreshServerStatus]
	);

	const cancelOAuth = useCallback(
		async (server: MCPRuntimeServerID) => {
			connectionControllersRef.current.get(mcpServerKey(server))?.abort();
			statusRequestsRef.current.set(server, (statusRequestsRef.current.get(server) ?? 0) + 1);
			try {
				await mcpAppAPI.cancelMCPServerAuthorization(server);
				await refreshServerStatus(server);
			} catch (cause) {
				onError?.('mcp.cancel-authorization.failed', cause);
				patchOption(server, { runtime: undefined, discoveryLoaded: false, discoveryError: 'Check authorization.' });
			}
		},
		[onError, patchOption, refreshServerStatus]
	);

	const openAuthURL = useCallback((url: string) => {
		if (url) {
			void hostAppAPI.openExternalURL(url);
		}
	}, []);

	const selectionForMutation = useCallback(
		(
			previous: Record<string, MCPComposerServerSelection>,
			key: string,
			fallbackSelection?: MCPComposerServerSelection
		): MCPComposerServerSelection | undefined => {
			if (previous[key]) {
				return previous[key];
			}
			if (!fallbackSelection) {
				return undefined;
			}

			const option = optionsRef.current.find(candidate => optionKey(candidate) === key);
			const selectedTools =
				fallbackSelection.toolExposure === MCPToolExposure.All &&
				fallbackSelection.selectedTools.length === 0 &&
				option?.discoveryLoaded
					? modelSelectableTools(option.tools).map(t => {
							return toolToSelection(t);
						})
					: fallbackSelection.selectedTools.map(tool => ({ ...tool }));

			return {
				...fallbackSelection,
				server: option?.runtimeServerID ?? fallbackSelection.server,
				artifact: fallbackSelection.artifact ?? (option ? artifactSelectionForOption(option) : undefined),
				snapshotDigest: fallbackSelection.snapshotDigest ?? option?.runtime?.snapshotDigest,
				selectedTools,
				selectedResources: fallbackSelection.selectedResources.map(resource => ({ ...resource })),
				selectedResourceTemplates: fallbackSelection.selectedResourceTemplates.map(template => ({ ...template })),
				selectedPrompts: fallbackSelection.selectedPrompts.map(prompt => ({ ...prompt })),
			};
		},
		[]
	);

	const setServerSelected = useCallback(
		(option: MCPComposerServerOption, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => {
			const key = optionKey(option);

			commitSelectedByServerKey(previous => {
				if (!selected) {
					return omitManyKeys(previous, [key]);
				}

				if (previous[key]) {
					return previous;
				}

				const fallback = selectionForMutation(previous, key, fallbackSelection);
				if (fallback) {
					return {
						...previous,
						[key]: fallback,
					};
				}

				return {
					...previous,
					[key]: {
						server: option.runtimeServerID,
						artifact: artifactSelectionForOption(option),
						snapshotDigest: option.runtime?.snapshotDigest,
						toolExposure: MCPToolExposure.All,
						selectedTools:
							option.tools.length > 0
								? modelSelectableTools(option.tools).map(t => {
										return toolToSelection(t);
									})
								: [],
						selectedResources: [],
						selectedResourceTemplates: [],
						selectedPrompts: [],
						includeServerInstructions: true,
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const ensureServerSelected = useCallback(
		async (server: MCPRuntimeServerID): Promise<boolean> => {
			await loadDeclarationCatalog();
			if (!mountedRef.current || !catalogLoadedRef.current) {
				return false;
			}
			const key = mcpServerKey(server);

			if (selectedByServerKeyRef.current[key]) {
				return true;
			}

			const option = optionsRef.current.find(item => optionKey(item) === key);

			if (!option || !option.plugin.enabled || !option.server.artifact.enabled || !isServerOperational(option.server)) {
				return false;
			}

			commitSelectedByServerKey(previous => ({
				...previous,
				[key]: {
					server,
					artifact: artifactSelectionForOption(option),
					snapshotDigest: option.runtime?.snapshotDigest,
					toolExposure: MCPToolExposure.None,
					selectedTools: [],
					selectedResources: [],
					selectedResourceTemplates: [],
					selectedPrompts: [],
					includeServerInstructions: false,
				},
			}));

			return true;
		},
		[commitSelectedByServerKey, loadDeclarationCatalog]
	);

	const setToolExposure = useCallback(
		(server: MCPRuntimeServerID, exposure: MCPToolExposure, fallbackSelection?: MCPComposerServerSelection) => {
			const key = mcpServerKey(server);

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				const option = optionsRef.current.find(item => optionKey(item) === key);

				return {
					...previous,
					[key]: {
						...current,
						toolExposure: exposure,
						selectedTools:
							exposure === MCPToolExposure.All
								? modelSelectableTools(option?.tools ?? []).map(t => {
										return toolToSelection(t);
									})
								: exposure === MCPToolExposure.None
									? []
									: current.selectedTools,
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const setIncludeServerInstructions = useCallback(
		(server: MCPRuntimeServerID, include: boolean, fallbackSelection?: MCPComposerServerSelection) => {
			const key = mcpServerKey(server);

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				return {
					...previous,
					[key]: {
						...current,
						includeServerInstructions: include,
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const toggleTool = useCallback(
		(tool: MCPToolCapability, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => {
			if (selected && !isMCPToolVisibleToModel(tool)) {
				return;
			}

			const key = mcpServerKey(tool.server);
			const selection = toolToSelection(tool);

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				return {
					...previous,
					[key]: {
						...current,
						selectedTools: selected
							? upsertByKey(current.selectedTools, mcpToolKey, selection)
							: removeByKey(current.selectedTools, mcpToolKey, selection),
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const toggleResource = useCallback(
		(resource: MCPResourceRef, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => {
			const key = mcpServerKey(resource.server);

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				return {
					...previous,
					[key]: {
						...current,
						selectedResources: selected
							? upsertByKey(current.selectedResources, mcpResourceKey, resource)
							: removeByKey(current.selectedResources, mcpResourceKey, resource),
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const toggleResourceTemplate = useCallback(
		(template: MCPResourceTemplateRef, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => {
			const key = mcpServerKey(template.server);
			const selection: MCPRuntimeResourceTemplateSelection = {
				...template,
				argumentValues: {},
			};

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				return {
					...previous,
					[key]: {
						...current,
						selectedResourceTemplates: selected
							? upsertByKey(current.selectedResourceTemplates, mcpResourceTemplateKey, selection)
							: removeByKey(current.selectedResourceTemplates, mcpResourceTemplateKey, selection),
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const togglePrompt = useCallback(
		(prompt: MCPPromptRef, selected: boolean, fallbackSelection?: MCPComposerServerSelection) => {
			const key = mcpServerKey(prompt.server);
			const selection: MCPRuntimePromptSelection = {
				...prompt,
				argumentValues: {},
			};

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				return {
					...previous,
					[key]: {
						...current,
						selectedPrompts: selected
							? upsertByKey(current.selectedPrompts, mcpPromptKey, selection)
							: removeByKey(current.selectedPrompts, mcpPromptKey, selection),
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const setResourceTemplateArgumentValue = useCallback(
		(
			server: MCPRuntimeServerID,
			uriTemplate: string,
			argumentName: string,
			value: string,
			fallbackSelection?: MCPComposerServerSelection
		) => {
			const key = mcpServerKey(server);

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				return {
					...previous,
					[key]: {
						...current,
						selectedResourceTemplates: current.selectedResourceTemplates.map(template =>
							template.uriTemplate === uriTemplate ? withArgumentValue(template, argumentName, value) : template
						),
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const setPromptArgumentValue = useCallback(
		(
			server: MCPRuntimeServerID,
			promptName: string,
			argumentName: string,
			value: string,
			fallbackSelection?: MCPComposerServerSelection
		) => {
			const key = mcpServerKey(server);

			commitSelectedByServerKey(previous => {
				const current = selectionForMutation(previous, key, fallbackSelection);
				if (!current) {
					return previous;
				}

				return {
					...previous,
					[key]: {
						...current,
						selectedPrompts: current.selectedPrompts.map(prompt =>
							prompt.promptName === promptName ? withArgumentValue(prompt, argumentName, value) : prompt
						),
					},
				};
			});
		},
		[commitSelectedByServerKey, selectionForMutation]
	);

	const clear = useCallback(() => {
		selectionRevisionRef.current += 1;
		selectedByServerKeyRef.current = {};
		setSelectedByServerKey({});
	}, []);

	const restoreContext = useCallback((context?: UIMCPConversationContext) => {
		selectionRevisionRef.current += 1;
		const next = mcpContextToSelectionMap(context);
		selectedByServerKeyRef.current = next;
		setSelectedByServerKey(next);
	}, []);

	const mcpContext = useMemo(() => mcpSelectionToContext(selectedByServerKey), [selectedByServerKey]);

	const selectedServerCount = Object.keys(selectedByServerKey).length;

	const selectedToolCount = Object.values(selectedByServerKey).reduce((sum, selection) => {
		if (selection.toolExposure === MCPToolExposure.None) {
			return sum;
		}

		return sum + (selection.selectedTools.length > 0 ? selection.selectedTools.length : 1);
	}, 0);

	const selectedResourceCount = Object.values(selectedByServerKey).reduce(
		(sum, selection) => sum + selection.selectedResources.length + selection.selectedResourceTemplates.length,
		0
	);

	const selectedPromptCount = Object.values(selectedByServerKey).reduce(
		(sum, selection) => sum + selection.selectedPrompts.length,
		0
	);

	let submissionIssue: string | undefined;
	let requiredArgumentMissingCount = 0;
	for (const key of workspaceKeys) {
		submissionIssue ??= readiness(options.find(o => artifactRefKey(o.server.ref) === key));
	}
	for (const selection of Object.values(selectedByServerKey)) {
		const option = options.find(o => o.runtimeServerID === selection.server);
		submissionIssue ??= loading ? 'Loading MCP choices…' : selectedIssue(selection, option);
		if (!option) {
			continue;
		}
		// Restored selections carry values, not necessarily argument definitions.
		// A warm discovery cache must validate them too.
		requiredArgumentMissingCount += countMissingRequiredMCPArguments([
			...selection.selectedResourceTemplates.map(t => ({
				arguments: option.resourceTemplates.find(d => d.uriTemplate === t.uriTemplate)?.arguments ?? t.arguments,
				argumentValues: t.argumentValues,
			})),
			...selection.selectedPrompts.map(p => ({
				arguments: option.prompts.find(d => d.promptName === p.promptName)?.arguments ?? p.arguments,
				argumentValues: p.argumentValues,
			})),
		]);
	}

	const readyForSend = useCallback(async () => {
		const selected = Object.values(selectedByServerKeyRef.current);
		const ids = new Set(selected.map(s => s.server));
		for (const key of workspaceKeys) {
			const option = optionsRef.current.find(o => artifactRefKey(o.server.ref) === key);
			if (!option) {
				return false;
			}
			ids.add(option.runtimeServerID);
		}
		if (ids.size === 0) {
			return true;
		}
		try {
			await refreshStatuses([...ids]);
		} catch (err: unknown) {
			onError?.('mcp.status-read.failed', err);
			return false;
		}
		if (!mountedRef.current) {
			return false;
		}
		for (const id of ids) {
			const option = optionsRef.current.find(o => o.runtimeServerID === id);
			if (readiness(option)) {
				return false;
			}
		}
		return selected.every(s => {
			const o = optionsRef.current.find(option => option.runtimeServerID === s.server);
			return (
				o &&
				!selectedIssue(s, o) &&
				!countMissingRequiredMCPArguments([
					...s.selectedResourceTemplates.map(t => ({
						argumentValues: t.argumentValues,
						arguments: o.resourceTemplates.find(d => d.uriTemplate === t.uriTemplate)?.arguments ?? t.arguments,
					})),
					...s.selectedPrompts.map(p => ({
						argumentValues: p.argumentValues,
						arguments: o.prompts.find(d => d.promptName === p.promptName)?.arguments ?? p.arguments,
					})),
				])
			);
		});
	}, [onError, refreshStatuses, workspaceKeys]);

	return {
		readyForSend,
		options,
		getSelectionRevision,
		loading,
		error,
		selectedByServerKey,
		mcpContext,
		selectedServerCount,
		selectedToolCount,
		selectedResourceCount,
		selectedPromptCount,
		requiredArgumentMissingCount,
		argumentsBlocked: requiredArgumentMissingCount > 0,
		submissionIssue,
		refreshAll,
		refreshRuntimeStates,
		refreshServer,
		ensureDiscoveryLoaded,
		connectServer,
		disconnectServer,
		cancelOAuth,
		openAuthURL,
		setServerSelected,
		ensureServerSelected,
		setToolExposure,
		setIncludeServerInstructions,
		toggleTool,
		toggleResource,
		toggleResourceTemplate,
		togglePrompt,
		setResourceTemplateArgumentValue,
		setPromptArgumentValue,
		clear,
		restoreContext,
	};
}
