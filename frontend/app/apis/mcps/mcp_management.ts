import { mapWithConcurrency } from '@/appsdk/app/lib/async_utils';
import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';

import type { ArtifactRef, ArtifactRootID, CapabilityTarget, PortableSource } from '@/appsdk/artifacts/spec/artifact';
import type {
	AddPluginArtifactMemberRequest,
	AddPluginMemberRequest,
	ArtifactPluginMembershipView,
	PluginListItem,
	PluginView,
	RemovePluginMemberRequest,
	UpdatePluginRequest,
} from '@/appsdk/artifacts/spec/plugin';
import { pluginListItemFromPluginView } from '@/appsdk/artifacts/spec/plugin';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';
import {
	createPortableYAMLSource,
	portableSourceFileName,
	shareableSourceDocument,
} from '@/appsdk/artifacts/lib/shareable_source';

import type {
	MCPAuthenticationDeclaration,
	MCPAuthSettings,
	MCPCompleteArgumentRequestBody,
	MCPCompletionResult,
	MCPDiscoveryPage,
	MCPGetPromptResponseBody,
	MCPPluginView,
	MCPPolicyListItem,
	MCPPromptRef,
	MCPReadResourceResponseBody,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimeServerID,
	MCPServerData,
	MCPServerDetails,
	MCPServerDocument,
	MCPServerDraft,
	MCPServerInstallationDataView,
	MCPServerListItem,
	MCPServerRuntimeDetails,
	MCPServerRuntimeSnapshot,
	MCPServerSetupView,
	MCPServerView,
	MCPSettings,
	MCPSetupSubmissionValue,
	MCPToolCapability,
} from '@/appsdk/mcps/spec/mcp';
import type { IMCPAppAPI, MCPComposerDeclarations } from '@/appsdk/mcps/spec/mcp_app_interface';
import type { UIMCPRuntimeServerView } from '@/appsdk/mcps/spec/ui_mcp';
import {
	MCP_SCHEMA_VERSION,
	MCPHTTPAuthMode,
	MCPInputKind,
	MCPSecretKind,
	MCPServerType,
	MCPTransportType,
} from '@/appsdk/mcps/spec/mcp';
import type { MCPSecretTarget } from '@/appsdk/mcps/lib/mcp_server_setup';
import { serverDisplayName } from '@/appsdk/mcps/lib/mcp_label';
import { findSecretTargets, sameSecretSlot, setupInputsFor } from '@/appsdk/mcps/lib/mcp_server_setup';

import type { ResolvedToolView } from '@/appsdk/tools/spec/tool';
import type { IToolAppAPI } from '@/appsdk/tools/spec/tool_app_interface';

import type { IMCPManagementAPI } from '@/managementsdk/mcps/spec/mcp_management_interface';
import type { IMCPManagementPageAPI } from '@/managementsdk/mcps/spec/mcp_management_page_interface';

import type { IModelManagementAPI, ModelManagementItem } from '@/managementsdk/models/spec/model_management_interface';

import { createSharedAsyncCatalog } from '@/apis/apiutils/shared_async_catalog';
import * as mcpAggregate from '@/apis/mcps/mcp_aggregate';
import * as mcpRuntime from '@/apis/mcps/mcp_runtime';
import * as mcpStore from '@/apis/mcps/mcp_store';

const MANAGEMENT_PAGE_SIZE = 100;
const MAX_MANAGEMENT_PAGE_HOPS = 10_000;

const MCP_SERVER_MANAGEMENT_CONCURRENCY = 4;
const MCP_RUNTIME_READ_FRESH_MS = 500;
const MCP_RUNTIME_READ_BATCH_SIZE = 256;

interface RuntimeRead {
	server: MCPRuntimeServerID;
	expiresAt: number;
	promise: Promise<UIMCPRuntimeServerView>;
	resolve: (value: UIMCPRuntimeServerView) => void;
	reject: (error: unknown) => void;
}

interface PlannedSecretWrite {
	inputName: string;
	secret: string;
}

interface ServerDocumentBuild {
	document: MCPServerDocument;
	secretWrites: PlannedSecretWrite[];
	secretDeletes: string[];
}

function cloneJSON<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeInputName(value: string): string {
	const normalized = value
		.trim()
		.replaceAll(/[^A-Za-z0-9_]/g, '_')
		.replaceAll(/_+/g, '_')
		.replaceAll(/^_+|_+$/g, '');

	return normalized ? `mcp_${normalized}`.slice(0, 96) : 'mcp_input';
}

function uniqueInputName(base: string, reserved: Set<string>): string {
	let candidate = base;
	let index = 2;

	while (reserved.has(candidate)) {
		candidate = `${base}_${index}`;
		index += 1;
	}

	reserved.add(candidate);
	return candidate;
}

