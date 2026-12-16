import { enumFromWails, fromWails, goBytesFromWails } from '@/apis/wailsapi/transport';
import {
	CancelMCPServerAuthorization,
	CompleteMCPArgument,
	ConnectMCPServer,
	DisconnectMCPServer,
	GetMCPPrompt,
	ListMCPServerPrompts,
	ListMCPServerResources,
	ListMCPServerResourceTemplates,
	ListMCPServerTools,
	ReadMCPResource,
	RefreshMCPServer,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/mcpruntimewrapper';

import type {
	MCPCompleteArgumentRequestBody,
	MCPCompletionResult,
	MCPContent,
	MCPDiscoveryPage,
	MCPGetPromptResponseBody,
	MCPPromptRef,
	MCPReadResourceResponseBody,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimeServerID,
	MCPServerRuntimeSnapshot,
	MCPToolCapability,
} from '@/appsdk/mcps/mcp';
import type { IMCPRuntimeAPI } from '@/appsdk/mcps/old_mcp_app_interface';
import {
	MCPApprovalRule,
	MCPAppVisibility,
	MCPContentType,
	MCPExecutionMode,
	MCPServerStatus,
	MCPTaskSupport,
	MCPToolRisk,
} from '@/appsdk/mcps/mcp';

function runtimeSnapshotFromWails(value: unknown, operation: string): MCPServerRuntimeSnapshot {
	const snapshot = value as MCPServerRuntimeSnapshot;
	enumFromWails(snapshot.status, MCPServerStatus, `${operation}.status`);
	return snapshot;
}

function mcpContentFromWails(value: unknown, operation: string): MCPContent {
	const content = value as MCPContent & Record<string, unknown>;
	enumFromWails(content.type, MCPContentType, `${operation}.type`);

	if (content.data !== null && content.data !== undefined) {
		content.data = goBytesFromWails(content.data, `${operation}.data`);
	}

	if (content.resource !== null && content.resource !== undefined) {
		const resource = content.resource as NonNullable<MCPContent['resource']> & Record<string, unknown>;
		resource.blob = goBytesFromWails(resource.blob, `${operation}.resource.blob`);
	}

	return content;
}

function mcpPromptResponseFromWails(value: unknown, operation: string): MCPGetPromptResponseBody {
	const response = value as MCPGetPromptResponseBody;

	if (Array.isArray(response.messages)) {
		response.messages.forEach((message, index) => {
			mcpContentFromWails(message.content, `${operation}.messages[${index}].content`);
		});
	}

	return response;
}

function mcpReadResourceResponseFromWails(value: unknown, operation: string): MCPReadResourceResponseBody {
	const response = value as MCPReadResourceResponseBody;

	if (Array.isArray(response.contents)) {
		response.contents.forEach((content, index) => {
			mcpContentFromWails(content, `${operation}.contents[${index}]`);
		});
	}

	return response;
}

function mcpToolCapabilityFromWails(value: unknown, operation: string): MCPToolCapability {
	const tool = value as MCPToolCapability;
	enumFromWails(tool.inferredRisk, MCPToolRisk, `${operation}.inferredRisk`);
	enumFromWails(tool.approvalRule, MCPApprovalRule, `${operation}.approvalRule`);
	enumFromWails(tool.executionMode, MCPExecutionMode, `${operation}.executionMode`);
	enumFromWails(tool.taskSupport, MCPTaskSupport, `${operation}.taskSupport`);

	if (Array.isArray(tool.app?.visibility)) {
		tool.app.visibility.forEach((visibility, index) => {
			enumFromWails(visibility, MCPAppVisibility, `${operation}.app.visibility[${index}]`);
		});
	}

	return tool;
}

function discoveryPageFromWails<T extends object>(value: unknown, _operation: string, _item?: T): MCPDiscoveryPage<T> {
	return fromWails<MCPDiscoveryPage<T>>(value);
}

export class WailsMCPRuntimeAPI implements IMCPRuntimeAPI {
	async cancelMCPServerAuthorization(server: MCPRuntimeServerID): Promise<boolean> {
		return await CancelMCPServerAuthorization(server as Parameters<typeof CancelMCPServerAuthorization>[0]);
	}

	async completeMCPArgument(
		server: MCPRuntimeServerID,
		request: MCPCompleteArgumentRequestBody
	): Promise<MCPCompletionResult> {
		return (await CompleteMCPArgument(
			server as Parameters<typeof CompleteMCPArgument>[0],
			request as Parameters<typeof CompleteMCPArgument>[1]
		)) as MCPCompletionResult;
	}

	async connectMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot> {
		return runtimeSnapshotFromWails(
			await ConnectMCPServer(server as Parameters<typeof ConnectMCPServer>[0]),
			'ConnectMCPServer'
		);
	}

	async disconnectMCPServer(server: MCPRuntimeServerID): Promise<void> {
		await DisconnectMCPServer(server as Parameters<typeof DisconnectMCPServer>[0]);
	}

	async getMCPPrompt(
		server: MCPRuntimeServerID,
		promptName: string,
		promptArguments: Record<string, string>
	): Promise<MCPGetPromptResponseBody> {
		return mcpPromptResponseFromWails(
			await GetMCPPrompt(server as Parameters<typeof GetMCPPrompt>[0], promptName, promptArguments),
			'GetMCPPrompt'
		);
	}

	async listMCPServerPrompts(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken = ''
	): Promise<MCPDiscoveryPage<MCPPromptRef>> {
		return discoveryPageFromWails<MCPPromptRef>(
			await ListMCPServerPrompts(server as Parameters<typeof ListMCPServerPrompts>[0], pageSize, pageToken),
			'ListMCPServerPrompts'
		);
	}

	async listMCPServerResources(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken = ''
	): Promise<MCPDiscoveryPage<MCPResourceRef>> {
		return discoveryPageFromWails<MCPResourceRef>(
			await ListMCPServerResources(server as Parameters<typeof ListMCPServerResources>[0], pageSize, pageToken),
			'ListMCPServerResources'
		);
	}

	async listMCPServerResourceTemplates(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken = ''
	): Promise<MCPDiscoveryPage<MCPResourceTemplateRef>> {
		return discoveryPageFromWails<MCPResourceTemplateRef>(
			await ListMCPServerResourceTemplates(
				server as Parameters<typeof ListMCPServerResourceTemplates>[0],
				pageSize,
				pageToken
			),
			'ListMCPServerResourceTemplates'
		);
	}

	async listMCPServerTools(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken = ''
	): Promise<MCPDiscoveryPage<MCPToolCapability>> {
		const page = discoveryPageFromWails<MCPToolCapability>(
			await ListMCPServerTools(server as Parameters<typeof ListMCPServerTools>[0], pageSize, pageToken),
			'ListMCPServerTools'
		);

		page.items.forEach((tool, index) => {
			mcpToolCapabilityFromWails(tool, `ListMCPServerTools.items[${index}]`);
		});

		return page;
	}

	async readMCPResource(server: MCPRuntimeServerID, uri: string): Promise<MCPReadResourceResponseBody> {
		return mcpReadResourceResponseFromWails(
			await ReadMCPResource(server as Parameters<typeof ReadMCPResource>[0], uri),
			'ReadMCPResource'
		);
	}

	async refreshMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot> {
		return runtimeSnapshotFromWails(
			await RefreshMCPServer(server as Parameters<typeof RefreshMCPServer>[0]),
			'RefreshMCPServer'
		);
	}
}
