import { isJSONObject } from '@/appsdk/app/lib/jsonschema_utils';

import type { MCPContent, MCPResourceContents } from '@/appsdk/mcps/spec/mcp';
import { MCPContentType } from '@/appsdk/mcps/spec/mcp';
import { isMCPContentType } from '@/appsdk/mcps/lib/mcp_server_utils';

import { RoleEnum } from '@/appsdk/models/spec/inference';

import type { MCPAppUIMessage } from '@/chats/mcpapps/mcp_app_events';
import type { JSONRPCRequest, JSONRPCResponse, MCPAppInstance } from '@/chats/mcpapps/mcp_app_types';
import {
	JSONRPC_ERR_BLOCKED_BY_POLICY,
	JSONRPC_ERR_INVALID_PARAMS,
	JSONRPC_ERR_METHOD_NOT_FOUND,
} from '@/chats/mcpapps/mcp_app_types';
import { mcpContentToProtocol } from '@/chats/mcpapps/mcp_protocol_content';

export interface MCPAppModelContextUpdatePayload {
	content?: MCPContent[];
	structuredContent?: Record<string, unknown>;
}

function errorResp(id: JSONRPCRequest['id'], code: number, message: string): JSONRPCResponse {
	return { jsonrpc: '2.0', id, error: { code, message } };
}

function optionalString(value: Record<string, unknown>, key: string): string | undefined {
	const candidate = value[key];
	return typeof candidate === 'string' ? candidate : undefined;
}

function optionalNonNegativeNumber(value: Record<string, unknown>, key: string): number | undefined {
	const candidate = value[key];
	return typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 ? candidate : undefined;
}

function byteArray(value: unknown): number[] | undefined {
	if (typeof value === 'string') {
		try {
			const binary = atob(value);
			return Array.from(binary, character => character.charCodeAt(0));
		} catch {
			return undefined;
		}
	}

	if (!Array.isArray(value)) {
		return undefined;
	}

	const bytes: number[] = [];
	for (const item of value) {
		if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 255) {
			return undefined;
		}
		bytes.push(item);
	}

	return bytes;
}

function parseMCPResourceContents(value: unknown): MCPResourceContents | undefined {
	if (!isJSONObject(value)) {
		return undefined;
	}

	const uri = optionalString(value, 'uri');
	if (!uri) {
		return undefined;
	}

	const blob = value['blob'] === undefined ? undefined : byteArray(value['blob']);
	if (value['blob'] !== undefined && blob === undefined) {
		return undefined;
	}

	return {
		uri,
		...(optionalString(value, 'mimeType') === undefined ? {} : { mimeType: optionalString(value, 'mimeType') }),
		...(optionalString(value, 'text') === undefined ? {} : { text: optionalString(value, 'text') }),
		...(blob === undefined ? {} : { blob }),
	};
}

function parseMCPContent(value: unknown): MCPContent | undefined {
	if (!isJSONObject(value) || !isMCPContentType(value['type'])) {
		return undefined;
	}

	const data = value['data'] === undefined ? undefined : byteArray(value['data']);
	if (value['data'] !== undefined && data === undefined) {
		return undefined;
	}

	const resource = value['resource'] === undefined ? undefined : parseMCPResourceContents(value['resource']);
	if (value['resource'] !== undefined && resource === undefined) {
		return undefined;
	}
	if (value['type'] === MCPContentType.Resource && resource === undefined) {
		return undefined;
	}

	const size = optionalNonNegativeNumber(value, 'size');
	if (value['size'] !== undefined && size === undefined) {
		return undefined;
	}

	return {
		type: value['type'],
		...(optionalString(value, 'text') === undefined ? {} : { text: optionalString(value, 'text') }),
		...(data === undefined ? {} : { data }),
		...(optionalString(value, 'mimeType') === undefined ? {} : { mimeType: optionalString(value, 'mimeType') }),
		...(optionalString(value, 'uri') === undefined ? {} : { uri: optionalString(value, 'uri') }),
		...(optionalString(value, 'name') === undefined ? {} : { name: optionalString(value, 'name') }),
		...(optionalString(value, 'title') === undefined ? {} : { title: optionalString(value, 'title') }),
		...(optionalString(value, 'description') === undefined
			? {}
			: { description: optionalString(value, 'description') }),
		...(size === undefined ? {} : { size }),
		...(resource === undefined ? {} : { resource }),
	};
}

function parseMCPContentList(value: unknown): MCPContent[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}

	const content: MCPContent[] = [];
	for (const item of value) {
		const parsed = parseMCPContent(item);
		if (!parsed) {
			return undefined;
		}
		content.push(parsed);
	}

	return content;
}

export interface MCPAppToolCallResult {
	accepted?: boolean;
	content?: MCPContent[];
	structuredContent?: unknown;
	isError?: boolean;
}

