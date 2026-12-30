import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';

import type {
	MCPHTTPSecretDraft,
	MCPPolicy,
	MCPRuntimeServerID,
	MCPServerDraft,
	MCPServerView,
	MCPStdioSecretDraft,
} from '@/appsdk/mcps/spec/mcp';
import {
	MCPApprovalRule,
	MCPExecutionMode,
	MCPHTTPAuthMode,
	MCPSecretKind,
	MCPServerType,
	MCPTransportType,
	MCPTrustLevel,
} from '@/appsdk/mcps/spec/mcp';
import type { MCPSecretTarget } from '@/appsdk/mcps/lib/mcp_server_setup';
import { serverDisplayName } from '@/appsdk/mcps/lib/mcp_label';
import { findSecretTargets } from '@/appsdk/mcps/lib/mcp_server_setup';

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

export function requireMCPRuntimeServerID(server: MCPServerView): MCPRuntimeServerID {
	if (!server.runtimeServerID) {
		throw new Error(`MCP runtime identity is unavailable for "${serverDisplayName(server)}".`);
	}
	return server.runtimeServerID;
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
		const binding = server?.installation?.inputs?.[inputName];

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
	const oauthBinding = oauthInputName ? server?.installation?.inputs?.[oauthInputName] : undefined;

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
