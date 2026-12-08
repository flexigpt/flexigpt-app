import type { ArtifactRef } from '@/spec/artifact';

/**
 * Cross-module Session protocol primitives.
 *
 * This file intentionally contains no Session aggregate, Workflow execution,
 * MCP transport, Tool execution, or UI projection types.
 */

export type SessionID = string;
export type TurnID = string;
export type MessageID = string;
export type CommandID = string;
export type OperationID = string;
export type ToolCallID = string;
export type ToolAttemptID = string;
export type ToolResultID = string;
export type WaitID = string;
export type AppInstanceID = string;
export type AppViewID = string;
export type SessionRevision = number;

export type SessionOpaqueJSON = unknown;

export interface SessionArtifactSelection extends ArtifactRef {
	expectedRevision?: SessionRevision;
	expectedDigest?: string;
}

export interface SessionArtifactPin extends ArtifactRef {
	revision: SessionRevision;
	digest: string;
}

export enum SessionCollectionOverrideMode {
	Inherit = 'inherit',
	Add = 'add',
	Remove = 'remove',
	Replace = 'replace',
}

export enum SessionActivityOverrideMode {
	Inherit = 'inherit',
	Activate = 'activate',
	Deactivate = 'deactivate',
}

export interface SessionCommandMeta {
	id: CommandID;
	expectedSessionRevision?: SessionRevision;
	expectedTurnRevision?: SessionRevision;
}
