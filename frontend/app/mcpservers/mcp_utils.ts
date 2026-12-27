import type {
	MCPAuthHealth,
	MCPHTTPSecretDraft,
	MCPPolicy,
	MCPRuntimeServerID,
	MCPServerDocument,
	MCPServerDraft,
	MCPServerInstallationDataView,
	MCPServerView,
	MCPSetupInputView,
	MCPSetupSecretTarget,
	MCPStdioSecretDraft,
	MCPToolCapability,
} from '@/appsdk/mcps/spec/mcp';
import type { UIMCPRuntimeServerView } from '@/appsdk/mcps/spec/ui_mcp';
import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';
import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import {
	getMCPServerAuthHealthStateBadgeClass,
	getMCPServerAuthHealthStateLabel,
	MCPApprovalRule,
	MCPAppVisibility,
	MCPAuthHealthState,
	MCPAuthState,
	MCPExecutionMode,
	MCPHTTPAuthMode,
	MCPInputKind,
	MCPSecretKind,
	MCPServerStatus,
	MCPServerType,
	MCPTransportType,
	MCPTrustLevel,
} from '@/appsdk/mcps/spec/mcp';

export interface MCPSecretTarget {
	kind: MCPSecretKind;
	slot: string;
}
const PLACEHOLDER_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

function defaultPolicy(): MCPPolicy {
	return {
		trustLevel: MCPTrustLevel.Untrusted,
		defaultPolicy: {
			defaultApprovalRule: MCPApprovalRule.Ask,
			defaultExecutionMode: MCPExecutionMode.Manual,
			requireApprovalForUnknownRisk: true,
			requireApprovalForWrite: true,
			requireApprovalForDestructive: true,
		},
		toolPolicies: {},
		appsPolicy: {
			enabled: false,
			allowAppInitiatedToolCalls: false,
			requireApprovalForOpenLink: true,
			requireApprovalForContextUpdates: true,
		},
	};
}

export function serverDisplayName(server: MCPServerView): string {
	return server.document?.displayName || server.artifact.displayName || server.logicalName;
}

export function isMCPToolVisibleToModel(tool: Pick<MCPToolCapability, 'app'>): boolean {
	const visibility = tool.app?.visibility;

	if (!visibility || visibility.length === 0) {
		return true;
	}

	return visibility.includes(MCPAppVisibility.Model);
}

export function getAuthMode(server: MCPServerView): MCPHTTPAuthMode {
	if (server.document?.mcpServer.type === MCPServerType.Stdio) {
		return MCPHTTPAuthMode.None;
	}
	return server.document?.configuration.auth.mode ?? MCPHTTPAuthMode.None;
}

export function getServerAuthHealthState(
	server: MCPServerView,
	health?: MCPAuthHealth
): MCPAuthHealthState | undefined {
	if (getAuthMode(server) === MCPHTTPAuthMode.None) {
		return MCPAuthHealthState.NotRequired;
	}
	return health?.state;
}

export function getEffectiveMCPServerStatus(server: MCPServerView, runtimeStatus?: MCPServerStatus): MCPServerStatus {
	if (!server.enabled) {
		return MCPServerStatus.Disabled;
	}

	return runtimeStatus ?? MCPServerStatus.Disconnected;
}

export function getMCPServerAuthHealthBadgeClass(server: MCPServerView, authHealth?: MCPAuthHealth): string {
	const state = getServerAuthHealthState(server, authHealth);
	return getMCPServerAuthHealthStateBadgeClass(state);
}

export function getMCPServerAuthHealthLabel(server: MCPServerView, authHealth?: MCPAuthHealth): string {
	const authMode = getAuthMode(server);
	const state = getServerAuthHealthState(server, authHealth);

	if (authMode === MCPHTTPAuthMode.None) {
		return 'Auth: not required';
	}

	if (
		(authMode === MCPHTTPAuthMode.APIKey || authMode === MCPHTTPAuthMode.ClientCredentials) &&
		authHealth?.configured
	) {
		return state === MCPAuthHealthState.Error ? 'Auth: error' : 'Auth: configured';
	}

	return getMCPServerAuthHealthStateLabel(state);
}