function secretTargetChanged(left: MCPSecretTarget | undefined, right: MCPSecretTarget): boolean {
	return !left || left.kind !== right.kind || !sameSecretSlot(left.slot, right.slot);
}

/**
 * The aggregate retains existing secret bindings during a normal settings
 * update. This payload therefore contains only non-secret values.
 */
function writableServerData(installation?: MCPServerInstallationDataView): MCPServerData {
	const inputs = Object.fromEntries(
		Object.entries(installation?.inputs ?? {}).flatMap(([name, input]) =>
			input.value === undefined ? [] : [[name, { value: input.value }] as const]
		)
	);

	return {
		schemaVersion: MCP_SCHEMA_VERSION,
		selectedConnectionProfile: installation?.selectedConnectionProfile,
		...(Object.keys(inputs).length > 0 ? { inputs } : {}),
		...(installation?.additionalPolicies?.length ? { additionalPolicies: [...installation.additionalPolicies] } : {}),
	};
}

function buildServerDocument(
	existing: MCPServerView | undefined,
	draft: MCPServerDraft,
	policyName: string
): ServerDocumentBuild {
	const previous = existing?.document;
	const previousInstallation = existing?.installation;
	const previousTargets = previous ? findSecretTargets(previous) : new Map<string, MCPSecretTarget>();
	const previousOAuthInput = previous?.configuration.auth.clientCredentialsInput;
	const previousInputs = cloneJSON(previous?.configuration.install.inputs ?? {});
	let nextInputs = previousInputs;

	const controlledInputNames = new Set<string>([
		...previousTargets.keys(),
		...(previousOAuthInput ? [previousOAuthInput] : []),
	]);
	const retainedSecretInputs = new Set<string>();
	const secretDeletes = new Set<string>();

	for (const inputName of controlledInputNames) {
		nextInputs = omitManyKeys(nextInputs, [inputName]);
	}

	const reservedNames = new Set(Object.keys(nextInputs));
	const secretWrites: PlannedSecretWrite[] = [];

	const env = cloneJSON(draft.stdioEnv);
	const headers = cloneJSON(draft.httpHeaders);

	const mcpServer: MCPServerDocument['mcpServer'] =
		draft.transport === MCPTransportType.Stdio
			? {
					type: MCPServerType.Stdio,
					command: draft.stdioCommand.trim(),
					args: draft.stdioArgs.filter(Boolean),
					env,
				}
			: {
					type: MCPServerType.HTTP,
					url: draft.httpURL.trim(),
					headers,
				};

	if (draft.transport === MCPTransportType.Stdio) {
		for (const row of draft.stdioSecrets) {
			const envName = row.envName.trim();
			if (!envName) {
				continue;
			}

			const inputName =
				row.inputName && !reservedNames.has(row.inputName)
					? row.inputName
					: uniqueInputName(normalizeInputName(`stdio_${envName}`), reservedNames);

			reservedNames.add(inputName);
			if (row.inputName) {
				retainedSecretInputs.add(row.inputName);
			}

			nextInputs[inputName] = {
				kind: MCPInputKind.Secret,
				label: envName,
				required: true,
			};
			env[envName] = `\${${inputName}}`;

			const oldTarget = row.inputName ? previousTargets.get(row.inputName) : undefined;
			const oldBinding = row.inputName ? previousInstallation?.inputs?.[row.inputName] : undefined;
			const nextTarget: MCPSecretTarget = {
				kind: MCPSecretKind.StdioEnv,
				slot: envName,
			};

			if (
				row.inputName &&
				oldBinding?.secretConfigured &&
				(row.deleteExisting || secretTargetChanged(oldTarget, nextTarget))
			) {
				secretDeletes.add(row.inputName);
			}

			if (row.secretValue) {
				secretWrites.push({
					inputName,
					secret: row.secretValue,
				});
			}
		}
	}

	if (draft.transport === MCPTransportType.StreamableHTTP && draft.httpAuthMode === MCPHTTPAuthMode.APIKey) {
		const apiKey = draft.httpAPIKey;

		if (apiKey) {
			const headerName = apiKey.headerName.trim();
			const inputName =
				apiKey.inputName && !reservedNames.has(apiKey.inputName)
					? apiKey.inputName
					: uniqueInputName(normalizeInputName(`http_${headerName}`), reservedNames);

			reservedNames.add(inputName);
			if (apiKey.inputName) {
				retainedSecretInputs.add(apiKey.inputName);
			}

			nextInputs[inputName] = {
				kind: MCPInputKind.Secret,
				label: headerName,
				required: true,
			};
			headers[headerName] = `${apiKey.valuePrefix}\${${inputName}}${apiKey.valueSuffix}`;

			const oldTarget = apiKey.inputName ? previousTargets.get(apiKey.inputName) : undefined;
			const oldBinding = apiKey.inputName ? previousInstallation?.inputs?.[apiKey.inputName] : undefined;
			const nextTarget: MCPSecretTarget = {
				kind: MCPSecretKind.HTTPHeader,
				slot: headerName,
			};

			if (
				apiKey.inputName &&
				oldBinding?.secretConfigured &&
				(apiKey.deleteExisting || secretTargetChanged(oldTarget, nextTarget))
			) {
				secretDeletes.add(apiKey.inputName);
			}

			if (apiKey.secretValue) {
				secretWrites.push({
					inputName,
					secret: apiKey.secretValue,
				});
			}
		}
	}

	const useOAuthCredentials =
		draft.httpAuthMode === MCPHTTPAuthMode.ClientCredentials ||
		(draft.httpAuthMode === MCPHTTPAuthMode.OAuth && draft.httpOAuthClientCredentials.useClientCredentials);

	const auth: MCPAuthenticationDeclaration = {
		mode: draft.transport === MCPTransportType.Stdio ? MCPHTTPAuthMode.None : draft.httpAuthMode,
		clientIDMetadataDocumentURL:
			draft.httpAuthMode === MCPHTTPAuthMode.OAuth
				? draft.httpClientIDMetadataDocumentURL.trim() || undefined
				: undefined,
	};

	if (useOAuthCredentials) {
		const oauth = draft.httpOAuthClientCredentials;
		const inputName =
			oauth.inputName && !reservedNames.has(oauth.inputName)
				? oauth.inputName
				: uniqueInputName('mcp_oauth_client_credentials', reservedNames);

		reservedNames.add(inputName);
		if (oauth.inputName) {
			retainedSecretInputs.add(oauth.inputName);
		}

		nextInputs[inputName] = {
			kind: MCPInputKind.OAuthClientCredentials,
			label: 'OAuth client credentials',
			required: draft.httpAuthMode === MCPHTTPAuthMode.ClientCredentials,
			clientSecretRequired: draft.httpAuthMode === MCPHTTPAuthMode.ClientCredentials,
		};
		auth.clientCredentialsInput = inputName;

		const oldBinding = oauth.inputName ? previousInstallation?.inputs?.[oauth.inputName] : undefined;

		if (oauth.inputName && oauth.deleteExisting && oldBinding?.secretConfigured) {
			secretDeletes.add(oauth.inputName);
		}

		if (oauth.secretJSON.trim()) {
			secretWrites.push({
				inputName,
				secret: oauth.secretJSON.trim(),
			});
		}
	}

	for (const inputName of controlledInputNames) {
		if (!retainedSecretInputs.has(inputName)) {
			secretDeletes.add(inputName);
		}
	}

	return {
		document: {
			logicalName: previous?.logicalName ?? draft.logicalName.trim(),
			logicalVersion: previous?.logicalVersion,
			displayName: draft.displayName.trim(),
			description: previous?.description,
			labels: cloneJSON(previous?.labels ?? {}),
			mcpServer,
			include: previous?.include ? cloneJSON(previous.include) : undefined,
			configuration: {
				timeoutMS: draft.transport === MCPTransportType.Stdio ? draft.stdioStartupTimeoutMS : draft.httpTimeoutMS,
				auth,
				install: {
					note: previous?.configuration.install.note,
					inputs: nextInputs,
					allowEnvironment: cloneJSON(previous?.configuration.install.allowEnvironment ?? []),
				},
				connectionProfiles: cloneJSON(previous?.configuration.connectionProfiles ?? {}),
				policy: {
					name: policyName,
					required: true,
				},
			},
		},
		secretWrites,
		secretDeletes: [...secretDeletes],
	};
}