export interface MCPAppRouterDeps {
	instance: MCPAppInstance;
	/** Returns false after the owning App view has been torn down. */
	isActive?: () => boolean;
	allowAppToolCalls?: boolean;
	executeAppTool: (
		requestID: JSONRPCRequest['id'],
		toolName: string,
		args?: Record<string, unknown>
	) => Promise<MCPAppToolCallResult>;
	readAppResource: (uri: string) => Promise<unknown>;
	stageModelContext: (requestID: JSONRPCRequest['id'], update: MCPAppModelContextUpdatePayload) => Promise<void>;
	/** Returns true if the user approves opening this URL. */
	requestOpenLinkApproval: (url: string) => Promise<boolean>;
	requestUIMessageApproval?: (message: MCPAppUIMessage) => Promise<boolean>;
	onUIMessage?: (message: MCPAppUIMessage) => Promise<boolean> | boolean;
	requestModelContextUpdateApproval?: (update: MCPAppModelContextUpdatePayload) => Promise<boolean>;
}

/**
 * Routes app->host JSON-RPC requests with same-server and policy enforcement.
 *
 * Supported view-to-host requests:
 *   - tools/call        (forwarded to backend with source="app")
 *   - resources/read    (same server only)
 *   - ui/open-link      (with user approval)
 *   - ui/message        (with user approval)
 *   - ui/update-model-context
 *   - ui/request-display-mode
 *
 * Everything else returns method-not-found. The backend is the final
 * authority on policy decisions; this router is just a guard rail.
 */
export class MCPAppRPCRouter {
	private readonly deps: MCPAppRouterDeps;
	private interactiveRequestQueue: Promise<void> = Promise.resolve();

	constructor(deps: MCPAppRouterDeps) {
		this.deps = deps;
	}

