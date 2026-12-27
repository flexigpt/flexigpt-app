import type {
	ManagedMCPCreateRequest as WailsManagedMCPCreateRequest,
	ManagedMCPPolicyUpsertRequest as WailsManagedMCPPolicyUpsertRequest,
	ManagedMCPReplaceRequest as WailsManagedMCPReplaceRequest,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/mcp/models';
import { artifactFromWails } from '@/apis/apiutils/list_item_projection';
import { enumFromWails, fromWails, toWails } from '@/apis/apiutils/transport';

import type {
	ManagedMCPCreateRequest,
	ManagedMCPPolicyUpsertRequest,
	ManagedMCPReplaceRequest,
	MCPPolicy,
	MCPPolicyView,
	MCPServerDocument,
	MCPServerSecretsView,
} from '@/appsdk/spec/mcps/mcp';
import {
	MCPApprovalRule,
	MCPExecutionMode,
	MCPHTTPAuthMode,
	MCPInputKind,
	MCPServerType,
	MCPTrustLevel,
} from '@/appsdk/spec/mcps/mcp';

export function managedMCPCreateRequestToWails(request: ManagedMCPCreateRequest): WailsManagedMCPCreateRequest {
	return toWails<WailsManagedMCPCreateRequest>(request);
}

export function managedMCPReplaceRequestToWails(request: ManagedMCPReplaceRequest): WailsManagedMCPReplaceRequest {
	return toWails<WailsManagedMCPReplaceRequest>(request);
}

export function managedMCPPolicyUpsertRequestToWails(
	request: ManagedMCPPolicyUpsertRequest
): WailsManagedMCPPolicyUpsertRequest {
	return toWails<WailsManagedMCPPolicyUpsertRequest>(request);
}

export function mcpServerDocumentFromWails(value: unknown, operation: string): MCPServerDocument {
	const document = value as Record<string, unknown>;
	const server = document.mcpServer as Record<string, unknown>;
	const configuration = document.configuration as Record<string, unknown>;
	const auth = configuration.auth as Record<string, unknown>;
	const install = configuration.install as Record<string, unknown>;

	enumFromWails(server.type, MCPServerType, `${operation}.mcpServer.type`);
	enumFromWails(auth.mode, MCPHTTPAuthMode, `${operation}.configuration.auth.mode`);

	if (install.inputs !== null && install.inputs !== undefined) {
		Object.entries(install.inputs as Record<string, unknown>).forEach(([name, inputValue]) => {
			enumFromWails(
				(inputValue as Record<string, unknown>).kind,
				MCPInputKind,
				`${operation}.configuration.install.inputs.${name}.kind`
			);
		});
	}

	return fromWails<MCPServerDocument>(value);
}

export function mcpPolicyFromWails(value: unknown, operation: string): MCPPolicy {
	const policy = value as Record<string, unknown>;
	const defaultPolicy = policy.defaultPolicy as Record<string, unknown>;

	enumFromWails(policy.trustLevel, MCPTrustLevel, `${operation}.trustLevel`);
	enumFromWails(defaultPolicy.defaultApprovalRule, MCPApprovalRule, `${operation}.defaultPolicy.defaultApprovalRule`);
	enumFromWails(
		defaultPolicy.defaultExecutionMode,
		MCPExecutionMode,
		`${operation}.defaultPolicy.defaultExecutionMode`
	);

	if (policy.toolPolicies !== null && policy.toolPolicies !== undefined) {
		Object.entries(policy.toolPolicies as Record<string, unknown>).forEach(([name, policyValue]) => {
			const override = policyValue as Record<string, unknown>;

			if (override.approvalRule !== null && override.approvalRule !== undefined) {
				enumFromWails(override.approvalRule, MCPApprovalRule, `${operation}.toolPolicies.${name}.approvalRule`);
			}

			if (override.executionMode !== null && override.executionMode !== undefined) {
				enumFromWails(override.executionMode, MCPExecutionMode, `${operation}.toolPolicies.${name}.executionMode`);
			}
		});
	}

	return fromWails<MCPPolicy>(value);
}

export function mcpPolicyViewFromWails(value: unknown, operation: string): MCPPolicyView {
	const view = value as MCPPolicyView;
	mcpPolicyFromWails(view.body, `${operation}.body`);
	artifactFromWails(view.artifact, `${operation}.artifact`);
	return view;
}

export function mcpServerSecretsViewFromWails(value: unknown, operation: string): MCPServerSecretsView {
	const view = value as MCPServerSecretsView;

	view.inputs.forEach((input, index) => {
		enumFromWails(input.kind, MCPInputKind, `${operation}.inputs[${index}].kind`);
	});

	return view;
}
