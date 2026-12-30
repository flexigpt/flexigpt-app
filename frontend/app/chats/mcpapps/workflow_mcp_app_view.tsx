import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuTriangleAlert } from 'react-icons/lu';

import { hostAppAPI, workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { isJSONObject } from '@/appsdk/app/lib/jsonschema_utils';
import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import { ActionDeniedAlertModal } from '@/appsdk/app/components/patterns/action_denied_modal';
import { DeleteConfirmationModal } from '@/appsdk/app/components/patterns/delete_confirmation_modal';

import type { MCPContent } from '@/appsdk/mcps/spec/mcp';
import { MCP_APP_HTML_MIME_TYPE, MCPContentType } from '@/appsdk/mcps/spec/mcp';

import type { MCPAppContextUpdate } from '@/appsdk/sessions/spec/base_mcp';
import type { WorkflowResponseAppToolResult } from '@/appsdk/sessions/spec/workflow';
import { SessionRuntimeEventKind } from '@/appsdk/sessions/spec/base';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';

import { AppOpenURLState } from '@/appsdk/host/spec/url';

import type { MCPAppUIMessage } from '@/chats/mcpapps/mcp_app_events';
import type { MCPAppModelContextUpdatePayload, MCPAppToolCallResult } from '@/chats/mcpapps/mcp_app_rpc_router';
import type { JSONRPCResponse, MCPAppInstance } from '@/chats/mcpapps/mcp_app_types';
import type { MCPAppUIResourceMeta } from '@/chats/mcpapps/mcp_apps_csp';
import { dispatchMCPAppUIMessage } from '@/chats/mcpapps/mcp_app_events';
import { buildMCPAppHostContext } from '@/chats/mcpapps/mcp_app_host_context';
import { MCPAppPostMessageBridge } from '@/chats/mcpapps/mcp_app_postmessage_bridge';
import { MCPAppRPCRouter } from '@/chats/mcpapps/mcp_app_rpc_router';
import { MCPAppSandbox } from '@/chats/mcpapps/mcp_app_sandbox';
import { buildMCPAppAllowAttribute, buildMCPAppCSP, getMCPAppUIResourceMeta } from '@/chats/mcpapps/mcp_apps_csp';
import { mcpContentToProtocol, mcpResourceContentsToProtocol } from '@/chats/mcpapps/mcp_protocol_content';

const DEFAULT_HEIGHT = 480;
const MIN_HEIGHT = 160;
const MAX_HEIGHT = 1200;
const RESULT_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_CACHED_RESULTS = 1024;
const MAX_PREVIEW = 4000;
const MAX_URL = 8192;
const NORMALIZED_APP_MIME = MCP_APP_HTML_MIME_TYPE.toLowerCase().replaceAll(/\s/g, '');

interface MCPAppViewProps {
	instance: MCPAppInstance;
	toolInput?: unknown;
	toolResult?: {
		content?: MCPContent[];
		structuredContent?: unknown;
		isError?: boolean;
	};
	height?: number;
}

interface LoadedResource {
	html: string;
	meta?: MCPAppUIResourceMeta;
}

interface PendingResult {
	resolve: (result: MCPAppToolCallResult) => void;
	reject: (error: Error) => void;
	timer: number;
}

interface ApprovalRequest {
	kind: 'url' | 'message' | 'context';
	url?: string;
	message?: MCPAppUIMessage;
	update?: MCPAppModelContextUpdatePayload;
}

interface OriginResult {
	toolName?: string;
	result: MCPAppToolCallResult;
}

function viewKey(instance: MCPAppInstance): string {
	return JSON.stringify([
		instance.session.sessionID,
		instance.session.executionID,
		instance.session.workItemID,
		instance.session.appInstanceID,
		instance.session.available,
		instance.resourceUri,
		instance.toolName,
		instance.callID,
		instance.allowToolCalls,
		instance.requireOpenLinkApproval,
		instance.requireContextUpdateApproval,
	]);
}

function clampHeight(value: number): number {
	return Number.isFinite(value) ? Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(value))) : DEFAULT_HEIGHT;
}

function preview(value: string): string {
	return value.length <= MAX_PREVIEW ? value : `${value.slice(0, MAX_PREVIEW)}\n[Preview truncated]`;
}

function safeURL(value: string): string | undefined {
	if (!value || value.length > MAX_URL) {
		return undefined;
	}
	try {
		const url = new URL(value);
		if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
			return undefined;
		}
		return url.href;
	} catch {
		return undefined;
	}
}

