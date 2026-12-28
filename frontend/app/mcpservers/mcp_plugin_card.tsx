import { useState } from 'react';
import {
	LuChevronDown,
	LuChevronUp,
	LuExternalLink,
	LuEye,
	LuPencil,
	LuPlus,
	LuRefreshCw,
	LuSettings,
	LuTrash2,
	LuWifi,
	LuWifiOff,
	LuX,
} from 'react-icons/lu';

import type {
	MCPAuthHealth,
	MCPPluginView,
	MCPServerDraft,
	MCPServerRuntimeSnapshot,
	MCPServerView,
	MCPSetupSubmissionValue,
} from '@/appsdk/mcps/spec/mcp';
import { ActionDeniedAlertModal } from '@/appsdk/app/components/action_denied_modal';
import { DeleteConfirmationModal } from '@/appsdk/app/components/delete_confirmation_modal';
import { usePendingActions } from '@/appsdk/app/hooks/use_pending_actions';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import {
	getMCPServerAuthHealthBadgeClass,
	getMCPServerAuthHealthLabel,
	getMCPStatusBadgeClass,
	getMCPStatusLabel,
	serverDisplayName,
} from '@/appsdk/mcps/lib/mcp_label';
import { getMCPServerSetupStatus } from '@/appsdk/mcps/lib/mcp_server_setup';
import { getEffectiveMCPServerStatus, isServerOperational } from '@/appsdk/mcps/lib/mcp_server_utils';
import { MCPAuthHealthState, MCPServerStatus } from '@/appsdk/mcps/spec/mcp';

import { ActionRow } from '@/managementsdk/app/components/managementui/action_row';
import { EnabledControl } from '@/managementsdk/app/components/managementui/enabled_control';
import { ManagementEmptyState } from '@/managementsdk/app/components/managementui/management_empty_state';
import { ManagementItemCard } from '@/managementsdk/app/components/managementui/management_item_card';
import { ManagementPluginCard } from '@/managementsdk/app/components/managementui/management_plugin_card';
import { MetadataPill } from '@/managementsdk/app/components/managementui/metadata_pill';
import { StatusBadge } from '@/managementsdk/app/components/managementui/status_badge';

import { MCPInstallationSetupModal } from '@/mcpservers/mcp_installation_setup_modal';
import { MCPPluginDetailsModal } from '@/mcpservers/mcp_plugin_details_modal';
import { AddEditMCPServerModal } from '@/mcpservers/mcp_server_add_edit_modal';
import { MCPServerDetailsModal } from '@/mcpservers/mcp_server_details_modal';

interface MCPServerReadErrors {
	runtime?: string;
	auth?: string;
}

interface MCPPluginCardProps {
	plugin: MCPPluginView;
	servers: MCPServerView[];
	existingLogicalNames: string[];
	runtimeByArtifactID: Record<string, MCPServerRuntimeSnapshot | undefined>;
	authHealthByArtifactID: Record<string, MCPAuthHealth | undefined>;
	readErrorsByArtifactID?: Record<string, MCPServerReadErrors | undefined>;
	serverLoadError?: string;
	isLoadingServers?: boolean;
	serversLoaded: boolean;

	onLoadServers: () => Promise<void>;
	onRefreshServers: () => Promise<void>;
	onTogglePluginEnabled: (plugin: MCPPluginView, enabled: boolean) => Promise<void>;
	onSaveServer: (plugin: MCPPluginView, server: MCPServerView | undefined, draft: MCPServerDraft) => Promise<void>;
	onSaveSetup: (
		server: MCPServerView,
		values: Record<string, MCPSetupSubmissionValue>,
		reset: boolean
	) => Promise<void>;
	onDeleteServer: (plugin: MCPPluginView, server: MCPServerView) => Promise<void>;
	onConnectServer: (server: MCPServerView) => Promise<void>;
	onDisconnectServer: (server: MCPServerView) => Promise<void>;
	onRefreshServer: (server: MCPServerView) => Promise<void>;
	onCancelOAuth: (server: MCPServerView) => Promise<void>;
	onDeletePluginRequested: (plugin: MCPPluginView) => void;
	onRequestOAuthAuthorization: (server: MCPServerView) => void;
}

interface MCPServerEditorState {
	server?: MCPServerView;
}

interface MCPSetupTarget {
	server: MCPServerView;
	connectAfterSave: boolean;
}