const buildByArtifact = (declarations: MCPComposerDeclarations[]): Map<string, MCPServerView> => {
	const byArtifact = new Map<string, MCPServerView>();
	for (const { servers } of declarations) {
		for (const server of servers) {
			const key = artifactRefKey(server.ref);
			if (!byArtifact.has(key) && server.runtimeServerID) {
				byArtifact.set(key, server);
			}
		}
	}
	return byArtifact;
};

export class MCPManagementAPI implements IMCPAppAPI, IMCPManagementAPI, IMCPManagementPageAPI {
	private readonly tools: IToolAppAPI;
	private readonly models: IModelManagementAPI | undefined;

	constructor(tools: IToolAppAPI, models: IModelManagementAPI | undefined) {
		this.tools = tools;
		this.models = models;
	}

	private readonly runtimeReads = new Map<MCPRuntimeServerID, RuntimeRead>();
	private queuedRuntimeReads: RuntimeRead[] = [];
	private runtimeFlushScheduled = false;
	private readonly connectionRequests = new Map<MCPRuntimeServerID, Promise<MCPServerRuntimeSnapshot>>();

	private readonly composerMCPDeclarationsCatalog = createSharedAsyncCatalog<MCPComposerDeclarations[]>(async () => {
		const plugins = await this.listMCPPlugins();

		return mapWithConcurrency(plugins, MCP_SERVER_MANAGEMENT_CONCURRENCY, async plugin => ({
			plugin,
			servers: await this.listMCPServers(plugin),
		}));
	});

