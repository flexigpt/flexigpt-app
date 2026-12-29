import type { ArtifactID, ArtifactRef, ArtifactRootID, CapabilityTarget } from '@/appsdk/artifacts/spec/artifact';

export type SessionOwner = string;

/**
 * Backend-normalized owner for ordinary generic Sessions.
 *
 */
export const DEFAULT_SESSION_OWNER: SessionOwner = 'genericsession';

export type SessionID = string;
export type TurnID = string;
export type MessageID = string;
export type CommandID = string;
export type ModelOperationID = string;
export type ToolCallID = string;
export type ToolAttemptID = string;
export type ToolResultID = string;
export type WaitID = string;
export type AppInstanceID = string;
export type AppViewID = string;
export type SessionRevision = number;
export type SessionOpaqueJSON = unknown;

/**
 * Stable Artifact identity used by Base Session configuration and selection
 * contracts. It is domain-owned and must not depend on chat presentation.
 */
export function sessionArtifactKey(ref: Pick<ArtifactRef, 'rootID' | 'artifactID'>): string {
	return `${ref.rootID}:${ref.artifactID}`;
}

/**
 * Returns the durable Artifact identity for Artifact-backed capability
 * targets. Direct provider targets have no Session Artifact identity.
 */
export function sessionCapabilityKey(target: Pick<CapabilityTarget, 'artifact'>): string {
	return target.artifact ? sessionArtifactKey(target.artifact) : '';
}

export interface SessionArtifactReference {
	rootID: ArtifactRootID;
	artifactID: ArtifactID;
}

export interface SessionArtifactSelection {
	rootID: ArtifactRootID;
	artifactID: ArtifactID;
	expectedRevision?: SessionRevision;
	expectedDigest?: string;
}

export interface SessionArtifactPin {
	rootID: ArtifactRootID;
	artifactID: ArtifactID;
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
