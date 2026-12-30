import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';

import type { MCPAuthHealth, MCPServerView, MCPToolCapability } from '@/appsdk/mcps/spec/mcp';
import {
	MCPAppVisibility,
	MCPAuthHealthState,
	MCPContentType,
	MCPHTTPAuthMode,
	MCPServerStatus,
	MCPServerType,
} from '@/appsdk/mcps/spec/mcp';

export function isMCPContentType(value: unknown): value is MCPContentType {
	switch (value) {
		case MCPContentType.Text:
		case MCPContentType.Image:
		case MCPContentType.Audio:
		case MCPContentType.ResourceLink:
		case MCPContentType.Resource:
			return true;
		default:
			return false;
	}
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

export function isServerOperational(server: MCPServerView): boolean {
	return Boolean(server.document && server.installation && server.artifact.state === ArtifactState.Available);
}

export function isMCPToolVisibleToModel(tool: Pick<MCPToolCapability, 'app'>): boolean {
	const visibility = tool.app?.visibility;

	if (!visibility || visibility.length === 0) {
		return true;
	}

	return visibility.includes(MCPAppVisibility.Model);
}