	listComposerMCPDeclarations(force = false): Promise<MCPComposerDeclarations[]> {
		return this.composerMCPDeclarationsCatalog.load(force);
	}

	invalidateComposerMCPDeclarations(): void {
		this.composerMCPDeclarationsCatalog.invalidate();
		this.runtimeReads.clear();
	}

	private async mutateComposerDeclarations<T>(operation: () => Promise<T>): Promise<T> {
		const result = await operation();
		this.invalidateComposerMCPDeclarations();
		return result;
	}

	async listMCPPluginsForManagement(): Promise<PluginListItem[]> {
		return this.collectPages(pageToken => mcpStore.listMCPPluginsPage(MANAGEMENT_PAGE_SIZE, pageToken));
	}

	async listMCPServersForManagement(): Promise<MCPServerListItem[]> {
		return this.collectPages(pageToken => mcpStore.listMCPServersPage(MANAGEMENT_PAGE_SIZE, pageToken));
	}

	listMCPPolicies(rootID: ArtifactRootID): Promise<MCPPolicyListItem[]> {
		return mcpStore.listMCPPolicies(rootID);
	}

	async listMCPPlugins(): Promise<MCPPluginView[]> {
		return (await this.listMCPPluginsForManagement())
			.map(value => this.toPluginView(value))
			.toSorted((left, right) => {
				if (left.builtIn !== right.builtIn) {
					return left.builtIn ? -1 : 1;
				}
				return left.displayName.localeCompare(right.displayName, undefined, { sensitivity: 'base' });
			});
	}

	async getMCPPlugin(plugin: ArtifactRef): Promise<MCPPluginView> {
		const s = await mcpStore.getMCPPlugin(plugin);
		return this.toPluginView(pluginListItemFromPluginView(s, false));
	}

	async exportMCPPluginSource(plugin: ArtifactRef): Promise<PortableSource<Record<string, unknown>>> {
		const view = await mcpStore.getMCPPlugin(plugin);
		const source = shareableSourceDocument(view);

		return createPortableYAMLSource(source, portableSourceFileName(view.name, 'yaml', 'mcp-plugin'));
	}

	getMCPPolicy(policy: ArtifactRef) {
		return mcpStore.getMCPPolicy(policy);
	}

	getMCPServerSecrets(server: ArtifactRef) {
		return mcpStore.getMCPServerSecrets(server);
	}

	addMCPPluginMember(request: AddPluginMemberRequest): Promise<PluginView> {
		return this.mutateComposerDeclarations(() => mcpStore.addMCPPluginMember(request));
	}

	addMCPServerToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView> {
		return this.mutateComposerDeclarations(() => mcpStore.addMCPServerToPlugin(request));
	}

	removeMCPPluginMember(request: RemovePluginMemberRequest): Promise<PluginView> {
		return this.mutateComposerDeclarations(() => mcpStore.removeMCPPluginMember(request));
	}

	listMCPPluginMemberships(artifact: ArtifactRef): Promise<ArtifactPluginMembershipView[]> {
		return mcpStore.listMCPPluginMemberships(artifact);
	}

	updateMCPPlugin(request: UpdatePluginRequest): Promise<PluginView> {
		return this.mutateComposerDeclarations(() => mcpStore.updateMCPPlugin(request));
	}

	setMCPPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView> {
		return this.mutateComposerDeclarations(() => mcpStore.setMCPPluginEnabled(plugin, expectedRevision, enabled));
	}

	async getMCPServer(server: ArtifactRef, plugin: ArtifactRef): Promise<MCPServerView> {
		return this.toServerView(await mcpAggregate.getMCPServer(server), plugin);
	}

	async readMCPServerSource(server: ArtifactRef): Promise<PortableSource<MCPServerDocument>> {
		const details = await mcpAggregate.getMCPServer(server);
		const source = details.settings.document;

		return createPortableYAMLSource(
			source,
			portableSourceFileName(source.displayName ?? source.logicalName, 'yaml', 'mcp-server')
		);
	}

	exportMCPServerSource(server: ArtifactRef): Promise<PortableSource<MCPServerDocument>> {
		return this.readMCPServerSource(server);
	}

	async getMCPServerForRuntimeServer(server: MCPRuntimeServerID): Promise<UIMCPRuntimeServerView> {
		const servers = await this.getMCPServersForRuntimeServers([server]);
		if (servers !== null && servers !== undefined && servers.length > 0) {
			return servers[0];
		}
		throw new Error('could not get servers');
	}

