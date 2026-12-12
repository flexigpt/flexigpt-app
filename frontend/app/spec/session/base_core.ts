import type { ArtifactID, ArtifactRef, ArtifactRootID, CapabilityTarget } from '@/spec/artifact';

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

/**
 * Decodes the Base Session opaque transport values used by generated Wails
 * projections. The backend remains the authority for the represented value.
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export function decodeSessionOpaqueJSON<T>(value: SessionOpaqueJSON): T | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	if (typeof value === 'string') {
		try {
			return JSON.parse(value) as T;
		} catch {
			return undefined;
		}
	}

	if (Array.isArray(value) && value.every(item => typeof item === 'number')) {
		try {
			return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value))) as T;
		} catch {
			return undefined;
		}
	}

	return typeof value === 'object' ? (value as T) : undefined;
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