export function isServerOperational(server: MCPServerView): boolean {
	return Boolean(server.document && server.installation && server.artifact.state === ArtifactState.Available);
}

export function requireMCPRuntimeServerID(server: MCPServerView): MCPRuntimeServerID {
	if (!server.runtimeServerID) {
		throw new Error(`MCP runtime identity is unavailable for "${serverDisplayName(server)}".`);
	}
	return server.runtimeServerID;
}

function placeholderNames(value: string): string[] {
	const names = new Set<string>();

	for (const match of value.matchAll(PLACEHOLDER_PATTERN)) {
		if (match[1]) {
			names.add(match[1]);
		}
	}

	return [...names];
}

export function sameSecretSlot(left: string, right: string): boolean {
	return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

export function findSecretTargets(document: MCPServerDocument): Map<string, MCPSecretTarget> {
	const targets = new Map<string, MCPSecretTarget>();
	const declarations = document.configuration.install.inputs ?? {};

	const register = (inputName: string, kind: MCPSecretKind, slot: string) => {
		const declaration = declarations[inputName];

		if (!declaration || declaration.kind !== MCPInputKind.Secret) {
			return;
		}

		const existing = targets.get(inputName);
		if (existing && (existing.kind !== kind || !sameSecretSlot(existing.slot, slot))) {
			throw new Error(`Secret input "${inputName}" has more than one materialization target.`);
		}

		targets.set(inputName, { kind, slot });
	};

	for (const [name, value] of Object.entries(document.mcpServer.env ?? {})) {
		for (const inputName of placeholderNames(value)) {
			register(inputName, MCPSecretKind.StdioEnv, name);
		}
	}

	for (const [name, value] of Object.entries(document.mcpServer.headers ?? {})) {
		for (const inputName of placeholderNames(value)) {
			register(inputName, MCPSecretKind.HTTPHeader, name);
		}
	}

	return targets;
}

function inputBindingFor(data: MCPServerInstallationDataView | undefined, inputName: string) {
	return data?.inputs?.[inputName];
}

export function setupInputsFor(
	document: MCPServerDocument,
	installation: MCPServerInstallationDataView
): MCPSetupInputView[] {
	const targets = findSecretTargets(document);
	const inputs = document.configuration.install.inputs ?? {};

	return Object.entries(inputs)
		.map(([name, declaration]) => {
			const target: MCPSetupSecretTarget | undefined =
				declaration.kind === MCPInputKind.OAuthClientCredentials
					? {
							kind: MCPSecretKind.OAuthClientCredentials,
							slot: 'clientCredentials',
						}
					: targets.get(name);
			const binding = inputBindingFor(installation, name);

			return {
				name,
				declaration,
				target,
				boundValue: binding?.value,
				secretConfigured: binding?.secretConfigured ?? false,
			};
		})
		.toSorted((left, right) => left.name.localeCompare(right.name));
}

function serverSetupInputs(server: MCPServerView): MCPSetupInputView[] {
	if (!server.document) {
		return [];
	}

	return setupInputsFor(server.document, server.installation ?? {});
}

export function getMCPServerSetupStatus(server: MCPServerView): {
	hasInputs: boolean;
	requiredTotal: number;
	requiredConfigured: number;
	complete: boolean;
} {
	const inputs = serverSetupInputs(server);
	const required = inputs.filter(input => input.declaration.required);
	const configured = required.filter(input => {
		if (input.declaration.kind === MCPInputKind.Text || input.declaration.kind === MCPInputKind.Path) {
			return Boolean(input.boundValue?.trim() || input.declaration.default?.trim());
		}
		return input.secretConfigured;
	});

	return {
		hasInputs: inputs.length > 0,
		requiredTotal: required.length,
		requiredConfigured: configured.length,
		complete: configured.length === required.length,
	};
}

function cloneJSON<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function extractHeaderAffixes(value: string, inputName: string): { prefix: string; suffix: string } {
	const placeholder = `\${${inputName}}`;
	const index = value.indexOf(placeholder);

	if (index < 0) {
		return { prefix: '', suffix: '' };
	}

	return {
		prefix: value.slice(0, index),
		suffix: value.slice(index + placeholder.length),
	};
}

export function serverDraftFromView(server?: MCPServerView): MCPServerDraft {
	const document = server?.document;
	const policy = server?.policy?.body ?? defaultPolicy();
	const targets = document ? findSecretTargets(document) : new Map<string, MCPSecretTarget>();

	let stdioEnv = cloneJSON(document?.mcpServer.env ?? {});
	let httpHeaders = cloneJSON(document?.mcpServer.headers ?? {});
	const stdioSecrets: MCPStdioSecretDraft[] = [];
	let httpAPIKey: MCPHTTPSecretDraft | undefined;

	for (const [inputName, target] of targets) {
		const binding = inputBindingFor(server?.installation, inputName);

		if (target.kind === MCPSecretKind.StdioEnv) {
			stdioEnv = omitManyKeys(stdioEnv, [target.slot]);
			stdioSecrets.push({
				inputName,
				envName: target.slot,
				existingSecretConfigured: binding?.secretConfigured,
				secretValue: '',
				deleteExisting: false,
			});
			continue;
		}

		const headerValue = httpHeaders[target.slot] ?? '';
		const affixes = extractHeaderAffixes(headerValue, inputName);
		httpHeaders = omitManyKeys(httpHeaders, [target.slot]);

		httpAPIKey = {
			inputName,
			headerName: target.slot,
			valuePrefix: affixes.prefix,
			valueSuffix: affixes.suffix,
			existingSecretConfigured: binding?.secretConfigured,
			secretValue: '',
			deleteExisting: false,
		};
	}

	const oauthInputName = document?.configuration.auth.clientCredentialsInput;
	const oauthBinding = oauthInputName ? inputBindingFor(server?.installation, oauthInputName) : undefined;

	return {
		logicalName: document?.logicalName ?? '',
		displayName: document?.displayName ?? '',
		enabled: server?.enabled ?? true,
		transport:
			document?.mcpServer.type === MCPServerType.Stdio ? MCPTransportType.Stdio : MCPTransportType.StreamableHTTP,
		trustLevel: policy.trustLevel,

		stdioCommand: document?.mcpServer.command ?? '',
		stdioArgs: [...(document?.mcpServer.args ?? [])],
		stdioEnv,
		stdioStartupTimeoutMS: document?.configuration.timeoutMS,
		stdioSecrets,

		httpURL: document?.mcpServer.url ?? '',
		httpHeaders,
		httpTimeoutMS: document?.configuration.timeoutMS,
		httpAuthMode: document?.configuration.auth.mode ?? MCPHTTPAuthMode.None,
		httpAPIKey,
		httpOAuthClientCredentials: {
			inputName: oauthInputName,
			existingSecretConfigured: oauthBinding?.secretConfigured,
			secretJSON: '',
			deleteExisting: false,
			useClientCredentials: Boolean(oauthInputName),
		},
		httpClientIDMetadataDocumentURL: document?.configuration.auth.clientIDMetadataDocumentURL ?? '',

		defaultPolicy: cloneJSON(policy.defaultPolicy),
		toolPolicies: cloneJSON(policy.toolPolicies ?? {}),
		appsPolicy: cloneJSON(policy.appsPolicy),
	};
}

// Configuration health is established by a verified detail read. Runtime
// observations replace only its live authorization fields.
export function getMCPRuntimeAuthHealth(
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