	getMCPServersForRuntimeServers(servers: MCPRuntimeServerID[]): Promise<UIMCPRuntimeServerView[]> {
		const reads = [...new Set(servers)].map(server => {
			const existing = this.runtimeReads.get(server);
			if (existing && existing.expiresAt > Date.now()) {
				return existing.promise;
			}
			let resolvePromise!: RuntimeRead['resolve'];
			let rejectPromise!: RuntimeRead['reject'];
			const promise = new Promise<UIMCPRuntimeServerView>((resolve, reject) => {
				resolvePromise = resolve;
				rejectPromise = reject;
			});
			const read: RuntimeRead = {
				server,
				expiresAt: Number.POSITIVE_INFINITY,
				promise,
				resolve: resolvePromise,
				reject: rejectPromise,
			};
			this.runtimeReads.set(server, read);
			this.queuedRuntimeReads.push(read);
			return promise;
		});
		if (this.queuedRuntimeReads.length > 0 && !this.runtimeFlushScheduled) {
			this.runtimeFlushScheduled = true;
			queueMicrotask(() => {
				void this.flushRuntimeReads();
			});
		}
		return Promise.all(reads);
	}

	private async flushRuntimeReads(): Promise<void> {
		const reads = this.queuedRuntimeReads;
		this.queuedRuntimeReads = [];
		this.runtimeFlushScheduled = false;
		for (let start = 0; start < reads.length; start += MCP_RUNTIME_READ_BATCH_SIZE) {
			const batch = reads.slice(start, start + MCP_RUNTIME_READ_BATCH_SIZE);
			try {
				const details = await mcpAggregate.getMCPServersForRuntimeServers(batch.map(read => read.server));
				const values = new Map(details.map(value => [value.connection.server, this.toRuntimeServerView(value)]));
				for (const read of batch) {
					const value = values.get(read.server);
					if (!value) {
						if (this.runtimeReads.get(read.server) === read) {
							this.runtimeReads.delete(read.server);
						}
						read.reject(new Error('MCP runtime response omitted a requested server.'));
						continue;
					}
					read.expiresAt = Date.now() + MCP_RUNTIME_READ_FRESH_MS;
					read.resolve(value);
				}
			} catch (error) {
				for (const read of batch) {
					if (this.runtimeReads.get(read.server) === read) {
						this.runtimeReads.delete(read.server);
					}
					read.reject(error);
				}
			}
		}
	}

	async getMCPServerSetup(server: ArtifactRef): Promise<MCPServerSetupView> {
		const details = await mcpAggregate.getMCPServer(server);
		const settings = details.settings;

		return {
			server: {
				rootID: settings.artifact.rootID,
				artifactID: settings.artifact.id,
			},
			displayName: settings.document.displayName || settings.artifact.displayName || settings.document.logicalName,
			builtIn: settings.builtIn,
			settingsRevision: settings.installationRevision,
			note: settings.document.configuration.install.note,
			inputs: setupInputsFor(settings.document, settings.installation),
		};
	}

	getMCPSettings(): Promise<MCPSettings> {
		return mcpStore.getMCPSettings();
	}

	saveMCPSettings(expectedRevision: number, settings: MCPAuthSettings): Promise<MCPSettings> {
		return mcpStore.saveMCPSettings(expectedRevision, settings);
	}

	async listMCPServers(plugin: MCPPluginView): Promise<MCPServerView[]> {
		const records = await mcpAggregate.listMCPPluginServers(plugin.ref);
		const values = records.map(record => this.toServerView(record, plugin.ref));

		return values.toSorted((left, right) =>
			serverDisplayName(left).localeCompare(serverDisplayName(right), undefined, { sensitivity: 'base' })
		);
	}

	async resolveMCPRuntimeServerIDs(artifacts: ArtifactRef[]): Promise<Map<string, MCPRuntimeServerID>> {
		if (artifacts.length === 0) {
			return new Map();
		}

		let declarations = await this.listComposerMCPDeclarations(false);
		let byArtifact = buildByArtifact(declarations);
		const hasMissing = artifacts.some(ref => !byArtifact.get(artifactRefKey(ref))?.runtimeServerID);
		if (hasMissing) {
			declarations = await this.listComposerMCPDeclarations(true);
			byArtifact = buildByArtifact(declarations);
		}

		const output = new Map<string, MCPRuntimeServerID>();
		const stillMissing: string[] = [];
		for (const ref of artifacts) {
			const key = artifactRefKey(ref);
			if (output.has(key)) {
				continue;
			}
			const view = byArtifact.get(key);
			if (view?.runtimeServerID) {
				output.set(key, view.runtimeServerID);
			} else if (!stillMissing.includes(key)) {
				stillMissing.push(key);
			}
		}

		if (stillMissing.length > 0) {
			throw new Error('One or more selected MCP servers are unavailable.');
		}
		return output;
	}