function extractResource(contents: MCPContent[] | undefined): LoadedResource | undefined {
	for (const content of contents ?? []) {
		const resource = content.type === MCPContentType.Resource ? content.resource : undefined;
		const mime = resource?.mimeType?.toLowerCase().replaceAll(/\s/g, '');
		if (!resource || !mime || (mime !== NORMALIZED_APP_MIME && !mime.startsWith(`${NORMALIZED_APP_MIME};`))) {
			continue;
		}

		const html = resource.text?.trim()
			? resource.text
			: resource.blob
				? new TextDecoder().decode(Uint8Array.from(resource.blob))
				: '';
		if (html.trim()) {
			return { html, meta: getMCPAppUIResourceMeta(resource) };
		}
	}
	return undefined;
}

function appToolResult(value: WorkflowResponseAppToolResult): MCPAppToolCallResult {
	const content =
		value.content.length > 0 ? value.content : value.error ? [{ type: MCPContentType.Text, text: value.error }] : [];
	return {
		content,
		structuredContent: value.structuredContent,
		isError: value.isError,
	};
}

function parsedToolInput(value: unknown): Record<string, unknown> | undefined {
	let decoded = value;
	if (typeof value === 'string') {
		try {
			decoded = JSON.parse(value);
		} catch {
			return undefined;
		}
	}
	return isJSONObject(decoded) ? decoded : undefined;
}

export function MCPAppView(props: MCPAppViewProps) {
	return <MCPAppViewContent key={viewKey(props.instance)} {...props} />;
}