export function MCPPluginCard({
	plugin,
	servers,
	existingLogicalNames,
	runtimeByArtifactID,
	authHealthByArtifactID,
	readErrorsByArtifactID = {},
	serverLoadError,
	isLoadingServers = false,
	serversLoaded,
	onLoadServers,
	onRefreshServers,
	onTogglePluginEnabled,
	onSaveServer,
	onSaveSetup,
	onDeleteServer,
	onConnectServer,
	onDisconnectServer,
	onRefreshServer,
	onCancelOAuth,
	onDeletePluginRequested,
	onRequestOAuthAuthorization,
}: MCPPluginCardProps) {
	const [isExpanded, setIsExpanded] = useState(false);
	const [serverToDelete, setServerToDelete] = useState<MCPServerView | null>(null);
	const [serverEditor, setServerEditor] = useState<MCPServerEditorState | null>(null);
	const [serverDetails, setServerDetails] = useState<MCPServerView | null>(null);
	const [setupTarget, setSetupTarget] = useState<MCPSetupTarget | null>(null);
	const [isPluginDetailsOpen, setIsPluginDetailsOpen] = useState(false);
	const [alertMessage, setAlertMessage] = useState('');

	const { isPending, runAction } = usePendingActions();

	const showAlert = (message: string) => {
		setAlertMessage(message);
	};

	const clearAlert = () => {
		setAlertMessage('');
	};

	const refresh = () => {
		void runAction('plugin:refresh', onRefreshServers).catch((error: unknown) => {
			showAlert(getErrorMessage(error, 'Failed to reload MCP servers.'));
		});
	};

	const loadServers = () => {
		void runAction('plugin:load', onLoadServers).catch((error: unknown) => {
			showAlert(getErrorMessage(error, 'Failed to load MCP servers.'));
		});
	};

	const connectServer = async (server: MCPServerView) => {
		const artifactID = server.ref.artifactID;

		try {
			await runAction(`${artifactID}:connect`, () => onConnectServer(server));
		} catch (error) {
			showAlert(getErrorMessage(error, 'Failed to start the MCP server connection.'));
			throw error;
		}
	};

	return (
		<>
			<ManagementPluginCard
				title={plugin.displayName}
				description={plugin.description}
				status={
					<>
						<StatusBadge tone={plugin.enabled ? 'success' : 'neutral'}>
							{plugin.enabled ? 'Enabled' : 'Disabled'}
						</StatusBadge>
						<StatusBadge>{plugin.builtIn ? 'Built-in' : 'Custom'}</StatusBadge>
					</>
				}
				disclosure={
					<button
						type="button"
						className="btn btn-sm btn-ghost rounded-xl"
						aria-expanded={isExpanded}
						onClick={() => {
							const next = !isExpanded;
							setIsExpanded(next);
							if (next && !serversLoaded && !isLoadingServers) {
								loadServers();
							}
						}}
					>
						<span>
							{isLoadingServers
								? 'Loading servers...'
								: serversLoaded
									? `Servers: ${servers.length}`
									: 'Servers: loading'}
						</span>
						{isExpanded ? <LuChevronUp /> : <LuChevronDown />}
					</button>
				}
				actionLeading={
					<EnabledControl
						id={`mcp-plugin-${plugin.ref.artifactID}`}
						checked={plugin.enabled}
						compact={false}
						busy={isPending('plugin:toggle')}
						onChange={enabled => {
							void runAction('plugin:toggle', () => onTogglePluginEnabled(plugin, enabled)).catch((error: unknown) => {
								showAlert(getErrorMessage(error, 'Failed to change MCP Plugin state.'));
							});
						}}
					/>
				}
				actions={
					<>
						<button
							type="button"
							className="btn btn-sm btn-ghost rounded-xl"
							onClick={() => {
								setIsPluginDetailsOpen(true);
							}}
						>
							<LuEye size={16} />
							<span>Details</span>
						</button>

						{!plugin.builtIn ? (
							<>
								<button
									type="button"
									className="btn btn-sm btn-ghost rounded-xl"
									disabled={!plugin.editable || !serversLoaded || Boolean(serverLoadError)}
									onClick={() => {
										setServerEditor({});
									}}
								>
									<LuPlus size={16} />
									<span>Add Server</span>
								</button>

								<button
									type="button"
									className="btn btn-sm btn-ghost rounded-xl"
									disabled={!plugin.deletable || !serversLoaded || servers.length > 0 || Boolean(serverLoadError)}
									onClick={() => {
										onDeletePluginRequested(plugin);
									}}
								>
									<LuTrash2 size={16} />
									<span>Delete Plugin</span>
								</button>
							</>
						) : null}
					</>
				}
			>
				{serverLoadError ? (
					<output className="alert alert-warning mt-3 rounded-2xl text-sm">
						<span className="min-w-0 grow">
							<span className="block font-semibold">Servers could not be loaded</span>
							<span className="block wrap-break-word">{serverLoadError}</span>
						</span>
						<button
							type="button"
							className="btn btn-sm rounded-xl"
							disabled={isPending('plugin:refresh')}
							onClick={refresh}
						>
							<LuRefreshCw size={14} />
							<span>{isPending('plugin:refresh') ? 'Reloading' : 'Retry'}</span>
						</button>
					</output>
				) : null}

				{isExpanded ? (
					<div className="mt-6 space-y-3">
						{!serversLoaded ? (
							<ManagementEmptyState>
								{isLoadingServers
									? 'Loading MCP servers...'
									: serverLoadError
										? 'Server contents are unavailable.'
										: 'MCP servers are loading.'}
							</ManagementEmptyState>
						) : null}

						{serversLoaded && servers.length === 0 ? (
							<ManagementEmptyState>
								{isLoadingServers
									? 'Loading MCP servers...'
									: serverLoadError
										? 'Server contents are unavailable.'
										: 'No MCP servers in this Plugin.'}
							</ManagementEmptyState>
						) : serversLoaded ? (
							servers.map(server => {
								const artifactID = server.ref.artifactID;
								const runtime = runtimeByArtifactID[artifactID];
								const authHealth = authHealthByArtifactID[artifactID];
								const readErrors = readErrorsByArtifactID[artifactID];
								const status = getEffectiveMCPServerStatus(server, runtime?.status);
								const setup = getMCPServerSetupStatus(server);
								const ready = status === MCPServerStatus.Ready;
								const connecting = status === MCPServerStatus.Connecting;
								const operational = isServerOperational(server);
								const authPending = authHealth?.state === MCPAuthHealthState.AuthorizationPending;
								const title = serverDisplayName(server);

								return (
									<ManagementItemCard
										key={`${server.ref.rootID}:${artifactID}`}
										title={title}
										status={
											<>
												<StatusBadge className={getMCPStatusBadgeClass(status)}>
													{getMCPStatusLabel(status)}
												</StatusBadge>
												{setup.hasInputs ? (
													<StatusBadge tone={setup.complete ? 'neutral' : 'warning'}>
														{setup.complete
															? 'Setup complete'
															: `Setup ${setup.requiredConfigured}/${setup.requiredTotal}`}
													</StatusBadge>
												) : null}
												<StatusBadge className={getMCPServerAuthHealthBadgeClass(server, authHealth)}>
													{getMCPServerAuthHealthLabel(server, authHealth)}
												</StatusBadge>
											</>
										}
										metadata={
											<>
												<MetadataPill label="Tools">{runtime?.toolCount ?? '—'}</MetadataPill>
												<MetadataPill label="Resources">{runtime?.resourceCount ?? '—'}</MetadataPill>
												<MetadataPill label="Prompts">{runtime?.promptCount ?? '—'}</MetadataPill>
											</>
										}
									>
										<div className="mt-3 space-y-1">
											{server.loadError ? <div className="text-error text-xs">{server.loadError}</div> : null}
											{readErrors?.runtime ? (
												<div className="text-warning text-xs">
													Runtime status could not be read: {readErrors.runtime}
												</div>
											) : null}
											{readErrors?.auth ? (
												<div className="text-warning text-xs">Auth health could not be read: {readErrors.auth}</div>
											) : null}
											{runtime?.lastError ? <div className="text-error text-xs">{runtime.lastError}</div> : null}
											{authHealth?.lastError ? <div className="text-error text-xs">{authHealth.lastError}</div> : null}
										</div>

										<ActionRow>
											<button
												type="button"
												className="btn btn-sm btn-ghost rounded-xl"
												onClick={() => {
													setServerDetails(server);
												}}
											>
												<LuEye size={15} />
												<span>View</span>
											</button>

											{setup.hasInputs ? (
												<button
													type="button"
													className="btn btn-sm btn-ghost rounded-xl"
													disabled={!operational}
													onClick={() => {
														setSetupTarget({
															server,
															connectAfterSave: false,
														});
													}}
												>
													<LuSettings size={15} />
													<span>Setup</span>
												</button>
											) : null}

											{!server.builtIn ? (
												<button
													type="button"
													className="btn btn-sm btn-ghost rounded-xl"
													disabled={!plugin.enabled || !operational}
													onClick={() => {
														setServerEditor({
															server,
														});
													}}
												>
													<LuPencil size={15} />
													<span>Edit</span>
												</button>
											) : null}

											{authPending && authHealth?.authorizationURL?.trim() ? (
												<button
													type="button"
													className="btn btn-sm btn-ghost rounded-xl"
													onClick={() => {
														onRequestOAuthAuthorization(server);
													}}
												>
													<LuExternalLink size={15} />
													<span>Resume authorization</span>
												</button>
											) : null}

											{authPending ? (
												<button
													type="button"
													className="btn btn-sm btn-ghost rounded-xl"
													disabled={isPending(`${artifactID}:cancel-oauth`)}
													onClick={() => {
														void runAction(`${artifactID}:cancel-oauth`, () => onCancelOAuth(server)).catch(
															(error: unknown) => {
																showAlert(getErrorMessage(error, 'Failed to cancel OAuth authorization.'));
															}
														);
													}}
												>
													<LuX size={15} />
													<span>Cancel authorization</span>
												</button>
											) : null}

											<button
												type="button"
												className="btn btn-sm btn-ghost rounded-xl"
												disabled={
													!server.enabled ||
													!operational ||
													ready ||
													connecting ||
													authPending ||
													isPending(`${artifactID}:connect`)
												}
												onClick={() => {
													if (!setup.complete) {
														setSetupTarget({
															server,
															connectAfterSave: true,
														});
														return;
													}

													void connectServer(server).catch(() => undefined);
												}}
											>
												<LuWifi size={15} />
												<span>{setup.complete ? 'Connect' : 'Set up & connect'}</span>
											</button>

											{!authPending ? (
												<button
													type="button"
													className="btn btn-sm btn-ghost rounded-xl"
													disabled={(!ready && !connecting) || isPending(`${artifactID}:disconnect`)}
													onClick={() => {
														void runAction(`${artifactID}:disconnect`, () => onDisconnectServer(server)).catch(
															(error: unknown) => {
																showAlert(getErrorMessage(error, 'Failed to disconnect MCP server.'));
															}
														);
													}}
												>
													<LuWifiOff size={15} />
													<span>{connecting ? 'Cancel connection' : 'Disconnect'}</span>
												</button>
											) : null}

											<button
												type="button"
												className="btn btn-sm btn-ghost rounded-xl"
												disabled={!ready || isPending(`${artifactID}:refresh`)}
												onClick={() => {
													void runAction(`${artifactID}:refresh`, () => onRefreshServer(server)).catch(
														(error: unknown) => {
															showAlert(getErrorMessage(error, 'Failed to refresh MCP server.'));
														}
													);
												}}
											>
												<LuRefreshCw size={15} />
												<span>Refresh</span>
											</button>

											{!server.builtIn ? (
												<button
													type="button"
													className="btn btn-sm btn-ghost rounded-xl"
													disabled={isPending(`${artifactID}:delete`)}
													onClick={() => {
														setServerToDelete(server);
													}}
												>
													<LuTrash2 size={15} />
													<span>Delete</span>
												</button>
											) : null}
										</ActionRow>
									</ManagementItemCard>
								);
							})
						) : null}
					</div>
				) : null}
			</ManagementPluginCard>

			<DeleteConfirmationModal
				isOpen={serverToDelete !== null}
				onClose={() => {
					setServerToDelete(null);
				}}
				onConfirm={async () => {
					if (!serverToDelete) {
						return;
					}

					await runAction(`${serverToDelete.ref.artifactID}:delete`, () => onDeleteServer(plugin, serverToDelete));
					setServerToDelete(null);
				}}
				title="Delete MCP Server"
				message={`Delete MCP server "${serverToDelete ? serverDisplayName(serverToDelete) : ''}"? This cannot be undone.`}
				confirmButtonText="Delete"
			/>

			<AddEditMCPServerModal
				isOpen={serverEditor !== null}
				plugin={plugin}
				initialServer={serverEditor?.server}
				existingLogicalNames={existingLogicalNames}
				onClose={() => {
					setServerEditor(null);
				}}
				onSubmit={async draft => {
					await onSaveServer(plugin, serverEditor?.server, draft);
				}}
			/>

			<MCPPluginDetailsModal
				isOpen={isPluginDetailsOpen}
				onClose={() => {
					setIsPluginDetailsOpen(false);
				}}
				plugin={plugin}
				serverCount={servers.length}
				serversLoaded={serversLoaded}
			/>

			<MCPServerDetailsModal
				isOpen={serverDetails !== null}
				onClose={() => {
					setServerDetails(null);
				}}
				plugin={plugin}
				server={serverDetails}
				runtime={serverDetails ? runtimeByArtifactID[serverDetails.ref.artifactID] : undefined}
				authHealth={serverDetails ? authHealthByArtifactID[serverDetails.ref.artifactID] : undefined}
			/>

			<MCPInstallationSetupModal
				isOpen={setupTarget !== null}
				artifact={setupTarget?.server.ref ?? null}
				displayName={setupTarget?.server.displayName || 'MCP server'}
				onClose={() => {
					setSetupTarget(null);
				}}
				onSubmit={async (values, reset) => {
					const server = setupTarget?.server;
					if (!server) {
						return;
					}
					const connectAfterSave = setupTarget?.connectAfterSave ?? false;
					await onSaveSetup(server, values, reset);

					if (connectAfterSave) {
						try {
							await connectServer(server);
						} catch {
							// Setup was saved successfully. The card-level alert
							// reports only the failed connection start.
						}
					}
				}}
			/>

			<ActionDeniedAlertModal isOpen={Boolean(alertMessage)} message={alertMessage} onClose={clearAlert} />
		</>
	);
}