	async findComposerServerByRuntimeID(server: MCPRuntimeServerID): Promise<MCPServerView | undefined> {
		const find = (declarations: MCPComposerDeclarations[]): MCPServerView | undefined => {
			for (const { servers } of declarations) {
				const found = servers.find(candidate => candidate.runtimeServerID === server);
				if (found) {
					return found;
				}
			}
			return undefined;
		};

		const cached = await this.listComposerMCPDeclarations(false);
		const hit = find(cached);
		if (hit) {
			return hit;
		}

		const refreshed = await this.listComposerMCPDeclarations(true);
		return find(refreshed);
	}

	async findComposerServerByArtifact(artifact: ArtifactRef) {
		const key = artifactRefKey(artifact);

		const find = (declarations: MCPComposerDeclarations[]) => {
			for (const declaration of declarations) {
				const server = declaration.servers.find(candidate => artifactRefKey(candidate.ref) === key);

				if (server) {
					return {
						plugin: declaration.plugin,
						server,
					};
				}
			}

			return undefined;
		};

		const cached = await this.listComposerMCPDeclarations(false);
		return find(cached) ?? find(await this.listComposerMCPDeclarations(true));
	}

	async createMCPPlugin(logicalName: string, displayName: string, description?: string): Promise<MCPPluginView> {
		const plugin = await mcpStore.createMCPPlugin({
			rootID: '',
			name: logicalName,
			displayName,
			description,
		});

		this.invalidateComposerMCPDeclarations();

		return this.toPluginView({
			ref: { rootID: plugin.artifact.rootID, artifactID: plugin.artifact.id },
			sourceID: plugin.artifact.binding.sourceID,
			name: plugin.name,
			displayName: plugin.displayName,
			description: plugin.description,
			state: plugin.artifact.state,
			enabled: plugin.artifact.enabled,
			revision: plugin.artifact.revision,
			memberCount: plugin.members.length,
			builtIn: false,
			editable: plugin.editable,
			deletable: plugin.deletable,
			baseline: plugin.baseline,
		});
	}

	async saveMCPServer(
		plugin: MCPPluginView,
		existing: MCPServerView | undefined,
		draft: MCPServerDraft
	): Promise<MCPServerView> {
		if (plugin.builtIn || !plugin.editable || existing?.builtIn) {
			throw new Error('Built-in MCP servers cannot be edited.');
		}

		const policyName = existing?.document?.configuration.policy?.name ?? draft.logicalName.trim();
		const built = buildServerDocument(existing, draft, policyName);

		const policy = await mcpAggregate.saveMCPPolicy({
			plugin: plugin.ref,
			expectedPluginRevision: plugin.plugin.revision,
			name: policyName,
			description: `${draft.displayName.trim()} policy`,
			policy: {
				trustLevel: draft.trustLevel,
				defaultPolicy: cloneJSON(draft.defaultPolicy),
				toolPolicies: cloneJSON(draft.toolPolicies),
				appsPolicy: cloneJSON(draft.appsPolicy),
			},
			enabled: true,
		});

		if (existing) {
			for (const input of built.secretDeletes) {
				await mcpAggregate.clearMCPServerSecret(existing.ref, input);
			}
		}

		const result = existing
			? await mcpAggregate.updateMCPServer({
					plugin: plugin.ref,
					expectedPluginRevision: policy.plugin.artifact.revision,
					artifact: existing.ref,
					expectedArtifactRevision: existing.artifact.revision,
					document: built.document,
					enabled: draft.enabled,
				})
			: await mcpAggregate.createMCPServer({
					plugin: plugin.ref,
					expectedPluginRevision: policy.plugin.artifact.revision,
					document: built.document,
					enabled: draft.enabled,
				});

		const serverRef: ArtifactRef = {
			rootID: result.artifact.rootID,
			artifactID: result.artifact.id,
		};

		for (const write of built.secretWrites) {
			await mcpAggregate.setMCPServerSecret(serverRef, write.inputName, write.secret);
		}

		this.invalidateComposerMCPDeclarations();

		return this.getMCPServer(serverRef, plugin.ref);
	}

	async deleteMCPServer(plugin: MCPPluginView, server: MCPServerView): Promise<void> {
		if (plugin.builtIn || !plugin.editable || server.builtIn) {
			throw new Error('Built-in MCP servers cannot be deleted.');
		}

		const memberships = await mcpStore.listMCPPluginMemberships(server.ref);
		const membership = memberships.find(value => artifactRefKey(value.plugin) === artifactRefKey(plugin.ref));

		if (!membership) {
			throw new Error('MCP server is not a direct member of this Plugin.');
		}

		await mcpStore.removeMCPPluginMember({
			plugin: membership.plugin,
			expectedRevision: membership.pluginRevision,
			index: membership.memberIndex,
		});

		const remaining = await mcpStore.listMCPPluginMemberships(server.ref);

		if (remaining.length === 0) {
			await mcpAggregate.deleteMCPServer(server.ref, server.artifact.revision);
		}

		this.invalidateComposerMCPDeclarations();
	}

