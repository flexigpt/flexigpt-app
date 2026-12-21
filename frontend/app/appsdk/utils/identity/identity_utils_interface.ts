// appsdk/utils/identity/identity_utils_interface.ts

import type { ArtifactDigest, ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { SessionArtifactPin, SessionArtifactSelection, SessionID } from '@/appsdk/sessions/base_core';

/** Current identity and optional version facts supplied by a catalog. */
export interface ArtifactSelectionFacts {
	readonly reference: ArtifactRef;
	readonly revision?: number;
	readonly digest?: ArtifactDigest;
}

/**
 * Pure identity operations.
 *
 * No method resolves a capability, refreshes metadata, or grants authority.
 * Reading artifactID itself does not need a helper; it remains a typed member.
 */
export interface IIdentityUtilities {
	/** Creates a caller-owned Session identity before admission. */
	newSessionID(): SessionID;

	/** Creates a local rendering or draft identity with no backend meaning. */
	newLocalID(): string;

	/** Compares the complete current Artifact identity. */
	sameArtifact(left: ArtifactRef, right: ArtifactRef): boolean;

	/**
	 * Produces a collision-safe local map key.
	 * It must not be used as a backend collection-override key.
	 */
	artifactLocalKey(reference: ArtifactRef): string;

	/** Copies identity and supplied version guards without truthiness-based omission. */
	selectionFromFacts(facts: ArtifactSelectionFacts): SessionArtifactSelection;

	/** Retains the exact captured revision and digest for historical reuse. */
	selectionFromPin(pin: SessionArtifactPin): SessionArtifactSelection;

	/** Compares identity and authored version guards. */
	sameSelection(left: SessionArtifactSelection, right: SessionArtifactSelection): boolean;
}
