// appsdk/spec/host/host.ts

import type { ArtifactRef } from '@/appsdk/spec/artifacts/artifact';
import type { SessionArtifactSelection } from '@/appsdk/spec/sessions/base_core';

/** Outcome of requesting external navigation. */
export enum AppOpenURLState {
	Opened = 'opened',
	Denied = 'denied',
	Cancelled = 'cancelled',
}

/** Opened means accepted by the host, not that a remote page finished loading. */
export interface AppOpenURLResult {
	readonly state: AppOpenURLState;
	readonly message?: string;
}

/** Area requested for an optional shell-owned setup interaction. */
export enum AppSetupArea {
	Models = 'models',
	Agents = 'agents',
	Tools = 'tools',
	Skills = 'skills',
	Workspaces = 'workspaces',
	MCP = 'mcp',
}

/** UI intentions, not configuration mutation commands. */
export enum AppSetupIntent {
	Configure = 'configure',
	Create = 'create',
	Fork = 'fork',
}

/**
 * Requests trusted shell UI.
 *
 * This record carries no settings document, credential, directory-registration
 * request, or instruction to commit a configuration change automatically.
 */
export interface AppSetupRequest {
	readonly area: AppSetupArea;
	readonly intent: AppSetupIntent;
	readonly subject?: ArtifactRef;
}

/** Setup can be unavailable in an execution-only host. */
export enum AppSetupState {
	Completed = 'completed',
	Cancelled = 'cancelled',
	Unavailable = 'unavailable',
}

/** A returned selection is inspected through the app domain API. */
export interface AppSetupResult {
	readonly state: AppSetupState;
	readonly selection?: SessionArtifactSelection;
	readonly message?: string;
}