	async deleteMCPPlugin(plugin: MCPPluginView): Promise<void> {
		if (plugin.builtIn || !plugin.deletable) {
			throw new Error('This MCP Plugin cannot be deleted.');
		}

		const servers = await this.listMCPServers(plugin);
		if (servers.length > 0) {
			throw new Error('Remove all MCP servers before deleting this Plugin.');
		}

		const policies = await mcpStore.listMCPPolicies(plugin.ref.rootID);

		for (const policy of policies) {
			const memberships = await mcpStore.listMCPPluginMemberships(policy.ref);
			const membership = memberships.find(value => artifactRefKey(value.plugin) === artifactRefKey(plugin.ref));

			if (!membership) {
				continue;
			}

			await mcpStore.removeMCPPluginMember({
				plugin: membership.plugin,
				expectedRevision: membership.pluginRevision,
				index: membership.memberIndex,
			});
		}

		const current = await mcpStore.getMCPPlugin(plugin.ref);

		await mcpStore.deleteMCPPlugin({
			plugin: plugin.ref,
			expectedRevision: current.artifact.revision,
		});

		this.invalidateComposerMCPDeclarations();
	}

	async applyMCPServerSetup(
		server: MCPServerView | ArtifactRef,
		values: Record<string, MCPSetupSubmissionValue>,
		reset: boolean
	): Promise<void> {
		const serverRef = 'ref' in server ? server.ref : server;
		const latest = await mcpAggregate.getMCPServer(serverRef);
		const nextData = writableServerData(latest.settings.installation);
		nextData.inputs = cloneJSON(nextData.inputs ?? {});

		const declarations = latest.settings.document.configuration.install.inputs ?? {};
		let settingsChanged = false;

		for (const [inputName, declaration] of Object.entries(declarations)) {
			if (declaration.kind !== MCPInputKind.Text && declaration.kind !== MCPInputKind.Path) {
				continue;
			}

			const submitted = values[inputName];
			const existing = nextData.inputs[inputName];

			if (submitted?.value !== undefined && submitted.value !== '') {
				nextData.inputs[inputName] = {
					value: submitted.value,
				};
				settingsChanged = true;
			} else if (reset && existing?.value !== undefined) {
				nextData.inputs = omitManyKeys(nextData.inputs, [inputName]);
				settingsChanged = true;
			}
		}

		if (settingsChanged) {
			await mcpAggregate.saveMCPServerSettings(serverRef, latest.settings.installationRevision, nextData);
		}

		const secrets = await mcpStore.getMCPServerSecrets(serverRef);
		const secretByInput = new Map(secrets.inputs.map(input => [input.name, input] as const));

		for (const [inputName, declaration] of Object.entries(declarations)) {
			const submitted = values[inputName];

			if (declaration.kind === MCPInputKind.OAuthClientCredentials) {
				const hasClientID = Boolean(submitted?.clientID?.trim());
				const hasClientSecret = Boolean(submitted?.clientSecret);
				const hasCredentials = hasClientID || hasClientSecret;

				if (hasCredentials) {
					const secret = JSON.stringify({
						...(hasClientID
							? {
									clientID: submitted.clientID?.trim(),
								}
							: {}),
						...(submitted.clientSecret
							? {
									clientSecret: submitted.clientSecret,
								}
							: {}),
					});

					await mcpAggregate.setMCPServerSecret(serverRef, inputName, secret);
				} else if (reset && secretByInput.get(inputName)?.configured) {
					await mcpAggregate.clearMCPServerSecret(serverRef, inputName);
				}

				continue;
			}

			if (declaration.kind !== MCPInputKind.Secret) {
				continue;
			}

			if (submitted?.value !== undefined && submitted.value !== '') {
				await mcpAggregate.setMCPServerSecret(serverRef, inputName, submitted.value);
			} else if (reset && secretByInput.get(inputName)?.configured) {
				await mcpAggregate.clearMCPServerSecret(serverRef, inputName);
			}
		}

		this.invalidateComposerMCPDeclarations();
	}

	loadPluginServers(plugin: MCPPluginView): Promise<MCPServerView[]> {
		return this.listMCPServers(plugin);
	}

	loadServer(server: ArtifactRef, plugin: ArtifactRef): Promise<MCPServerView> {
		return this.getMCPServer(server, plugin);
	}

	loadServerSetup(server: ArtifactRef): Promise<MCPServerSetupView> {
		return this.getMCPServerSetup(server);
	}

	connectMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot> {
		const existing = this.connectionRequests.get(server);
		if (existing) {
			return existing;
		}
		const request = this.runtimeMutation(server, () => mcpRuntime.connectMCPServer(server)).finally(() => {
			if (this.connectionRequests.get(server) === request) {
				this.connectionRequests.delete(server);
			}
		});
		this.connectionRequests.set(server, request);
		return request;
	}