function MCPAppViewContent({ instance, toolInput, toolResult, height = DEFAULT_HEIGHT }: MCPAppViewProps) {
	const [viewID] = useState(() => `mcp-app-view-${getUUIDv7()}`);
	const [resource, setResource] = useState<LoadedResource>();
	const [error, setError] = useState<string>();
	const [originResult, setOriginResult] = useState<OriginResult>();
	const [approval, setApproval] = useState<ApprovalRequest>();
	const [blockedLink, setBlockedLink] = useState<string>();
	const [initializedVersion, setInitializedVersion] = useState(0);
	const [requestedHeight, setRequestedHeight] = useState<number>();
	const mountedRef = useRef(true);
	const approvalResolverRef = useRef<((approved: boolean) => void) | null>(null);
	const bridgeRef = useRef<MCPAppPostMessageBridge | null>(null);
	const bridgeVersionRef = useRef(0);
	const lastInputNotificationRef = useRef('');
	const lastResultNotificationRef = useRef('');
	const pendingResultsRef = useRef(new Map<string, PendingResult>());
	const completedResultsRef = useRef(new Map<string, MCPAppToolCallResult>());

	const target = useMemo(
		() => ({
			sessionID: instance.session.sessionID,
			executionID: instance.session.executionID,
			workItemID: instance.session.workItemID,
			appInstanceID: instance.session.appInstanceID,
		}),
		[
			instance.session.appInstanceID,
			instance.session.executionID,
			instance.session.sessionID,
			instance.session.workItemID,
		]
	);
	const appLabel = instance.displayName?.trim() || 'MCP App';
	const unavailableError = instance.session.available
		? undefined
		: instance.session.unavailableReason || 'The originating App route is unavailable.';

	const settleResult = useCallback((callID: string, result: MCPAppToolCallResult) => {
		const pending = pendingResultsRef.current.get(callID);
		if (pending) {
			pendingResultsRef.current.delete(callID);
			window.clearTimeout(pending.timer);
			pending.resolve(result);
			return;
		}

		const completed = completedResultsRef.current;
		completed.set(callID, result);
		while (completed.size > MAX_CACHED_RESULTS) {
			const first = completed.keys().next().value;
			if (first === undefined) {
				break;
			}
			completed.delete(first);
		}
	}, []);

	const waitForResult = useCallback((callID: string): Promise<MCPAppToolCallResult> => {
		const completed = completedResultsRef.current.get(callID);
		if (completed) {
			completedResultsRef.current.delete(callID);
			return Promise.resolve(completed);
		}
		if (pendingResultsRef.current.has(callID)) {
			return Promise.reject(new Error('A request is already waiting for this MCP App Tool call.'));
		}

		return new Promise((resolve, reject) => {
			const timer = window.setTimeout(() => {
				pendingResultsRef.current.delete(callID);
				reject(new Error('Timed out waiting for the MCP App Tool result.'));
			}, RESULT_TIMEOUT_MS);
			pendingResultsRef.current.set(callID, { resolve, reject, timer });
		});
	}, []);

	useEffect(() => {
		mountedRef.current = true;
		const pending = pendingResultsRef.current;
		const completed = completedResultsRef.current;

		return () => {
			mountedRef.current = false;
			approvalResolverRef.current?.(false);
			approvalResolverRef.current = null;
			for (const result of pending.values()) {
				window.clearTimeout(result.timer);
				result.reject(new Error('MCP App view closed before the Tool result arrived.'));
			}
			pending.clear();
			completed.clear();
		};
	}, []);

	// Subscribe before opening the view or issuing App Tool commands. A result
	// can arrive before its command receipt.
	useEffect(() => {
		return workflowSessionAppAPI.observeRuntimeSession(target.sessionID, event => {
			if (event.kind === SessionRuntimeEventKind.SessionDeleted) {
				setError('The owning conversation was deleted.');
				return;
			}
			if (
				(event.executionID && event.executionID !== target.executionID) ||
				(event.workItemID && event.workItemID !== target.workItemID)
			) {
				return;
			}

			const app = event.apps?.find(candidate => candidate.appInstanceID === target.appInstanceID);
			if (app && !app.available) {
				setError(app.unavailableReason || 'The originating App route is unavailable.');
			} else if (app?.available) {
				setError(undefined);
			}

			const result = event.appToolResult;
			if (!result || result.appInstanceID !== target.appInstanceID) {
				return;
			}
			const projected = appToolResult(result);
			settleResult(result.toolCallID, projected);
			if (result.toolCallID === instance.callID) {
				setOriginResult({ toolName: result.toolName, result: projected });
			}
		});
	}, [instance.callID, settleResult, target]);

	useEffect(() => {
		if (!instance.session.available) {
			return;
		}

		let active = true;
		void (async () => {
			try {
				await runRuntimeCommand(
					target.sessionID,
					`app:${target.appInstanceID}:view:${viewID}:open`,
					id => ({ meta: { id }, target, viewID }),
					command => workflowSessionAppAPI.openWorkflowResponseAppView(command),
					'Open MCP App view'
				);

				const [body, savedResult] = await Promise.all([
					workflowSessionAppAPI.readWorkflowResponseAppResource({
						target,
						viewID,
						...(instance.resourceUri ? { resourceURI: instance.resourceUri } : {}),
					}),
					workflowSessionAppAPI
						.readWorkflowResponseAppToolResult({
							target,
							viewID,
							toolCallID: instance.callID,
						})
						.catch(() => undefined),
				]);
				if (!active) {
					return;
				}

				const loaded = extractResource(body.contents);
				if (!loaded) {
					throw new Error('The UI resource did not return MCP App HTML.');
				}
				setResource(loaded);

				// A view can open after the originating Tool result event.
				// This narrow read supplies that result without a Session read.
				if (savedResult) {
					const projected = appToolResult(savedResult);
					settleResult(savedResult.toolCallID, projected);
					setOriginResult({ toolName: savedResult.toolName, result: projected });
				}
			} catch (cause) {
				if (active) {
					setError(cause instanceof Error ? cause.message : 'The MCP App could not be opened.');
				}
			}
		})();

		return () => {
			active = false;
		};
	}, [instance.callID, instance.resourceUri, instance.session.available, settleResult, target, viewID]);

	const askApproval = useCallback((request: ApprovalRequest): Promise<boolean> => {
		if (!mountedRef.current || approvalResolverRef.current) {
			return Promise.resolve(false);
		}
		return new Promise(resolve => {
			approvalResolverRef.current = resolve;
			setApproval(request);
		});
	}, []);

	const openExternal = useCallback(async (url: string): Promise<boolean> => {
		try {
			const result = await hostAppAPI.openExternalURL(url);
			if (result.state === AppOpenURLState.Opened) {
				return true;
			}
			if (mountedRef.current) {
				setBlockedLink(result.message || 'The host did not open this link.');
			}
			return false;
		} catch (cause) {
			if (mountedRef.current) {
				setBlockedLink(cause instanceof Error ? cause.message : 'The host did not open this link.');
			}
			return false;
		}
	}, []);

	const createRouter = useCallback(
		() =>
			new MCPAppRPCRouter({
				instance,
				isActive: () => mountedRef.current,
				allowAppToolCalls: instance.allowToolCalls === true,
				executeAppTool: async (requestID, toolName, args) => {
					const subject = JSON.stringify([
						'app-tool',
						target.appInstanceID,
						viewID,
						typeof requestID,
						requestID,
						toolName,
						args ?? null,
					]);
					const receipt = await runRuntimeCommand(
						target.sessionID,
						subject,
						id => ({ meta: { id }, target, viewID, toolName, arguments: args }),
						command => workflowSessionAppAPI.executeWorkflowResponseAppTool(command),
						'Execute MCP App Tool'
					);
					const callID = receipt.toolCallIDs?.[0];
					if (!callID) {
						throw new Error('The MCP App Tool command returned no Tool call ID.');
					}
					return waitForResult(callID);
				},
				readAppResource: async resourceURI => {
					const body = await workflowSessionAppAPI.readWorkflowResponseAppResource({
						target,
						viewID,
						resourceURI,
					});
					return {
						contents: (body.contents ?? []).flatMap(content =>
							content.resource ? [mcpResourceContentsToProtocol(content.resource)] : []
						),
					};
				},
				stageModelContext: async (requestID, update) => {
					const context: MCPAppContextUpdate = {
						appInstanceID: target.appInstanceID,
						viewID,
						serverID: instance.session.serverID,
						resourceURI: instance.session.resourceURI,
						content: update.content?.map(content => ({
							type: content.type,
							text: content.text ?? content.resource?.text,
							uri: content.uri ?? content.resource?.uri,
							name: content.name,
							description: content.description,
							mimeType: content.mimeType ?? content.resource?.mimeType,
							data: content.data ?? content.resource?.blob,
						})),
						structuredContent: update.structuredContent,
						updatedAt: new Date().toISOString(),
					};
					const subject = JSON.stringify([
						'app-context',
						target.appInstanceID,
						viewID,
						typeof requestID,
						requestID,
						update,
					]);
					await runRuntimeCommand(
						target.sessionID,
						subject,
						id => ({ meta: { id }, target, viewID, update: context }),
						command => workflowSessionAppAPI.stageWorkflowResponseAppContext(command),
						'Stage MCP App context'
					);
				},
				requestOpenLinkApproval: async raw => {
					const url = safeURL(raw);
					if (!url) {
						setBlockedLink('Only HTTP and HTTPS links without embedded credentials are allowed.');
						return false;
					}
					return instance.requireOpenLinkApproval === false ? openExternal(url) : askApproval({ kind: 'url', url });
				},
				requestUIMessageApproval: message => askApproval({ kind: 'message', message }),
				onUIMessage: message => {
					return dispatchMCPAppUIMessage(instance, message);
				},
				requestModelContextUpdateApproval: update =>
					instance.requireContextUpdateApproval === false
						? Promise.resolve(true)
						: askApproval({ kind: 'context', update }),
			}),
		[askApproval, instance, openExternal, target, viewID, waitForResult]
	);

	const handleIframeReady = useCallback(
		(iframe: HTMLIFrameElement) => {
			const previous = bridgeRef.current;
			bridgeRef.current = null;
			if (previous) {
				void previous.sendRequest('ui/resource-teardown', { resourceUri: instance.resourceUri }, 500).catch(() => {});
				previous.dispose();
			}

			const version = ++bridgeVersionRef.current;
			const router = createRouter();
			const bridge = new MCPAppPostMessageBridge({
				iframe,
				onRequest: async (request): Promise<JSONRPCResponse> => {
					if (request.method === 'ui/initialize' || request.method === 'initialize') {
						return {
							jsonrpc: '2.0',
							id: request.id,
							result: buildMCPAppHostContext({
								width: iframe.clientWidth,
								height: iframe.clientHeight,
								allowToolCalls: instance.allowToolCalls === true,
							}),
						};
					}
					return router.handle(request);
				},
				onNotification: notification => {
					if (bridgeVersionRef.current !== version) {
						return;
					}
					if (
						notification.method === 'ui/notifications/initialized' ||
						notification.method === 'notifications/initialized'
					) {
						setInitializedVersion(version);
					} else if (notification.method === 'ui/notifications/size-changed' && isJSONObject(notification.params)) {
						const next = notification.params.height;
						if (typeof next === 'number' && next > 0) {
							setRequestedHeight(clampHeight(next));
						}
					}
				},
			});
			bridgeRef.current = bridge;
		},
		[createRouter, instance.allowToolCalls, instance.resourceUri]
	);

	useEffect(() => {
		const bridge = bridgeRef.current;
		if (!bridge || initializedVersion === 0 || initializedVersion !== bridgeVersionRef.current) {
			return;
		}

		const args = parsedToolInput(toolInput);
		if (toolInput !== undefined) {
			const payload = {
				toolName: instance.toolName,
				toolUseID: instance.toolUseID,
				...(args === undefined ? {} : { arguments: args }),
			};
			const key = JSON.stringify([initializedVersion, payload]);
			if (lastInputNotificationRef.current !== key) {
				bridge.sendNotification('ui/notifications/tool-input', payload);
				lastInputNotificationRef.current = key;
			}
		}

		const result = originResult?.result ?? toolResult;
		if (result) {
			const payload = {
				toolName: originResult?.toolName || instance.toolName,
				toolUseID: instance.toolUseID,
				...(result.content === undefined ? {} : { content: result.content.map(mcpContentToProtocol) }),
				...(result.structuredContent === undefined ? {} : { structuredContent: result.structuredContent }),
				...(result.isError === undefined ? {} : { isError: result.isError }),
			};
			const key = JSON.stringify([initializedVersion, payload]);
			if (lastResultNotificationRef.current !== key) {
				bridge.sendNotification('ui/notifications/tool-result', payload);
				lastResultNotificationRef.current = key;
			}
		}
	}, [initializedVersion, instance.toolName, instance.toolUseID, originResult, toolInput, toolResult]);

	useEffect(() => {
		return () => {
			bridgeVersionRef.current += 1;
			const bridge = bridgeRef.current;
			bridgeRef.current = null;
			if (bridge) {
				void bridge.sendRequest('ui/resource-teardown', { resourceUri: instance.resourceUri }, 500).catch(() => {});
				bridge.dispose();
			}
		};
	}, [instance.resourceUri]);

	const sandbox = useMemo(
		() =>
			resource
				? {
						csp: buildMCPAppCSP(resource.meta),
						allow: buildMCPAppAllowAttribute(resource.meta),
					}
				: undefined,
		[resource]
	);

	const resolveApproval = (approved: boolean) => {
		const request = approval;
		const resolve = approvalResolverRef.current;
		approvalResolverRef.current = null;
		setApproval(undefined);
		if (!resolve) {
			return;
		}
		if (approved && request?.kind === 'url' && request.url) {
			void openExternal(request.url).then(resolve);
		} else {
			resolve(approved);
		}
	};

	const displayedError = unavailableError ?? error;
	if (displayedError) {
		return (
			<div className="alert alert-warning rounded-2xl text-sm" role="alert">
				<LuTriangleAlert size={14} aria-hidden="true" />
				<span>MCP App is unavailable: {displayedError}</span>
			</div>
		);
	}
	if (!resource || !sandbox) {
		return (
			<output className="text-base-content/60 text-xs" aria-live="polite">
				Loading MCP App...
			</output>
		);
	}

	const approvalTitle =
		approval?.kind === 'url'
			? 'Open external link?'
			: approval?.kind === 'message'
				? 'Add message from MCP App?'
				: 'Allow MCP App model context?';
	const approvalMessage =
		approval?.kind === 'url'
			? `${appLabel} wants to open:\n${preview(approval.url ?? '')}`
			: approval?.kind === 'message'
				? `${appLabel} wants to add this draft message:\n\n${preview(approval.message?.text ?? '')}`
				: `${appLabel} wants to add context to the next model request.`;

	return (
		<>
			<div className="border-base-content/10 bg-base-200 rounded-2xl border p-2">
				<div className="mb-2 truncate text-xs font-semibold">{appLabel}</div>
				<MCPAppSandbox
					html={resource.html}
					csp={sandbox.csp}
					title={appLabel}
					onIframeReady={handleIframeReady}
					height={requestedHeight ?? clampHeight(height)}
					allow={sandbox.allow}
				/>
			</div>
			<DeleteConfirmationModal
				isOpen={approval !== undefined}
				title={approvalTitle}
				message={approvalMessage}
				confirmButtonText="Allow"
				onConfirm={() => {
					resolveApproval(true);
				}}
				onClose={() => {
					resolveApproval(false);
				}}
			/>
			<ActionDeniedAlertModal
				isOpen={blockedLink !== undefined}
				onClose={() => {
					setBlockedLink(undefined);
				}}
				message={blockedLink ?? ''}
			/>
		</>
	);
}