	async handle(req: JSONRPCRequest): Promise<JSONRPCResponse> {
		if (!this.isActive()) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'MCP App view is no longer active');
		}

		switch (req.method) {
			case 'ping':
				return { jsonrpc: '2.0', id: req.id, result: {} };
			case 'tools/call':
				return this.enqueueInteractiveRequest(req, () => this.handleToolCall(req));
			case 'resources/read':
				return this.handleResourceRead(req);
			case 'ui/open-link':
				return this.enqueueInteractiveRequest(req, () => this.handleOpenLink(req));
			case 'ui/request-display-mode':
				return this.handleDisplayMode(req);
			case 'ui/message':
				return this.enqueueInteractiveRequest(req, () => this.handleUIMessage(req));
			case 'ui/update-model-context':
				return this.enqueueInteractiveRequest(req, () => this.handleUpdateModelContext(req));

			default:
				return {
					jsonrpc: '2.0',
					id: req.id,
					error: { code: JSONRPC_ERR_METHOD_NOT_FOUND, message: `Method ${req.method} is not supported` },
				};
		}
	}

	private isActive(): boolean {
		return this.deps.isActive?.() ?? true;
	}

	private enqueueInteractiveRequest(
		req: JSONRPCRequest,
		handler: () => Promise<JSONRPCResponse>
	): Promise<JSONRPCResponse> {
		const run = () => {
			if (!this.isActive()) {
				return Promise.resolve(errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'MCP App view is no longer active'));
			}
			return handler();
		};

		const queued = this.interactiveRequestQueue.catch(() => undefined).then(run);
		this.interactiveRequestQueue = queued.then(() => undefined).catch(() => undefined);
		return queued;
	}

	private async handleToolCall(req: JSONRPCRequest): Promise<JSONRPCResponse> {
		if (this.deps.allowAppToolCalls === false) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'App-initiated Tool calls are disabled by MCP policy.');
		}

		const params = isJSONObject(req.params) ? req.params : {};

		const name = typeof params.name === 'string' ? params.name : '';

		if (!name) {
			return errorResp(req.id, JSONRPC_ERR_INVALID_PARAMS, 'tools/call requires a name');
		}
		try {
			const args =
				params.arguments === undefined ? undefined : isJSONObject(params.arguments) ? params.arguments : null;
			if (args === null) {
				return errorResp(req.id, JSONRPC_ERR_INVALID_PARAMS, 'tools/call arguments must be an object');
			}
			const result = await this.deps.executeAppTool(req.id, name, args);
			return {
				jsonrpc: '2.0',
				id: req.id,
				result: {
					...result,
					...(result.content === undefined ? {} : { content: result.content.map(mcpContentToProtocol) }),
				},
			};
		} catch (err) {
			return errorResp(
				req.id,
				JSONRPC_ERR_BLOCKED_BY_POLICY,
				err instanceof Error ? err.message : 'Tool execution could not be accepted.'
			);
		}
	}

	private async handleResourceRead(req: JSONRPCRequest): Promise<JSONRPCResponse> {
		const params = isJSONObject(req.params) ? req.params : {};

		const uri = typeof params.uri === 'string' ? params.uri : '';
		if (!uri) {
			return errorResp(req.id, JSONRPC_ERR_INVALID_PARAMS, 'resources/read requires uri');
		}

		try {
			const resp = await this.deps.readAppResource(uri);
			return { jsonrpc: '2.0', id: req.id, result: resp };
		} catch (err) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, err instanceof Error ? err.message : 'Read failed');
		}
	}

	private handleDisplayMode(req: JSONRPCRequest): JSONRPCResponse {
		const params = isJSONObject(req.params) ? req.params : {};

		const requested = typeof params.mode === 'string' ? params.mode : 'inline';

		if (requested !== 'inline') {
			return {
				jsonrpc: '2.0',
				id: req.id,
				result: { mode: 'inline' },
			};
		}
		return { jsonrpc: '2.0', id: req.id, result: { mode: 'inline' } };
	}

	private async handleUIMessage(req: JSONRPCRequest): Promise<JSONRPCResponse> {
		const params = isJSONObject(req.params) ? req.params : {};

		const role = params.role === RoleEnum.User ? RoleEnum.User : undefined;
		const content = isJSONObject(params.content) ? params.content : undefined;

		const text = content?.type === 'text' && typeof content.text === 'string' ? content.text.trim() : '';

		if (role !== RoleEnum.User || !text) {
			return errorResp(req.id, JSONRPC_ERR_INVALID_PARAMS, 'ui/message requires role=user and text content');
		}

		const message: MCPAppUIMessage = { role: RoleEnum.User, text };
		const approved = this.deps.requestUIMessageApproval ? await this.deps.requestUIMessageApproval(message) : false;

		if (!approved) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'User denied adding this message');
		}
		if (!this.isActive()) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'MCP App view is no longer active');
		}

		if (!(await this.deps.onUIMessage?.(message))) {
			return errorResp(
				req.id,
				JSONRPC_ERR_BLOCKED_BY_POLICY,
				'The composer could not accept this draft message. Finish the current edit or operation and retry.'
			);
		}
		return { jsonrpc: '2.0', id: req.id, result: {} };
	}

	private async handleUpdateModelContext(req: JSONRPCRequest): Promise<JSONRPCResponse> {
		const params = isJSONObject(req.params) ? req.params : {};

		let content: MCPContent[] | undefined;
		if (params.content !== undefined) {
			content = parseMCPContentList(params.content);
			if (!content) {
				return errorResp(
					req.id,
					JSONRPC_ERR_INVALID_PARAMS,
					'ui/update-model-context content must be an array of valid MCP content items'
				);
			}
		}

		let structuredContent: Record<string, unknown> | undefined;
		if (params.structuredContent !== undefined) {
			if (!isJSONObject(params.structuredContent)) {
				return errorResp(
					req.id,
					JSONRPC_ERR_INVALID_PARAMS,
					'ui/update-model-context structuredContent must be an object'
				);
			}
			structuredContent = { ...params.structuredContent };
		}
		const update: MCPAppModelContextUpdatePayload = {
			...(content === undefined ? {} : { content }),
			...(structuredContent !== undefined ? { structuredContent } : {}),
		};

		if (content === undefined && structuredContent === undefined) {
			return errorResp(
				req.id,
				JSONRPC_ERR_INVALID_PARAMS,
				'ui/update-model-context requires content or structuredContent'
			);
		}

		const approved = this.deps.requestModelContextUpdateApproval
			? await this.deps.requestModelContextUpdateApproval(update)
			: false;

		if (!approved) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'User denied the model context update');
		}
		if (!this.isActive()) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'MCP App view is no longer active');
		}

		await this.deps.stageModelContext(req.id, update);
		return { jsonrpc: '2.0', id: req.id, result: {} };
	}

	private async handleOpenLink(req: JSONRPCRequest): Promise<JSONRPCResponse> {
		const params = isJSONObject(req.params) ? req.params : {};

		const url = typeof params.url === 'string' ? params.url : '';
		if (!url) {
			return errorResp(req.id, JSONRPC_ERR_INVALID_PARAMS, 'ui/open-link requires url');
		}

		try {
			const ok = await this.deps.requestOpenLinkApproval(url);
			if (!ok) {
				return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, 'User denied opening the link');
			}
			return { jsonrpc: '2.0', id: req.id, result: { opened: true } };
		} catch (err) {
			return errorResp(req.id, JSONRPC_ERR_BLOCKED_BY_POLICY, err instanceof Error ? err.message : 'Open denied');
		}
	}
}
