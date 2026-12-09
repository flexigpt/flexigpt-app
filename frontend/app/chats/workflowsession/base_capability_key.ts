import type { ArtifactRef, CapabilityTarget } from '@/spec/artifact';

export function sessionArtifactKey(ref: Pick<ArtifactRef, 'rootID' | 'artifactID'>): string {
	return `${ref.rootID}:${ref.artifactID}`;
}

/**
 * Session collection override keys use the durable Artifact identity.
 */
export function sessionCapabilityKey(target: CapabilityTarget): string {
	if (target.artifact) {
		return sessionArtifactKey(target.artifact);
	}
	return '';
}