	disconnectMCPServer(server: MCPRuntimeServerID): Promise<void> {
		return this.runtimeMutation(server, () => mcpRuntime.disconnectMCPServer(server));
	}

	refreshMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot> {
		return this.runtimeMutation(server, () => mcpRuntime.refreshMCPServer(server));
	}

	cancelMCPServerAuthorization(server: MCPRuntimeServerID): Promise<boolean> {
		return this.runtimeMutation(server, () => mcpRuntime.cancelMCPServerAuthorization(server));
	}

	private async runtimeMutation<T>(server: MCPRuntimeServerID, mutate: () => Promise<T>): Promise<T> {
		this.runtimeReads.delete(server);
		try {
			return await mutate();
		} finally {
			this.runtimeReads.delete(server);
		}
	}

	listMCPServerTools(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPToolCapability>> {
		return mcpRuntime.listMCPServerTools(server, pageSize, pageToken);
	}

	listMCPServerResources(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPResourceRef>> {
		return mcpRuntime.listMCPServerResources(server, pageSize, pageToken);
	}

	listMCPServerResourceTemplates(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPResourceTemplateRef>> {
		return mcpRuntime.listMCPServerResourceTemplates(server, pageSize, pageToken);
	}

	listMCPServerPrompts(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPPromptRef>> {
		return mcpRuntime.listMCPServerPrompts(server, pageSize, pageToken);
	}

	readMCPResource(server: MCPRuntimeServerID, uri: string): Promise<MCPReadResourceResponseBody> {
		return mcpRuntime.readMCPResource(server, uri);
	}

	getMCPPrompt(
		server: MCPRuntimeServerID,
		promptName: string,
		promptArguments: Record<string, string>
	): Promise<MCPGetPromptResponseBody> {
		return mcpRuntime.getMCPPrompt(server, promptName, promptArguments);
	}

	completeMCPArgument(
		server: MCPRuntimeServerID,
		request: MCPCompleteArgumentRequestBody
	): Promise<MCPCompletionResult> {
		return mcpRuntime.completeMCPArgument(server, request);
	}

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView> {
		return this.tools.resolveToolTarget(target);
	}

	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem> {
		if (!this.models) {
			return Promise.reject(new Error('Model management is not available in this app-only MCP schema.'));
		}
		return this.models.resolveMappedModelTarget(target);
	}

	private toPluginView(plugin: PluginListItem): MCPPluginView {
		const builtIn = plugin.builtIn;

		return {
			plugin,
			ref: {
				rootID: plugin.ref.rootID,
				artifactID: plugin.ref.artifactID,
			},
			displayName: plugin.displayName || plugin.name,
			logicalName: plugin.name,
			description: plugin.description,
			enabled: plugin.enabled,
			builtIn,
			editable: plugin.baseline || plugin.editable,
			deletable: !plugin.baseline && plugin.deletable,
			baseline: plugin.baseline,
		};
	}

	private toRuntimeServerView(details: MCPServerRuntimeDetails): UIMCPRuntimeServerView {
		return {
			ref: details.ref,
			runtimeServerID: details.connection.server,
			authorization: details.authorization,
			pendingAuthorization: details.pendingAuthorization,
			runtime: details.connection,
		};
	}

	private toServerView(details: MCPServerDetails, plugin: ArtifactRef): MCPServerView {
		const settings = details.settings;

		return {
			ref: {
				rootID: settings.artifact.rootID,
				artifactID: settings.artifact.id,
			},
			runtimeServerID: details.connection.server,
			artifact: settings.artifact,
			plugin: plugin,
			logicalName: settings.document.logicalName,
			displayName: settings.document.displayName || settings.artifact.displayName,
			document: settings.document,
			installation: settings.installation,
			installationRevision: settings.installationRevision,
			enabled: settings.artifact.enabled,
			builtIn: settings.builtIn,
			policy: details.policy,
			authHealth: details.authorization,
			runtime: details.connection,
		};
	}

	private async collectPages<T>(
		load: (pageToken: string | undefined) => Promise<{
			items: T[];
			nextPageToken?: string;
		}>
	): Promise<T[]> {
		const output: T[] = [];
		const seenTokens = new Set<string>();
		let pageToken: string | undefined;

		for (let hop = 0; hop < MAX_MANAGEMENT_PAGE_HOPS; hop += 1) {
			const page = await load(pageToken);
			output.push(...(page.items ?? []));

			if (!page.nextPageToken) {
				return output;
			}
			if (seenTokens.has(page.nextPageToken)) {
				throw new Error('MCP management pagination returned a repeated page token.');
			}

			seenTokens.add(page.nextPageToken);
			pageToken = page.nextPageToken;
		}

		throw new Error(`MCP management pagination exceeded ${MAX_MANAGEMENT_PAGE_HOPS} pages.`);
	}
}
