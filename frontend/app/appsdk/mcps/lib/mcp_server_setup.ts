import type {
	MCPServerDocument,
	MCPServerInstallationDataView,
	MCPServerView,
	MCPSetupInputView,
	MCPSetupSecretTarget,
} from '@/appsdk/mcps/spec/mcp';
import { MCPInputKind, MCPSecretKind } from '@/appsdk/mcps/spec/mcp';

export interface MCPSecretTarget {
	kind: MCPSecretKind;
	slot: string;
}

const PLACEHOLDER_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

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
			const binding = installation?.inputs?.[name];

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
